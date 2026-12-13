/**
 * @file The `board_edges` table: read a node's neighbours, walk a goal's
 * frontier, and backfill from what the store already holds. The rules live in edges.ts.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'
import { EDGE_KINDS, edgesOfRow, frontier, nodeId, type Edge, type OpenState } from './edges'
import { readAnswers } from './mcp-reads'
import { latestDoc } from './store'
import { keepExistingRecords, RECORD_KINDS, ROW_KINDS, writeEdges, writeTicketEdges } from './edges-write'
import { edgesOfRecord, liveBuiltBy } from './edges'
import { liveManifest } from '@/lib/live/store'

export { edgesAfterWrite, writeEdges, writeRecordEdges, writeRowEdges, writeTicketEdges } from './edges-write'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
export interface Neighbour { node: string; kind: string; direction: 'out' | 'in'; source: string }

/** A node's live edges, out (what it names) and in (what names it), at most `limit`. */
export async function neighbours(node: string, opts: { direction?: 'out' | 'in' | 'both'; kind?: string; limit?: number } = {}, db: Db = defaultDb): Promise<Neighbour[]> {
  const n = nodeId(node)
  const dir = opts.direction ?? 'both'
  const kind = opts.kind && (EDGE_KINDS as readonly string[]).includes(opts.kind) ? opts.kind : undefined
  const take = Math.max(1, Math.min(opts.limit ?? 40, 100))
  const [out, inn] = await Promise.all([
    dir === 'in' ? [] : db.boardEdge.findMany({ where: { board: BOARD, fromNode: n, retiredAt: null, kind }, take, orderBy: { createdAt: 'desc' } }),
    dir === 'out' ? [] : db.boardEdge.findMany({ where: { board: BOARD, toNode: n, retiredAt: null, kind }, take, orderBy: { createdAt: 'desc' } }),
  ])
  return [
    ...out.map(e => ({ node: e.toNode, kind: e.kind, direction: 'out' as const, source: e.source })),
    ...inn.map(e => ({ node: e.fromNode, kind: e.kind, direction: 'in' as const, source: e.source })),
  ].slice(0, take)
}

/** The goal nodes under a goal: itself and every LensGoal below it, each by id and by stable key. */
async function goalTree(goal: string, db: Db): Promise<{ nodes: string[]; title: string | null }> {
  const key = goal.replace(/^goal:/, '').trim()
  const root = await db.lensGoal.findFirst({ where: { OR: [{ id: key }, { stableKey: key }] } })
  if (!root) return { nodes: [`goal:${key}`], title: null }
  const ids = new Set<string>([root.id]); const nodes = new Set<string>([`goal:${root.id}`, `goal:${root.stableKey}`, `goal:${key}`])
  let ring = [root.id]
  for (let d = 0; d < 6 && ring.length; d++) {
    const kids = await db.lensGoal.findMany({ where: { parentGoalId: { in: ring }, status: { notIn: ['archived', 'superseded', 'skipped'] } } })
    ring = kids.map(k => k.id).filter(id => !ids.has(id))
    for (const k of kids) { ids.add(k.id); nodes.add(`goal:${k.id}`); nodes.add(`goal:${k.stableKey}`) }
  }
  return { nodes: [...nodes], title: root.title }
}

export interface FrontierLine { node: string; title: string; unblocks: number; serves: boolean; open: OpenState; ticket?: string }

/**
 * A goal's frontier, at most `limit` lines: what serves the goal or blocks something that does, still open, ranked by
 * what each one unblocks. Rows are open while unanswered; tickets while ready, claimed or held.
 */
export async function goalFrontier(goal: string, limit = 15, db: Db = defaultDb) {
  const tree = await goalTree(goal, db)
  const served = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'serves', toNode: { in: tree.nodes }, retiredAt: null }, select: { fromNode: true } })
  const blocks = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null }, select: { fromNode: true, toNode: true }, take: 5000 })
  const edges: Edge[] = blocks.map(b => ({ from: b.fromNode, to: b.toNode, kind: 'blocks' }))
  const nodes = new Set<string>([...served.map(s => s.fromNode), ...edges.flatMap(e => [e.from, e.to])])
  const rows = [...nodes].filter(n => n.startsWith('row:')).map(n => n.slice(4)).slice(0, 300)
  const tickets = [...nodes].filter(n => n.startsWith('ticket:')).map(n => n.slice(7))
  const [answers, ticketRows] = await Promise.all([
    rows.length ? readAnswers(rows) : Promise.resolve([]),
    tickets.length ? db.workTicket.findMany({ where: { id: { in: tickets } }, select: { id: true, state: true, title: true } }) : Promise.resolve([]),
  ])
  const state = new Map<string, OpenState>()
  for (const a of answers) state.set(`row:${a.id}`, a.state === 'answered' ? false : a.state === 'open' ? true : null)
  for (const t of ticketRows) state.set(`ticket:${t.id}`, ['ready', 'claimed', 'held'].includes(t.state))
  const ranked = frontier([...new Set(served.map(s => s.fromNode))], edges, n => (state.has(n) ? state.get(n)! : null)).slice(0, limit)
  const titleOf = new Map(ticketRows.map(t => [`ticket:${t.id}`, t.title]))
  const lines: FrontierLine[] = []
  for (const r of ranked) {
    let title = titleOf.get(r.node) ?? ''
    if (!title && r.node.startsWith('row:')) {
      const d = (await latestDoc(BOARD, 'rows', r.node.slice(4))) as Record<string, unknown> | null
      title = String(d?.q ?? d?.title ?? d?.pos ?? d?.lookTitle ?? '').replace(/\s+/g, ' ').slice(0, 120)
    }
    const t = r.node.startsWith('row:') ? await db.boardEdge.findFirst({ where: { board: BOARD, toNode: r.node, kind: 'answers', retiredAt: null }, select: { fromNode: true } }) : null
    lines.push({ ...r, title, ...(t ? { ticket: t.fromNode } : {}) })
  }
  return { goal, goalTitle: tree.title, goalNodes: tree.nodes.length, served: served.length, frontier: lines }
}

/** His active goals, so a client can find the id to walk. */
export async function listGoals(db: Db = defaultDb) {
  const goals = await db.lensGoal.findMany({ where: { status: 'active' }, orderBy: [{ cadence: 'asc' }, { keepOrder: 'asc' }], take: 60,
    select: { id: true, stableKey: true, title: true, cadence: true, domain: true, parentGoalId: true } })
  return goals
}

/**
 * Write the edges the store already implies: every row's and record's fields, every ticket's basis, brief and result,
 * and each live game whose put named a record as its author. Idempotent; a second run adds nothing. Reads the latest save
 * of each row and record in pages, ordered by id.
 */
export async function backfillEdges(db: Db = defaultDb, opts: { after?: string; take?: number } = {}) {
  const take = Math.max(1, Math.min(opts.take ?? 300, 1000))
  const ids = await db.$queryRaw<{ doc_id: string; collection: string }[]>`
    SELECT DISTINCT doc_id, collection FROM board_saves WHERE board = ${BOARD} AND collection IN ('rows', 'records')
      AND doc_id > ${opts.after ?? ''}
    ORDER BY doc_id ASC LIMIT ${take}`
  let rows = 0, records = 0, edges = 0
  for (const { doc_id, collection } of ids) {
    const data = (await latestDoc(BOARD, collection, doc_id)) as Record<string, unknown> | null
    if (!data) continue
    const es = await keepExistingRecords(db, collection === 'rows' ? edgesOfRow(doc_id, data) : edgesOfRecord(doc_id, data))
    // Replace, so a link the doc no longer implies (a sentence split into ids, a pass never posted) is retired, not kept.
    await writeEdges(db, es, 'backfill', collection === 'rows'
      ? { from: nodeId(doc_id), kinds: ROW_KINDS } : { from: nodeId(doc_id, 'record'), kinds: RECORD_KINDS })
    if (collection === 'rows') rows++; else records++
    edges += es.length
  }
  let tickets = 0, live = 0
  if (!opts.after) {
    const all = await db.workTicket.findMany({ select: { id: true, brief: true, basis: true, result: true }, take: 5000 })
    for (const t of all) { await writeTicketEdges(db, t, 'backfill'); tickets++ }
    const m = await liveManifest(true).catch(() => null)
    const seen = new Set<string>()
    for (const [path, entry] of Object.entries(m?.files ?? {})) {
      const e = liveBuiltBy(path, entry.by)
      if (!e || seen.has(`${e.from}|${e.to}`)) continue
      seen.add(`${e.from}|${e.to}`)
      if (!(await latestDoc(BOARD, 'records', e.to.slice('record:'.length)))) continue
      await writeEdges(db, [e], 'backfill'); live++
    }
  }
  const next = ids.length === take ? ids[ids.length - 1].doc_id : null
  return { rows, records, edges, tickets, live, next }
}
