/**
 * @file graph_doctor: the meta-move that reads the board for faults in how work is linked, and repairs the ones that
 * have only one right answer. Every check is a rule over stored fields. None of them reads prose for meaning.
 * @description Running it twice adds nothing: links are upserts, and a filed ticket is keyed by its blocker record.
 * A fault with a choice in it (lifting a hold, naming a goal) is reported and left alone.
 */
import { createHash } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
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
import { readAnswers } from './mcp-reads'
import { byStewards, STEWARD, type Face } from './stewards'

const BOARD = 'council'
export const MAX_READ = 2000
export const DEFAULT_DAYS = 7
export const MAX_FILED = 10
/** Faults of one kind listed in full; the counts carry the rest, so 420 of one kind never hide 4 of another. */
export const SHOWN_PER_KIND = 15
/** Each question takes several reads, so only this many have their answers read in one run. */
export const MAX_ANSWERS_READ = 300

export type FaultKind =
  | 'closed-without-leftovers' | 'hold-link-missing' | 'hold-unexplained' | 'blocker-gone'
  | 'ready-but-blocked' | 'blocks-link-dropped' | 'blocker-without-ticket' | 'closer-finished-blocker-open'
  | 'card-without-link' | 'card-for-finished-work' | 'ready-without-goal'

export interface Fault {
  kind: FaultKind
  node: string
  detail: string
  /** True when `fix` repairs it. */
  repairable: boolean
  /** What this run did about it. */
  repaired?: string
  /** The face that keeps this part of the graph (stewards.ts). */
  steward?: Face
}

/** Why a hold that names no cause is held, by how its result line starts. The line is written by the queue or a worker. */
export type HoldGroup = 'claimed-too-often' | 'no-lane-lit' | 'worker-note' | 'nothing-written'
export function holdGroup(resultStart: string): HoldGroup {
  const r = resultStart.trim()
  return !r ? 'nothing-written' : /^auto-held/i.test(r) ? 'claimed-too-often' : /^admission-hold/i.test(r) ? 'no-lane-lit' : 'worker-note'
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const bare = (n: string) => n.slice(n.indexOf(':') + 1)
const closerKey = (record: string) => `doctor/close/${createHash('sha256').update(record).digest('hex').slice(0, 24)}`

// The diagnostic needs these five JSON paths, never the retained move/worker history.
// Read JSON truthiness as JS does (empty arrays/objects are true; null, 0, false, '' are false).
const truthy = (key: 'waits' | 'hold') => Prisma.sql`COALESCE((basis -> ${key}::text) NOT IN ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '""'::jsonb), false)`
type RestingRow = { id: string; title: string; state: string; createdAt: Date; blockedOn: unknown; waitsOn: unknown;
  hasWaits: boolean; hasHold: boolean; hasReleases: boolean; resultStart: string; contract: unknown }
type DoneRow = { id: string; title: string; hasLeftovers: boolean }
async function readResting(db: PrismaClient) {
  const out: RestingRow[] = []
  while (out.length < MAX_READ) {
    const last = out.at(-1)
    const limit = Math.min(128, MAX_READ - out.length)
    const page = await db.$queryRaw<RestingRow[]>(Prisma.sql`
    SELECT id, title, state, created_at AS "createdAt", basis -> 'blockedOn' AS "blockedOn", basis #> '{waits,on}' AS "waitsOn",
      ${truthy('waits')} AS "hasWaits", ${truthy('hold')} AS "hasHold",
      CASE WHEN jsonb_typeof(basis -> 'releases') = 'array' THEN jsonb_array_length(basis -> 'releases') > 0 ELSE false END AS "hasReleases",
      LEFT(COALESCE(result, ''), 40) AS "resultStart",
      jsonb_build_object('goal', basis #> '{contract,goal}', 'repo', basis #> '{contract,repo}') AS contract
    FROM work_tickets WHERE state IN ('ready', 'held') AND lane <> ${EXECUTION_LANE}
    ${last ? Prisma.sql`AND (created_at, id) > (${last.createdAt}, ${last.id})` : Prisma.empty}
    ORDER BY created_at, id LIMIT ${limit}`)
    out.push(...page)
    if (page.length < limit) break
  }
  return out
}
async function readDone(db: PrismaClient, since: Date) {
  return db.$queryRaw<DoneRow[]>(Prisma.sql`
    SELECT id, title, COALESCE(strpos(result, ${LEFTOVERS_MARK}) > 0, false) AS "hasLeftovers"
    FROM work_tickets WHERE state = 'done' AND lane <> ${EXECUTION_LANE} AND done_at >= ${since}
    ORDER BY created_at, id LIMIT ${MAX_READ}`)
}


/** `answers` also reads whether each question a hold waits on was answered. It costs several reads a question, so the
 * graph_doctor tool asks for it and the runs inside whats_next and a close do not. */
export async function diagnose(db: PrismaClient, opts: { fix?: boolean; days?: number; now?: Date; cards?: string[]; answers?: boolean } = {}) {
  const now = opts.now ?? new Date()
  const days = Math.min(Math.max(Math.floor(opts.days ?? DEFAULT_DAYS), 1), 90)
  const faults: Fault[] = []
  const incomplete: string[] = []
  const stateSelect = { id: true, state: true } as const
  const [read, resting, done] = await Promise.all([
    db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null }, select: { fromNode: true, toNode: true }, take: MAX_READ }),
    readResting(db),
    readDone(db, new Date(now.getTime() - days * 86_400_000)),
  ])
  for (const [name, list] of [['blocks links', read], ['resting tickets', resting], ['done tickets', done]] as const)
    if (list.length >= MAX_READ) incomplete.push(`only ${MAX_READ} ${name} were read`)

  for (const t of done) if (!t.hasLeftovers)
    faults.push({ kind: 'closed-without-leftovers', node: `ticket:${t.id}`, detail: t.title, repairable: false })

  // Whether each blocker still needs work: a ticket by its state, a record by its status or passed gate.
  const sources = [...new Set(read.map(e => e.fromNode))]
  const named = [...sources.filter(n => n.startsWith('ticket:')).map(bare), ...resting.flatMap(t => strings(t.blockedOn))]
  const tickets = new Map((named.length ? await db.workTicket.findMany({ where: { id: { in: [...new Set(named)] } }, select: stateSelect }) : []).map(t => [t.id, t]))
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

  const into = (node: string) => edges.filter(e => e.toNode === node).map(e => e.fromNode)
  const answered = opts.answers
    ? await answeredRows(resting.filter(t => t.state === 'held').flatMap(t => into(`ticket:${t.id}`)), incomplete) : new Map<string, string>()
  const finished = (n: string) => open(n) === false || answered.has(n)
  const unexplained: Partial<Record<HoldGroup, number>> = {}

  for (const t of resting) {
    const node = `ticket:${t.id}`
    const blockedBy = into(node)
    if (t.state === 'ready') {
      const blockers = blockedBy.filter(n => open(n) === true)
      if (blockers.length) faults.push({ kind: 'ready-but-blocked', node, detail: `waits on ${blockers.join(', ')}`, repairable: false })
      if (!cleanContract(t.contract).goal) faults.push({ kind: 'ready-without-goal', node, detail: t.title, repairable: false })
      continue
    }
    // What the hold says it waits on: ticket ids in blockedOn, whole nodes in waits.on.
    const named = [...strings(t.blockedOn).filter(id => tickets.has(id)).map(id => `ticket:${id}`),
      ...strings(t.waitsOn)]
    const unlinked = [...new Set(named)].filter(n => !blockedBy.includes(n))
    if (unlinked.length) {
      const f: Fault = { kind: 'hold-link-missing', node, detail: `waits on ${unlinked.join(', ')} with no blocks link`, repairable: true }
      if (opts.fix) { await linkBlockers(db, t.id, unlinked); f.repaired = 'linked' }
      faults.push(f)
    } else if (blockedBy.length && blockedBy.every(finished)) {
      faults.push({ kind: 'blocker-gone', node, detail: `${blockedBy.map(n => answered.get(n) ?? `${n} is finished`).join(', ')} and the ticket is still held`, repairable: false })
    } else if (!blockedBy.length && !t.hasWaits && !t.hasHold && !strings(t.blockedOn).length
      && !t.hasReleases) {
      const group = holdGroup(t.resultStart ?? '')
      unexplained[group] = (unexplained[group] ?? 0) + 1
      faults.push({ kind: 'hold-unexplained', node, detail: t.title, repairable: false })
    }
  }

  // An open blocker record names the ticket that closes it, or gets one filed from the goal of a ticket it blocks. A
  // status that says nothing still blocks (recordOpen). Only a link that states how it closes is filed for, because a
  // blocks link without one is often an evidence receipt.
  const openRecords = sources.filter(n => n.startsWith('record:') && docs.has(n) && open(n) !== false).sort()
  let filing = 0
  const filed = new Map((openRecords.length
    ? await db.workTicket.findMany({ where: { sourceKey: { in: openRecords.map(closerKey) } }, select: { ...stateSelect, sourceKey: true } }) : []).map(t => [t.sourceKey, t]))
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
    const from = waiting.find(t => cleanContract(t.contract).goal)
    const closes = conditions[0]?.closes
    const f: Fault = { kind: 'blocker-without-ticket', node, repairable: !!from && !!closes,
      detail: !closes ? 'its blocks link says no closing condition' : from ? `blocks ticket:${from.id}` : 'no held or ready ticket with a goal to file under' }
    if (opts.fix && from && closes && filing < MAX_FILED) {
      filing++
      const kept = cleanContract(from.contract)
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

  if (opts.cards?.length) faults.push(...await cardFaults(db, opts.cards))

  for (const f of faults) f.steward = STEWARD[f.kind]
  const counts: Partial<Record<FaultKind, number>> = {}
  for (const f of faults) counts[f.kind] = (counts[f.kind] ?? 0) + 1
  const shown = [...faults].sort((a, b) => Number(b.repairable) - Number(a.repairable) || a.kind.localeCompare(b.kind) || a.node.localeCompare(b.node))
  const taken: Partial<Record<FaultKind, number>> = {}
  const list = shown.filter(f => (taken[f.kind] = (taken[f.kind] ?? 0) + 1) <= SHOWN_PER_KIND)
  return { days, counts, unexplained, stewards: byStewards(faults), faults: list, ...(shown.length > list.length ? { more: shown.length - list.length } : {}), repaired: faults.filter(f => f.repaired).length, incomplete }
}

/** The questions in `nodes` that were answered, each with the sentence that says so. An answer ends the wait. It may not
 * be a yes, so its label is given and the hold is left to whoever reads it. */
async function answeredRows(nodes: string[], incomplete: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(nodes)].filter(n => n.startsWith('row:')).map(bare).sort()
  if (ids.length > MAX_ANSWERS_READ) incomplete.push(`only ${MAX_ANSWERS_READ} of ${ids.length} questions had their answers read`)
  const read = ids.length ? await readAnswers(ids.slice(0, MAX_ANSWERS_READ)) : []
  return new Map(read.filter(a => a.state === 'answered').map(a => {
    const said = a.label || a.choice || a.steer
    return [`row:${a.id}`, `row:${a.id} is answered${said ? ` ("${said.replace(/\s+/g, ' ').slice(0, 120)}")` : ''}`]
  }))
}

/** The open cards: one that reaches no work or goal, and one that asks about tickets that are all finished. */
async function cardFaults(db: PrismaClient, cards: string[]): Promise<Fault[]> {
  const nodes = cards.map(id => `row:${id}`)
  const edges = await db.boardEdge.findMany({
    where: { board: BOARD, retiredAt: null, OR: [{ fromNode: { in: nodes } }, { toNode: { in: nodes } }] },
    select: { fromNode: true, toNode: true, kind: true }, take: MAX_READ,
  })
  const waiting = [...new Set(edges.filter(e => e.kind === 'blocks' && e.toNode.startsWith('ticket:')).map(e => bare(e.toNode)))]
  const state = new Map((waiting.length ? await db.workTicket.findMany({ where: { id: { in: waiting } }, select: { id: true, state: true } }) : []).map(t => [t.id, t.state]))
  return nodes.flatMap((node): Fault[] => {
    const near = edges.filter(e => e.fromNode === node || e.toNode === node)
    // A record that merely cites a card (a move log, a pass) does not say what the card is for.
    const others = near.filter(e => e.fromNode === node || !(e.kind === 'cites' && e.fromNode.startsWith('record:')))
      .map(e => (e.fromNode === node ? e.toNode : e.fromNode))
    const out: Fault[] = []
    if (!others.some(n => /^(ticket|goal|record|bar):/.test(n)))
      out.push({ kind: 'card-without-link', node, detail: others.some(n => n.startsWith('row:')) ? 'it links only to other cards' : 'it links to nothing', repairable: false })
    const blocks = edges.filter(e => e.kind === 'blocks' && e.fromNode === node && e.toNode.startsWith('ticket:')).map(e => bare(e.toNode))
    if (blocks.length && blocks.every(id => state.get(id) === 'done'))
      out.push({ kind: 'card-for-finished-work', node, detail: `it blocks ${blocks.map(id => `ticket:${id}`).join(', ')}, already finished`, repairable: false })
    return out
  })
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
