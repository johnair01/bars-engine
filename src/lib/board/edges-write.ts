/**
 * @file Write the edges a row or ticket implies to `board_edges`. Kept apart from edges-db.ts, which reads, so the work
 * queue can write a ticket's edges without loading the board's server-only reads.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { edgesOfRecord, edgesOfRow, edgesOfTicket, nodeId, type Edge, type EdgeKind } from './edges'
import { contractOf } from '@/lib/work/contract'
import { DERIVED_SOURCES, syncDependsAfterWrite } from './edges-depends'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
/** The source on a `blocks` link a hold stored (waits-on.ts): the ticket's to drop, never a record save's. */
export const WAITS_SOURCE = 'hold:waitsOn'
export const ROW_KINDS: EdgeKind[] = ['parent', 'blocks', 'supersedes', 'serves', 'built_by', 'posted_in', 'cites']
export const RECORD_KINDS: EdgeKind[] = ['parent', 'cites', 'serves', 'built_by', 'shown_in', 'inherits', 'advises']

/**
 * Write a node's edges. With `replace`, the node's live edges of those kinds that it no longer names are retired (never
 * deleted), so a row that stops blocking something stops showing as a blocker; a retired edge named again comes back.
 * `replace.sources` keeps the retirement to edges those writers made.
 */
export async function writeEdges(db: Db, edges: Edge[], source: string, replace?: { from: string; kinds: EdgeKind[]; sources?: string[] }) {
  for (const e of edges) {
    await db.boardEdge.upsert({
      where: { board_fromNode_toNode_kind: { board: BOARD, fromNode: e.from, toNode: e.to, kind: e.kind } },
      create: { board: BOARD, fromNode: e.from, toNode: e.to, kind: e.kind, source },
      update: { retiredAt: null },
    })
  }
  if (replace) {
    const keep = new Set(edges.map(e => `${e.to}|${e.kind}`))
    const live = await db.boardEdge.findMany({ where: { board: BOARD, fromNode: replace.from, kind: { in: replace.kinds }, retiredAt: null, ...(replace.sources ? { source: { in: replace.sources } } : {}) } })
    const unnamed = live.filter(e => !keep.has(`${e.toNode}|${e.kind}`))
    // A hold's link is the ticket's to drop: a card says nothing about who was held on it.
    const stale = (await notHeld(db, unnamed)).map(e => e.id)
    if (stale.length) await db.boardEdge.updateMany({ where: { id: { in: stale } }, data: { retiredAt: new Date() } })
  }
}

/**
 * Of these links, the ones no hold keeps. A `blocks` link into a ticket is kept when a hold stored it (waits-on.ts), or
 * when the ticket still says it waits on that node (a link first written by someone else keeps its old source).
 */
async function notHeld<E extends { fromNode: string; toNode: string; kind?: string; source?: string | null }>(db: Db, edges: E[]) {
  const blocksTicket = (e: E) => (e.kind ?? 'blocks') === 'blocks' && e.toNode.startsWith('ticket:')
  const rest = edges.filter(e => !(blocksTicket(e) && e.source === WAITS_SOURCE))
  const ids = rest.filter(blocksTicket).map(e => e.toNode.slice('ticket:'.length))
  const tickets = new Map((ids.length
    ? await db.workTicket.findMany({ where: { id: { in: ids } }, select: { id: true, basis: true } }) : []).map(t => [`ticket:${t.id}`, t.basis]))
  return rest.filter(e => !blocksTicket(e)
    || !((tickets.get(e.toNode) as { waits?: { on?: string[] } } | null | undefined)?.waits?.on ?? []).includes(e.fromNode))
}

/**
 * Write many edges in a few statements: one createMany (skipDuplicates) and one updateMany that revives any that were
 * retired. Same result as `writeEdges` without `replace`, without one round trip per edge.
 */
export async function writeEdgesBatch(db: Db, edges: Edge[], source: string): Promise<number> {
  const seen = new Set<string>()
  const uniq = edges.filter(e => { const k = `${e.from}|${e.to}|${e.kind}`; if (seen.has(k)) return false; seen.add(k); return true })
  for (let i = 0; i < uniq.length; i += 500) {
    const chunk = uniq.slice(i, i + 500)
    await db.boardEdge.createMany({ data: chunk.map(e => ({ board: BOARD, fromNode: e.from, toNode: e.to, kind: e.kind, source })), skipDuplicates: true })
    await db.boardEdge.updateMany({
      where: { board: BOARD, retiredAt: { not: null }, OR: chunk.map(e => ({ fromNode: e.from, toNode: e.to, kind: e.kind })) },
      data: { retiredAt: null },
    })
  }
  return uniq.length
}

/** A row's edges, written after the row is saved. A failure is reported, never thrown: the row has already landed. */
export async function writeRowEdges(db: Db, docId: string, data: Record<string, unknown>, source: string): Promise<string | null> {
  try {
    await writeEdges(db, await keepExistingRecords(db, edgesOfRow(docId, data)), source, { from: nodeId(docId), kinds: ROW_KINDS })
    return null
  } catch (e) { return `${docId}: edges not written (${e instanceof Error ? e.message : String(e)})` }
}

/** The edge kinds whose target must already exist as a record: what a record inherits, and the pass a row names. */
const MUST_EXIST: EdgeKind[] = ['inherits', 'posted_in']

/**
 * Keep an `inherits` or `posted_in` edge only when its target exists as a record, so an id written in prose, a
 * hyphenated word or a pass that was never posted never becomes a made-up node. Other edges pass through unchanged.
 */
export async function keepExistingRecords(db: Db, edges: Edge[]): Promise<Edge[]> {
  const check = (e: Edge) => MUST_EXIST.includes(e.kind) && e.to.startsWith('record:')
  const ids = [...new Set(edges.filter(check).map(e => e.to.slice('record:'.length)))]
  if (!ids.length) return edges
  const found = await db.boardDocHead.findMany({ where: { board: BOARD, collection: 'records', docId: { in: ids } }, select: { docId: true } })
  const exists = new Set(found.map(f => `record:${f.docId}`))
  return edges.filter(e => !check(e) || exists.has(e.to))
}

/**
 * The live `blocks` links out of these records that the record itself no longer names. A link a hold stored, a derived
 * depends link, and a link whose ticket says it waits on the record are not the record's to drop. A record with no
 * `links` list says nothing about its blockers, so nothing of its is dropped.
 */
export async function droppedBlocks(db: Db, records: Map<string, Record<string, unknown>>) {
  const froms = [...records].filter(([, d]) => Array.isArray(d.links)).map(([node]) => node)
  if (!froms.length) return []
  const live = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null, fromNode: { in: froms } },
    select: { id: true, fromNode: true, toNode: true, source: true } })
  const named = new Map(froms.map(f => [f, new Set(edgesOfRecord(f.slice('record:'.length), records.get(f)!)
    .filter(e => e.kind === 'blocks').map(e => e.to))]))
  const gone = live.filter(e => !DERIVED_SOURCES.includes(e.source ?? '') && !named.get(e.fromNode)!.has(e.toNode))
  return notHeld(db, gone)
}

export async function retireBlocks(db: Db, edges: { id: string }[]) {
  if (edges.length) await db.boardEdge.updateMany({ where: { id: { in: edges.map(e => e.id) } }, data: { retiredAt: new Date() } })
}

/** A record's edges (its parent quest, what it inherits, its vibeulons), written after the record is saved. */
export async function writeRecordEdges(db: Db, docId: string, data: Record<string, unknown>, source: string): Promise<string | null> {
  try {
    await writeEdges(db, await keepExistingRecords(db, edgesOfRecord(docId, data)), source, { from: nodeId(docId, 'record'), kinds: RECORD_KINDS })
    await retireBlocks(db, await droppedBlocks(db, new Map([[nodeId(docId, 'record'), data]])))
    await syncDependsAfterWrite(db, docId, data)
    return null
  } catch (e) { return `${docId}: edges not written (${e instanceof Error ? e.message : String(e)})` }
}

/**
 * A ticket serves one goal: its contract's. Retire the `serves` edges to any other goal, so an amended goal does not
 * leave the old link live beside the new one. Only ticket-to-goal `serves` edges are touched.
 */
export async function retireStaleGoalEdges(db: Db, tickets: { id: string; goal: string }[]) {
  for (let i = 0; i < tickets.length; i += 500) {
    await db.boardEdge.updateMany({
      where: {
        board: BOARD, kind: 'serves', retiredAt: null,
        OR: tickets.slice(i, i + 500).map(t => ({ fromNode: `ticket:${t.id}`, toNode: { startsWith: 'goal:', not: nodeId(t.goal, 'goal') } })),
      },
      data: { retiredAt: new Date() },
    })
  }
}

/**
 * A ticket's edges: the rows it answers, its contract's goal, its parent and campaign, its pull request, its look, the
 * live games it built. A goal, parent or campaign the ticket no longer names is retired, so a replaced goal stops
 * counting the ticket in its frontier; a link some other writer made is left alone.
 */
export async function writeTicketEdges(db: Db, t: { id: string; brief: string; basis: unknown; result?: string | null }, source = 'ticket') {
  try {
    await writeEdges(db, edgesOfTicket(t.id, t.basis, contractOf(t.basis, t.brief).goal, { brief: t.brief, result: t.result }), source,
      { from: `ticket:${t.id}`, kinds: ['serves', 'parent'], sources: ['ticket', 'backfill'] })
  } catch { /* the ticket stands without its edges */ }
}

/** After a session write: the edges of every row and record that landed, with any failure as a line, never a throw. */
export async function edgesAfterWrite(db: Db, docs: { collection: string; docId: string; data: unknown }[], written: string[], source: string) {
  const landed = new Set(written)
  const errors: string[] = []
  // Records first, so a row naming a pass posted in the same write finds the pass record already there.
  const ordered = [...docs.filter(d => d.collection === 'records'), ...docs.filter(d => d.collection !== 'records')]
  for (const d of ordered) {
    if (!['rows', 'records'].includes(d.collection) || !landed.has(`${d.collection}/${d.docId}`) || !d.data || typeof d.data !== 'object') continue
    const data = d.data as Record<string, unknown>
    const err = d.collection === 'rows' ? await writeRowEdges(db, d.docId, data, source) : await writeRecordEdges(db, d.docId, data, source)
    if (err) errors.push(err)
  }
  return errors
}
