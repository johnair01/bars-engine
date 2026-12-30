/**
 * @file The `board_edges` table: read a node's neighbours, walk a goal's
 * frontier, and backfill from what the store already holds. The rules live in edges.ts.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'
import { EDGE_KINDS, edgesOfRow, frontier, nodeId, type Edge, type OpenState } from './edges'
import { readAnswers } from './mcp-reads'
import { latestDoc } from './store'
import { droppedBlocks, keepExistingRecords, retireBlocks, RECORD_KINDS, retireStaleGoalEdges, ROW_KINDS, writeEdges, writeEdgesBatch } from './edges-write'
import { edgesOfTicket } from './edges'
import { contractOf } from '@/lib/work/contract'
import { edgesOfRecord, liveBuiltBy, liveUnderTicket } from './edges'
import { liveManifest } from '@/lib/live/store'
import { isPrivateDoc } from '@/lib/graph/subgraph'
import { bottlenecks } from './bottlenecks'
import { backfillDepends } from './edges-depends'
import { blockSnapshot, type BlockSnapshot } from './bottlenecks-db'
import { deliveryOf, readPulls, shipNextProblems } from './pr-state'
import { closingOf } from './closing'
import { gatesDue, milestoneTickets, type GateDue } from './gates-due'

export { edgesAfterWrite, writeEdges, writeEdgesBatch, writeRecordEdges, writeRowEdges, writeTicketEdges } from './edges-write'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
export interface Neighbour { node: string; kind: string; direction: 'out' | 'in'; source: string }

/** A LensGoal by either of its ids. Links are stored under whichever id the writer used, so a reader asks for both. */
export async function resolveGoalNode(node: string, db: Db = defaultDb) {
  if (!node.startsWith('goal:')) return null
  const key = node.slice('goal:'.length).trim()
  return db.lensGoal.findFirst({ where: { OR: [{ id: key }, { stableKey: key }] }, select: { id: true, stableKey: true, playerId: true, title: true, cadence: true, domain: true, status: true, parentGoalId: true } })
}

/** A node's live edges, out (what it names) and in (what names it), at most `limit`. A goal answers for both its ids. */
export async function neighbours(node: string, opts: { direction?: 'out' | 'in' | 'both'; kind?: string; limit?: number } = {}, db: Db = defaultDb): Promise<Neighbour[]> {
  const n = nodeId(node)
  const goal = await resolveGoalNode(n, db)
  const at = goal ? { in: [`goal:${goal.id}`, `goal:${goal.stableKey}`] } : n
  const dir = opts.direction ?? 'both'
  const kind = opts.kind && (EDGE_KINDS as readonly string[]).includes(opts.kind) ? opts.kind : undefined
  const take = Math.max(1, Math.min(opts.limit ?? 40, 100))
  const [out, inn] = await Promise.all([
    dir === 'in' ? [] : db.boardEdge.findMany({ where: { board: BOARD, fromNode: at, retiredAt: null, kind }, take, orderBy: { createdAt: 'desc' } }),
    dir === 'out' ? [] : db.boardEdge.findMany({ where: { board: BOARD, toNode: at, retiredAt: null, kind }, take, orderBy: { createdAt: 'desc' } }),
  ])
  // Something that names a goal by both ids is one link, not two.
  const seen = new Set<string>()
  return [
    ...out.map(e => ({ node: e.toNode, kind: e.kind, direction: 'out' as const, source: e.source })),
    ...inn.map(e => ({ node: e.fromNode, kind: e.kind, direction: 'in' as const, source: e.source })),
  ].filter(l => { const k = `${l.direction}|${l.kind}|${l.node}`; return seen.has(k) ? false : (seen.add(k), true) }).slice(0, take)
}

/**
 * One page of a node's live links, newest first, with how many links of each kind it has in each direction and the
 * cursor for the next page (2026-12-30). A walk can go as far as a step needs, and a cut page never hides how much is
 * left: `counts` is the whole, `next` is passed back as `before`.
 */
export async function neighbourPage(node: string, opts: { direction?: 'out' | 'in' | 'both'; kind?: string; limit?: number; before?: string } = {},
  db: Db = defaultDb): Promise<{ links: (Neighbour & { at: string })[]; counts: { out: Record<string, number>; in: Record<string, number> }; more: boolean; next: string | null }> {
  const n = nodeId(node)
  const goal = await resolveGoalNode(n, db)
  const at = goal ? { in: [`goal:${goal.id}`, `goal:${goal.stableKey}`] } : n
  const dir = opts.direction ?? 'both'
  const kind = opts.kind && (EDGE_KINDS as readonly string[]).includes(opts.kind) ? opts.kind : undefined
  const take = Math.max(1, Math.min(opts.limit ?? 40, 100))
  const before = opts.before && !Number.isNaN(Date.parse(opts.before)) ? { lt: new Date(opts.before) } : undefined
  const live = { board: BOARD, retiredAt: null, kind }
  const [out, inn, outCounts, inCounts] = await Promise.all([
    dir === 'in' ? [] : db.boardEdge.findMany({ where: { ...live, fromNode: at, createdAt: before }, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    dir === 'out' ? [] : db.boardEdge.findMany({ where: { ...live, toNode: at, createdAt: before }, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    dir === 'in' ? [] : db.boardEdge.groupBy({ by: ['kind'], where: { ...live, fromNode: at }, _count: { _all: true } }),
    dir === 'out' ? [] : db.boardEdge.groupBy({ by: ['kind'], where: { ...live, toNode: at }, _count: { _all: true } }),
  ])
  const seen = new Set<string>()
  const merged = [
    ...out.map(e => ({ node: e.toNode, kind: e.kind, direction: 'out' as const, source: e.source, at: e.createdAt.toISOString() })),
    ...inn.map(e => ({ node: e.fromNode, kind: e.kind, direction: 'in' as const, source: e.source, at: e.createdAt.toISOString() })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  const links = merged.filter(l => { const k = `${l.direction}|${l.kind}|${l.node}`; return seen.has(k) ? false : (seen.add(k), true) }).slice(0, take)
  const tally = (rows: { kind: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map(r => [r.kind, r._count._all]))
  const more = merged.length > links.length || out.length === take || inn.length === take
  return { links, counts: { out: tally(outCounts), in: tally(inCounts) }, more, next: more && links.length ? links[links.length - 1].at : null }
}

/** The goal nodes under a goal: itself and every LensGoal below it, each by id and by stable key. */
async function goalTree(goal: string, db: Db): Promise<{ nodes: string[]; title: string | null }> {
  // A campaign is a record that other records serve, so its own frontier can be walked too.
  if (goal.trim().startsWith('record:')) {
    const node = goal.trim()
    const d = (await latestDoc(BOARD, 'records', node.slice('record:'.length))) as Record<string, unknown> | null
    return { nodes: [node], title: typeof d?.title === 'string' && !isPrivateDoc(d) ? d.title : null }
  }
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

export interface FrontierLine { node: string; title: string; unblocks: number; serves: boolean; open: OpenState; ticket?: string; milestone?: string }

/** The milestone a ticket attempts: its contract's, or a `milestone` on its basis. */
function ticketMilestone(t: { basis?: unknown; brief?: string | null }): string | null {
  const b = t.basis && typeof t.basis === 'object' ? (t.basis as { milestone?: unknown; contract?: { milestone?: unknown } }) : null
  const own = b?.contract?.milestone ?? b?.milestone
  const text = typeof own === 'string' && own.trim() ? own.trim() : contractOf(t.basis, t.brief ?? '').milestone
  return text && text.trim() ? text.trim() : null
}

/** Read only milestone fields for ranked tickets. The brief is a legacy fallback, not ranking input.
 * Keep its read bounded even if a caller requests more than the tool's usual 40 lines. Never fetch basis history. */
async function rankedTicketMilestones(db: Db, ids: string[]) {
  const milestones = new Map<string, string | null>()
  const pageSize = 16
  for (let i = 0; i < ids.length; i += pageSize) {
    const page = ids.slice(i, i + pageSize)
    const rows = await db.$queryRaw<{ id: string; basis: unknown; brief: string }[]>`
      SELECT id, jsonb_build_object(
        'milestone', basis->'milestone',
        'contract', jsonb_build_object('milestone', basis->'contract'->'milestone')
      ) AS basis, brief
      FROM work_tickets WHERE id IN (${Prisma.join(page)})`
    for (const row of rows) milestones.set(`ticket:${row.id}`, ticketMilestone(row))
  }
  return milestones
}

/**
 * A goal's frontier, at most `limit` lines: what serves the goal or blocks something that does, still open, ranked by
 * what each one unblocks. Rows are open while unanswered; tickets while ready, claimed or held.
 */
export async function goalFrontier(goal: string, limit = 15, db: Db = defaultDb) {
  const tree = await goalTree(goal, db)
  const served = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'serves', toNode: { in: tree.nodes }, retiredAt: null }, select: { fromNode: true } })
  const servedNodes = [...new Set(served.map(s => s.fromNode))]
  const snap = await blockSnapshot(servedNodes, db)
  const edges: Edge[] = snap.edges.map(b => ({ from: b.from, to: b.to, kind: 'blocks' }))
  const nodes = new Set<string>([...served.map(s => s.fromNode), ...edges.flatMap(e => [e.from, e.to])])
  const rows = [...nodes].filter(n => n.startsWith('row:')).map(n => n.slice(4)).slice(0, 300)
  const tickets = [...nodes].filter(n => n.startsWith('ticket:')).map(n => n.slice(7))
  const [answers, ticketRows] = await Promise.all([
    rows.length ? readAnswers(rows) : Promise.resolve([]),
    tickets.length ? db.workTicket.findMany({ where: { id: { in: tickets } }, select: { id: true, state: true, title: true } }) : Promise.resolve([]),
  ])
  const state = new Map<string, OpenState>()
  for (const a of answers) state.set(`row:${a.id}`, a.state === 'answered' ? false : a.state === 'open' ? true : null)
  for (const t of ticketRows) {
    const node = `ticket:${t.id}`
    state.set(node, snap.undelivered.includes(node) ? snap.open(node) : ['ready', 'claimed', 'held'].includes(t.state))
  }
  for (const n of nodes) if (n.startsWith('record:')) state.set(n, snap.open(n))
  const ranked = frontier(servedNodes, edges, n => (state.has(n) ? state.get(n)! : null)).slice(0, limit)
  const titleOf = new Map(ticketRows.map(t => [`ticket:${t.id}`, t.title]))
  const milestoneOf = await rankedTicketMilestones(db, ranked.filter(r => r.node.startsWith('ticket:')).map(r => r.node.slice(7)))
  const lines: FrontierLine[] = []
  for (const r of ranked) {
    let title = titleOf.get(r.node) ?? snap.titles.get(r.node) ?? ''
    if (!title && r.node.startsWith('row:')) {
      const d = (await latestDoc(BOARD, 'rows', r.node.slice(4))) as Record<string, unknown> | null
      title = String(d?.q ?? d?.title ?? d?.pos ?? d?.lookTitle ?? '').replace(/\s+/g, ' ').slice(0, 120)
    }
    const t = r.node.startsWith('row:') ? await db.boardEdge.findFirst({ where: { board: BOARD, toNode: r.node, kind: 'answers', retiredAt: null }, select: { fromNode: true } }) : null
    const milestone = milestoneOf.get(r.node)
    lines.push({ ...r, title, ...(t ? { ticket: t.fromNode } : {}), ...(milestone ? { milestone } : {}) })
  }
  const groups = new Map<string, string[]>()
  for (const l of lines) if (l.milestone) (groups.get(l.milestone) ?? groups.set(l.milestone, []).get(l.milestone)!).push(l.node)
  const milestones = [...groups].map(([milestone, nodes]) => ({ milestone, node: `milestone:${milestone}`, tickets: nodes }))
  return { goal, goalTitle: tree.title, goalNodes: tree.nodes.length, served: served.length, frontier: lines, ...(milestones.length ? { milestones } : {}), bottlenecks: goalBottlenecks(snap, servedNodes, limit),
    gatesDue: await goalGatesDue(snap, servedNodes, db) }
}

/**
 * What holds this goal back: the blockers among the nodes the goal rests on, with what the store could not say beside
 * them. `complete` is false whenever something was cut, unreadable, contradicted or of unknown state, so a short list
 * is never read as a clear road.
 */
function goalBottlenecks(snap: BlockSnapshot, served: string[], limit: number) {
  const gates = new Map<string, string[]>()
  for (const e of snap.edges) (gates.get(e.to) ?? gates.set(e.to, []).get(e.to)!).push(e.from)
  const tree = new Set(served), stack = [...served]
  while (stack.length) for (const g of gates.get(stack.pop()!) ?? []) if (!tree.has(g)) { tree.add(g); stack.push(g) }
  const edges = snap.edges.filter(e => tree.has(e.from) && tree.has(e.to))
  const r = bottlenecks(edges, snap.open)
  const issues = snap.issues.filter(i => tree.has(i.node))
  const undelivered = snap.undelivered.filter(n => tree.has(n))
  const pulls = snap.pulls.filter(p => p.tickets.some(t => tree.has(t)))
  return {
    pulls, shipNext: pulls.map(p => ({ node: p.node, problems: shipNextProblems(p) })).filter(p => p.problems.length),
    top: r.bottlenecks.slice(0, limit).map(b => ({ ...b, title: snap.titles.get(b.node) ?? '', closing: closingOf(snap.docs.get(b.node) ?? {}) })),
    total: r.bottlenecks.length,
    edges: { stored: edges.filter(e => e.source === 'edge').length, declared: edges.filter(e => e.source !== 'edge').length },
    cycles: r.cycles, unknownGates: r.unknownGates, undelivered, issues, incomplete: snap.incomplete,
    complete: !r.cycles.length && !r.unknownGates.length && !issues.length && !snap.incomplete.length,
  }
}

/** The milestones under this goal whose tickets are all finished and whose gate is not recorded. */
async function goalGatesDue(snap: BlockSnapshot, served: string[], db: Db): Promise<GateDue[]> {
  const docs = [...snap.docs].filter(([node]) => served.includes(node))
  const ids = [...new Set(docs.flatMap(([, d]) => milestoneTickets(d)))]
  if (!ids.length) return []
  const [tickets, built] = await Promise.all([
    db.workTicket.findMany({ where: { id: { in: ids.map(t => t.slice(7)) } }, select: { id: true, state: true } }),
    db.boardEdge.findMany({ where: { board: BOARD, kind: 'built_by', retiredAt: null, fromNode: { in: ids }, toNode: { startsWith: 'pr:' } }, select: { fromNode: true, toNode: true } }),
  ])
  const pulls = built.length ? await readPulls([...new Set(built.map(b => b.toNode))]) : []
  const delivery = new Map([...new Set(built.map(b => b.fromNode))].map(t =>
    [t, deliveryOf(pulls.filter(p => built.some(b => b.fromNode === t && b.toNode === p.node)))]))
  return gatesDue(docs, new Map(tickets.map(t => [`ticket:${t.id}`, t.state])), delivery)
}

/** His active goals, so a client can find the id to walk. */
export async function listGoals(db: Db = defaultDb) {
  const goals = await db.lensGoal.findMany({ where: { status: 'active' }, orderBy: [{ cadence: 'asc' }, { keepOrder: 'asc' }], take: 60,
    select: { id: true, stableKey: true, title: true, cadence: true, domain: true, parentGoalId: true } })
  return goals
}

export type BackfillPass = 'docs' | 'tickets' | 'live' | 'depends'

/**
 * Write the edges the store already implies, one pass at a time so each call fits the 60 s MCP limit:
 * `docs` (default): every row's and record's fields, paged by doc id;
 * `tickets`: every ticket's basis, brief and result, paged by ticket id, edges written in batches;
 * `live`: each live game whose put named a record as its author, paged by file path;
 * `depends`: the `blocks` edges record bodies declare (edges-depends.ts), after `docs` has written the campaign links.
 * Each pass answers `next` (a cursor to pass back as `after`) until it is null. Idempotent; a second run adds nothing.
 */
export async function backfillEdges(db: Db = defaultDb, opts: { after?: string; take?: number; pass?: BackfillPass } = {}) {
  const pass: BackfillPass = opts.pass ?? 'docs'
  if (pass === 'tickets') return backfillTickets(db, opts)
  if (pass === 'live') return backfillLive(db, opts)
  if (pass === 'depends') {
    const r = await backfillDepends(db, opts)
    return { pass, rows: 0, records: r.records, edges: r.edges, tickets: 0, live: 0, next: r.next }
  }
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
    if (collection === 'records') await retireBlocks(db, await droppedBlocks(db, new Map([[nodeId(doc_id, 'record'), data]])))
    if (collection === 'rows') rows++; else records++
    edges += es.length
  }
  const next = ids.length === take ? ids[ids.length - 1].doc_id : null
  return { pass, rows, records, edges, tickets: 0, live: 0, next }
}

async function backfillTickets(db: Db, opts: { after?: string; take?: number }) {
  // Whole basis, brief and result per ticket, so a page stays at 100: 1000 of them could pass 5 MB (2026-12-30).
  const take = Math.max(1, Math.min(opts.take ?? 100, 100))
  // read-shape: bounded by take, at most 100, paged by id through `next`
  const page = await db.workTicket.findMany({
    where: opts.after ? { id: { gt: opts.after } } : undefined, orderBy: { id: 'asc' }, take,
    select: { id: true, brief: true, basis: true, result: true },
  })
  const all: Edge[] = []
  const goals: { id: string; goal: string }[] = []
  for (const t of page) {
    try {
      const { goal } = contractOf(t.basis, t.brief)
      all.push(...edgesOfTicket(t.id, t.basis, goal, { brief: t.brief, result: t.result }))
      if (goal) goals.push({ id: t.id, goal })
    } catch { /* the ticket stands without its edges */ }
  }
  await writeEdgesBatch(db, all, 'backfill')
  await retireStaleGoalEdges(db, goals)
  return { pass: 'tickets' as const, rows: 0, records: 0, edges: all.length, tickets: page.length, live: 0, next: page.length === take ? page[page.length - 1].id : null }
}

async function backfillLive(db: Db, opts: { after?: string; take?: number }) {
  const take = Math.max(1, Math.min(opts.take ?? 500, 2000))
  const m = await liveManifest(true).catch(() => null)
  const paths = Object.keys(m?.files ?? {}).sort().filter(p => !opts.after || p > opts.after)
  const page = paths.slice(0, take)
  const cand = new Map<string, Edge>(), worked = new Map<string, Edge>()
  for (const path of page) {
    const e = liveBuiltBy(path, m!.files[path].by)
    if (e) cand.set(`${e.from}|${e.to}`, e)
    const t = liveUnderTicket(path, m!.files[path].ticket)
    if (t) worked.set(`${t.from}|${t.to}`, t)
  }
  const recIds = [...new Set([...cand.values()].map(e => e.to.slice('record:'.length)))]
  const found = recIds.length
    ? await db.boardDocHead.findMany({ where: { board: BOARD, collection: 'records', docId: { in: recIds } }, select: { docId: true } })
    : []
  const exists = new Set(found.map(f => `record:${f.docId}`))
  const keep = [...[...cand.values()].filter(e => exists.has(e.to)), ...worked.values()]
  await writeEdgesBatch(db, keep, 'backfill')
  return { pass: 'live' as const, rows: 0, records: 0, edges: keep.length, tickets: 0, live: keep.length, next: paths.length > take ? page[page.length - 1] : null }
}
