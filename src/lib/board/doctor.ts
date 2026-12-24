/**
 * @file graph_doctor: the meta-move that reads the board for faults in how work is linked, and repairs the ones that
 * have only one right answer. Every check is a rule over stored fields. None of them reads prose for meaning.
 * @description Running it twice adds nothing: links are upserts, and a filed ticket is keyed by its blocker record.
 * A fault with a choice in it (lifting a hold, naming a goal) is reported and left alone.
 */
import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { cleanContract } from '@/lib/work/contract'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { LEFTOVERS_MARK } from '@/lib/work/leftovers'
import { pushTicket } from '@/lib/work/queue'
import { linkBlockers } from '@/lib/work/waits-on'
import { recordOpen } from './bottlenecks'
import { droppedBlocks, retireBlocks } from './edges-write'
import { recordDocs } from './bottlenecks-db'
import { closingOf } from './closing'
import { gatePassed } from './gates-due'

const BOARD = 'council'
export const MAX_READ = 2000
export const DEFAULT_DAYS = 7
export const MAX_FILED = 10

export type FaultKind =
  | 'closed-without-leftovers' | 'hold-link-missing' | 'hold-unexplained' | 'blocker-gone'
  | 'ready-but-blocked' | 'blocks-link-dropped' | 'blocker-without-ticket' | 'closer-finished-blocker-open'

export interface Fault {
  kind: FaultKind
  node: string
  detail: string
  /** True when `fix` repairs it. */
  repairable: boolean
  /** What this run did about it. */
  repaired?: string
}

type Basis = { blockedOn?: unknown; waits?: unknown; hold?: unknown; releases?: unknown; contract?: unknown }
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const bare = (n: string) => n.slice(n.indexOf(':') + 1)
const closerKey = (record: string) => `doctor/close/${createHash('sha256').update(record).digest('hex').slice(0, 24)}`

export async function diagnose(db: PrismaClient, opts: { fix?: boolean; days?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date()
  const days = Math.min(Math.max(Math.floor(opts.days ?? DEFAULT_DAYS), 1), 90)
  const faults: Fault[] = []
  const incomplete: string[] = []
  const select = { id: true, title: true, state: true, lane: true, result: true, basis: true, sourceKey: true } as const
  const [read, resting, done] = await Promise.all([
    db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null }, select: { fromNode: true, toNode: true }, take: MAX_READ }),
    db.workTicket.findMany({ where: { state: { in: ['ready', 'held'] }, lane: { not: EXECUTION_LANE } }, select, take: MAX_READ }),
    db.workTicket.findMany({ where: { state: 'done', lane: { not: EXECUTION_LANE }, doneAt: { gte: new Date(now.getTime() - days * 86_400_000) } }, select, take: MAX_READ }),
  ])
  for (const [name, list] of [['blocks links', read], ['resting tickets', resting], ['done tickets', done]] as const)
    if (list.length >= MAX_READ) incomplete.push(`only ${MAX_READ} ${name} were read`)

  for (const t of done) if (!(t.result ?? '').includes(LEFTOVERS_MARK))
    faults.push({ kind: 'closed-without-leftovers', node: `ticket:${t.id}`, detail: t.title, repairable: false })

  // Whether each blocker still needs work: a ticket by its state, a record by its status or passed gate.
  const sources = [...new Set(read.map(e => e.fromNode))]
  const named = [...sources.filter(n => n.startsWith('ticket:')).map(bare), ...resting.flatMap(t => strings((t.basis as Basis | null)?.blockedOn))]
  const tickets = new Map((named.length ? await db.workTicket.findMany({ where: { id: { in: [...new Set(named)] } }, select }) : []).map(t => [t.id, t]))
  const docs = await recordDocs(db, sources.filter(n => n.startsWith('record:')).map(bare))
  // A link its record stopped naming is stale: it is reported, repaired with fix, and counted by no rule below.
  const dropped = await droppedBlocks(db, docs)
  for (const e of dropped) faults.push({ kind: 'blocks-link-dropped', node: e.toNode, repairable: true,
    detail: `${e.fromNode} no longer names it`, ...(opts.fix ? { repaired: 'retired' } : {}) })
  if (opts.fix) await retireBlocks(db, dropped)
  const stale = new Set(dropped.map(e => `${e.fromNode}|${e.toNode}`))
  const edges = read.filter(e => !stale.has(`${e.fromNode}|${e.toNode}`))
  const open = (node: string): boolean | null => {
    if (node.startsWith('ticket:')) { const t = tickets.get(bare(node)); return t ? t.state !== 'done' : null }
    const d = docs.get(node)
    return d ? (gatePassed(d) ? false : recordOpen(d.status)) : null
  }

  for (const t of resting) {
    const node = `ticket:${t.id}`
    const basis = (t.basis ?? {}) as Basis
    const into = edges.filter(e => e.toNode === node).map(e => e.fromNode)
    if (t.state === 'ready') {
      const blockers = into.filter(n => open(n) === true)
      if (blockers.length) faults.push({ kind: 'ready-but-blocked', node, detail: `waits on ${blockers.join(', ')}`, repairable: false })
      continue
    }
    const unlinked = strings(basis.blockedOn).filter(id => tickets.has(id) && !into.includes(`ticket:${id}`))
    if (unlinked.length) {
      const f: Fault = { kind: 'hold-link-missing', node, detail: `blockedOn ${unlinked.join(', ')} has no blocks link`, repairable: true }
      if (opts.fix) { await linkBlockers(db, t.id, unlinked.map(id => `ticket:${id}`)); f.repaired = 'linked' }
      faults.push(f)
    } else if (into.length && into.every(n => open(n) === false)) {
      faults.push({ kind: 'blocker-gone', node, detail: `${into.join(', ')} is finished and the ticket is still held`, repairable: false })
    } else if (!into.length && !basis.waits && !basis.hold && !strings(basis.blockedOn).length
      && !(Array.isArray(basis.releases) && basis.releases.length)) {
      faults.push({ kind: 'hold-unexplained', node, detail: t.title, repairable: false })
    }
  }

  // An open blocker record names the ticket that closes it, or gets one filed from the goal of a ticket it blocks. A
  // status that says nothing still blocks (recordOpen). Only a link that states how it closes is filed for, because a
  // blocks link without one is often an evidence receipt.
  const openRecords = sources.filter(n => n.startsWith('record:') && docs.has(n) && open(n) !== false).sort()
  let filing = 0
  const filed = new Map((openRecords.length
    ? await db.workTicket.findMany({ where: { sourceKey: { in: openRecords.map(closerKey) } }, select }) : []).map(t => [t.sourceKey, t]))
  const closers = openRecords.flatMap(n => closingOf(docs.get(n)!).map(c => c.closedBy)).filter(c => c.startsWith('ticket:')).map(bare)
  const closerState = new Map((closers.length
    ? await db.workTicket.findMany({ where: { id: { in: [...new Set(closers)] } }, select: { id: true, state: true } }) : []).map(t => [t.id, t.state]))
  for (const node of openRecords) {
    const conditions = closingOf(docs.get(node)!)
    const own = filed.get(closerKey(node))
    const named = conditions.map(c => c.closedBy).filter(c => c.startsWith('ticket:')).map(bare)
    const ids = [...named, ...(own ? [own.id] : [])]
    const state = (id: string) => (own?.id === id ? own.state : closerState.get(id))
    if (ids.some(id => { const s = state(id); return s && s !== 'done' })) continue
    if (ids.length) {
      faults.push({ kind: 'closer-finished-blocker-open', node, detail: `${ids.map(id => `ticket:${id} is ${state(id) ?? 'not in the store'}`).join(', ')}, and the record is still open`, repairable: false })
      continue
    }
    const blocked = edges.filter(e => e.fromNode === node && e.toNode.startsWith('ticket:')).map(e => bare(e.toNode))
    // A link into another record, or into a ticket that is done, holds no work back, so no ticket is owed for it.
    const waiting = resting.filter(t => blocked.includes(t.id))
    if (!waiting.length) continue
    const from = waiting.find(t => cleanContract((t.basis as Basis | null)?.contract).goal)
    const closes = conditions[0]?.closes
    const f: Fault = { kind: 'blocker-without-ticket', node, repairable: !!from && !!closes,
      detail: !closes ? 'its blocks link says no closing condition' : from ? `blocks ticket:${from.id}` : 'no held or ready ticket with a goal to file under' }
    if (opts.fix && from && closes && filing < MAX_FILED) {
      filing++
      const kept = cleanContract((from.basis as Basis).contract)
      const record = bare(node)
      const at = now.toISOString()
      const r = await pushTicket(db, {
        sourceKey: closerKey(node), lanes: ['claude'] as never, explicitLanes: true,
        title: `Close the blocker ${record}`.slice(0, 200),
        brief: `records/${record} blocks ticket:${from.id} and no ticket closes it. It closes when: ${closes} Do the work, record the result on the record, and leave the held ticket to its owner.`,
        basis: { rows: [], answer: '', label: 'found work', steer: '', savedAt: at, basis: 'found', from: from.id, source: `record:${record}`, at, by: 'graph_doctor',
          contract: { ...(kept.repo ? { repo: kept.repo } : {}), goal: kept.goal, done: closes } } as never,
      })
      f.repaired = `filed ticket:${r.ticket.id}`
    }
    faults.push(f)
  }

  const counts: Partial<Record<FaultKind, number>> = {}
  for (const f of faults) counts[f.kind] = (counts[f.kind] ?? 0) + 1
  const shown = [...faults].sort((a, b) => Number(b.repairable) - Number(a.repairable) || a.kind.localeCompare(b.kind) || a.node.localeCompare(b.node))
  return { days, counts, faults: shown.slice(0, 100), ...(shown.length > 100 ? { more: shown.length - 100 } : {}), repaired: faults.filter(f => f.repaired).length, incomplete }
}

/** After a close: diagnose with fix, and answer what concerns the closed ticket. A close never fails for this. */
export async function doctorAfterClose(db: PrismaClient, ticketId: string) {
  try {
    const r = await diagnose(db, { fix: true })
    return { counts: r.counts, repaired: r.repaired, onThisTicket: r.faults.filter(f => f.node === `ticket:${ticketId}`), incomplete: r.incomplete }
  } catch (e) {
    return { error: `graph_doctor did not run: ${e instanceof Error ? e.message.slice(0, 200) : 'unknown error'}. The close stands.` }
  }
}
