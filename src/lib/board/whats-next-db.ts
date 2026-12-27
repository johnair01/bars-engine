/** @file Reads the one snapshot whats-next.ts answers from. Read only. */
import type { PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { openLoops } from '@/lib/work/loop-position'
import { cleanContract } from '@/lib/work/contract'
import { diagnose, MAX_READ } from './doctor'
import { decisionQueue } from './look-app/look'
import { MAX_PULLS, readPulls, type ReadPulls } from './pr-state'
import { awardRow, dayRate, type DayRate } from './vibeulon-rate'
import { readShipQueue, type ReadQueue } from './ship-queue-read'
import { namedPulls, ownPulls, waitedPulls, whatsNext, type NextAnswer } from './whats-next'

const BOARD = 'council'
type Basis = { hold?: { reason?: unknown } | null; contract?: unknown }

/** Yesterday and today (UTC), from the move and award records saved since yesterday began. */
async function readRates(db: PrismaClient, now = new Date()): Promise<DayRate[]> {
  const days = [1, 0].map(back => new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10))
  const since = new Date(`${days[0]}T00:00:00Z`)
  const heads = (prefix: string) => db.boardDocHead.findMany({
    where: { board: BOARD, collection: 'records', docId: { startsWith: prefix }, receivedAt: { gte: since } },
    select: { docId: true, saveId: true }, take: MAX_READ })
  const [moves, awards] = await Promise.all([heads('move-'), heads('award-')])
  const saves = await db.boardSave.findMany({ where: { id: { in: awards.map(a => a.saveId) } }, select: { data: true } })
  const rows = saves.flatMap(s => awardRow(s.data) ?? [])
  return days.map(day => dayRate(day, moves.map(m => m.docId), rows))
}

/** His steps that are not done, retired or settled by a `resolved` record. */
export async function readSteps(db: PrismaClient) {
  // Two reads: in one capped read, the thousands of settled questions fill the cap and no step is ever seen.
  const [heads, done] = await Promise.all([
    db.boardDocHead.findMany({ where: { board: BOARD, collection: 'steps' }, select: { docId: true, saveId: true }, orderBy: { receivedAt: 'desc' }, take: MAX_READ }),
    db.boardDocHead.findMany({ where: { board: BOARD, collection: 'resolved', docId: { startsWith: 'steps--' } }, select: { docId: true }, orderBy: { receivedAt: 'desc' }, take: MAX_READ }),
  ])
  const settled = new Set(done.map(h => h.docId.slice(7)))
  const steps = heads.filter(h => !settled.has(h.docId))
  const saves = await db.boardSave.findMany({ where: { id: { in: steps.map(h => h.saveId) } }, select: { docId: true, data: true } })
  return saves.flatMap(s => {
    const d = (s.data ?? {}) as { do?: unknown; due?: unknown; done?: unknown; optional?: unknown; retired?: unknown; deprecated?: unknown }
    // An optional step never crowds out his real ones.
    // A retired or deprecated step is composted, though nothing marks it done.
    return d.done === true || d.optional === true || d.retired || d.deprecated || typeof d.do !== 'string' ? [] : [{ id: s.docId, do: d.do, due: typeof d.due === 'string' ? d.due : '' }]
  })
}

async function readBatch(db: PrismaClient) {
  const t = await db.workTicket.findFirst({ where: { title: { startsWith: 'Read ship batch ' }, state: { not: 'done' } },
    select: { id: true, title: true, state: true, basis: true } })
  if (!t) return null
  const carried = (t.basis as { carried?: unknown[] } | null)?.carried
  return { id: t.id, n: Number(t.title.replace(/\D+/g, '')), state: t.state, answered: Boolean(carried?.length) }
}

export async function readWhatsNext(db: PrismaClient, opts: { by?: string; lane?: string } = {}, read: ReadPulls = readPulls,
  readQueue: ReadQueue = readShipQueue): Promise<NextAnswer> {
  const unread: string[] = []
  const lane = opts.lane || 'claude'
  const [loops, rows, edges, report, queue, rates] = await Promise.all([
    opts.by ? openLoops(db, opts.by) : Promise.resolve([]),
    db.workTicket.findMany({ where: { state: { in: ['ready', 'held'] }, lane: { not: EXECUTION_LANE } },
      select: { id: true, title: true, state: true, lane: true, result: true, basis: true }, orderBy: { createdAt: 'asc' }, take: MAX_READ }),
    db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null }, select: { fromNode: true, toNode: true }, take: MAX_READ }),
    diagnose(db),
    decisionQueue({ limit: 1 }),
    readRates(db),
  ])
  const goalOf = async (ids: string[]) => new Set((ids.length
    ? await db.workTicket.findMany({ where: { id: { in: ids } }, select: { id: true, basis: true } }) : [])
    .filter(t => cleanContract((t.basis as Basis | null)?.contract).goal).map(t => t.id))
  // Each of these may fail alone; a failed read is named and the rest of the answer stands.
  const failed = (what: string) => (e: unknown) => { unread.push(`${what} (${e instanceof Error ? e.message : String(e)}).`); return undefined }
  const [steps, shipQueue, batch] = await Promise.all([
    readSteps(db).catch(failed('His steps list')),
    readQueue(goalOf).catch(failed('The ship queue')),
    readBatch(db).catch(failed('The ship batch ticket')),
  ])
  if (!opts.by) unread.push('Your open loops: give `by`, the name you gave work_begin.')
  if (rows.length >= MAX_READ) unread.push(`Tickets past the first ${MAX_READ}.`)
  if (edges.length >= MAX_READ) unread.push(`Links past the first ${MAX_READ}.`)

  const held = rows.filter(t => t.state === 'held').map(t => ({ id: t.id, title: t.title,
    why: [String((t.basis as Basis | null)?.hold?.reason ?? ''), t.result ?? ''].join(' ') }))
  const blocks = edges.map(e => ({ from: e.fromNode, to: e.toNode }))
  const ids = [...new Set(blocks.flatMap(e => [e.from, e.to]).filter(n => n.startsWith('ticket:')).map(n => n.slice(7)))]
  const states = new Map((ids.length ? await db.workTicket.findMany({ where: { id: { in: ids } }, select: { id: true, state: true } }) : [])
    .map(t => [`ticket:${t.id}`, t.state !== 'done']))

  const blockersDone = report.faults.filter(f => f.kind === 'blocker-gone').map(f => f.node.slice(7))
  const feeding = [...new Set(blocks.filter(e => blockersDone.includes(e.to.slice(7)) && e.from.startsWith('ticket:')).map(e => e.from.slice(7)))]
  const results = Object.fromEntries((feeding.length
    ? await db.workTicket.findMany({ where: { id: { in: feeding } }, select: { id: true, result: true } }) : [])
    .map(t => [`ticket:${t.id}`, t.result ?? '']))
  const own: Record<string, string[]> = {}
  for (const e of held.length ? await db.boardEdge.findMany({ where: { board: BOARD, kind: 'built_by', retiredAt: null,
    fromNode: { in: held.map(t => `ticket:${t.id}`) }, toNode: { startsWith: 'pr:' } }, select: { fromNode: true, toNode: true } }) : [])
    (own[e.fromNode.slice(7)] ??= []).push(e.toNode)
  // What would clear a hold is read first, so the cap drops the least telling reads.
  const wanted = [...new Set([...Object.values(results).flatMap(namedPulls), ...held.flatMap(t => ownPulls(t.why, own[t.id])), ...held.flatMap(t => waitedPulls(t.why))])]
  const pulls = await read(wanted.slice(0, MAX_PULLS))

  const decisions = (queue as { structuredContent?: { decisions?: { id: string; title: string; ask: string }[] } }).structuredContent?.decisions ?? []
  return whatsNext({
    loops: loops.map(l => ({ ticketId: String((l as { ticketId?: string }).ticketId ?? ''), stage: String((l as { stage?: string }).stage ?? ''),
      title: rows.find(t => t.id === (l as { ticketId?: string }).ticketId)?.title ?? String((l as { line?: string }).line ?? '').split('"')[1] ?? '' })),
    held,
    ready: rows.filter(t => t.state === 'ready' && t.lane === lane).map(t => ({ id: t.id, title: t.title,
      goal: Boolean(cleanContract((t.basis as Basis | null)?.contract).goal) })),
    blocks,
    // A record's state is not read here, so it stays unknown and holds its ticket back.
    open: node => states.get(node) ?? null,
    blockersDone,
    results,
    own,
    pulls,
    decision: decisions[0] ?? null,
    rates,
    today: new Date().toISOString().slice(0, 10),
    steps,
    queue: shipQueue,
    batch,
    unread,
  })
}
