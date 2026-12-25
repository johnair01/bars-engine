/** @file Reads the one snapshot whats-next.ts answers from. Read only. */
import type { PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { openLoops } from '@/lib/work/loop-position'
import { cleanContract } from '@/lib/work/contract'
import { diagnose, MAX_READ } from './doctor'
import { decisionQueue } from './look-app/look'
import { MAX_PULLS, readPulls, type ReadPulls } from './pr-state'
import { awardRow, dayRate, type DayRate } from './vibeulon-rate'
import { waitedPulls, whatsNext, type NextAnswer } from './whats-next'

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

export async function readWhatsNext(db: PrismaClient, opts: { by?: string; lane?: string } = {}, read: ReadPulls = readPulls): Promise<NextAnswer> {
  const unread = ['His steps list.', 'The ship queue.']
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
  if (!opts.by) unread.push('Your open loops: give `by`, the name you gave work_begin.')
  if (rows.length >= MAX_READ) unread.push(`Tickets past the first ${MAX_READ}.`)
  if (edges.length >= MAX_READ) unread.push(`Links past the first ${MAX_READ}.`)

  const held = rows.filter(t => t.state === 'held').map(t => ({ id: t.id, title: t.title,
    why: [String((t.basis as Basis | null)?.hold?.reason ?? ''), t.result ?? ''].join(' ') }))
  const pulls = await read([...new Set(held.flatMap(t => waitedPulls(t.why)))].slice(0, MAX_PULLS))

  const blocks = edges.map(e => ({ from: e.fromNode, to: e.toNode }))
  const ids = [...new Set(blocks.flatMap(e => [e.from, e.to]).filter(n => n.startsWith('ticket:')).map(n => n.slice(7)))]
  const states = new Map((ids.length ? await db.workTicket.findMany({ where: { id: { in: ids } }, select: { id: true, state: true } }) : [])
    .map(t => [`ticket:${t.id}`, t.state !== 'done']))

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
    blockersDone: report.faults.filter(f => f.kind === 'blocker-gone').map(f => f.node.slice(7)),
    pulls,
    decision: decisions[0] ?? null,
    rates,
    unread,
  })
}
