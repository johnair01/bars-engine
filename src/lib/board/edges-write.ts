/**
 * @file Write the edges a row or ticket implies to `board_edges`. Kept apart from edges-db.ts, which reads, so the work
 * queue can write a ticket's edges without loading the board's server-only reads.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { edgesOfRecord, edgesOfRow, edgesOfTicket, nodeId, type Edge, type EdgeKind } from './edges'
import { contractOf } from '@/lib/work/contract'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
const ROW_KINDS: EdgeKind[] = ['parent', 'blocks', 'supersedes', 'serves', 'built_by', 'posted_in', 'cites']
const RECORD_KINDS: EdgeKind[] = ['parent', 'cites', 'serves', 'built_by', 'shown_in']

/**
 * Write a node's edges. With `replace`, the node's live edges of those kinds that it no longer names are retired (never
 * deleted), so a row that stops blocking something stops showing as a blocker; a retired edge named again comes back.
 */
export async function writeEdges(db: Db, edges: Edge[], source: string, replace?: { from: string; kinds: EdgeKind[] }) {
  for (const e of edges) {
    await db.boardEdge.upsert({
      where: { board_fromNode_toNode_kind: { board: BOARD, fromNode: e.from, toNode: e.to, kind: e.kind } },
      create: { board: BOARD, fromNode: e.from, toNode: e.to, kind: e.kind, source },
      update: { retiredAt: null },
    })
  }
  if (replace) {
    const keep = new Set(edges.map(e => `${e.to}|${e.kind}`))
    const live = await db.boardEdge.findMany({ where: { board: BOARD, fromNode: replace.from, kind: { in: replace.kinds }, retiredAt: null } })
    const stale = live.filter(e => !keep.has(`${e.toNode}|${e.kind}`)).map(e => e.id)
    if (stale.length) await db.boardEdge.updateMany({ where: { id: { in: stale } }, data: { retiredAt: new Date() } })
  }
}

/** A row's edges, written after the row is saved. A failure is reported, never thrown: the row has already landed. */
export async function writeRowEdges(db: Db, docId: string, data: Record<string, unknown>, source: string): Promise<string | null> {
  try {
    await writeEdges(db, edgesOfRow(docId, data), source, { from: nodeId(docId), kinds: ROW_KINDS })
    return null
  } catch (e) { return `${docId}: edges not written (${e instanceof Error ? e.message : String(e)})` }
}

/** A record's edges (a BAR's parent quest, the records its provenance names), written after the record is saved. */
export async function writeRecordEdges(db: Db, docId: string, data: Record<string, unknown>, source: string): Promise<string | null> {
  try {
    await writeEdges(db, edgesOfRecord(docId, data), source, { from: nodeId(docId, 'record'), kinds: RECORD_KINDS })
    return null
  } catch (e) { return `${docId}: edges not written (${e instanceof Error ? e.message : String(e)})` }
}

/** A ticket's edges: the rows it answers, its contract's goal, its pull request, its look, the live games it built. */
export async function writeTicketEdges(db: Db, t: { id: string; brief: string; basis: unknown; result?: string | null }, source = 'ticket') {
  try {
    await writeEdges(db, edgesOfTicket(t.id, t.basis, contractOf(t.basis, t.brief).goal, { brief: t.brief, result: t.result }), source)
  } catch { /* the ticket stands without its edges */ }
}

/** After a session write: the edges of every row and record that landed, with any failure as a line, never a throw. */
export async function edgesAfterWrite(db: Db, docs: { collection: string; docId: string; data: unknown }[], written: string[], source: string) {
  const landed = new Set(written)
  const errors: string[] = []
  for (const d of docs) {
    if (!['rows', 'records'].includes(d.collection) || !landed.has(`${d.collection}/${d.docId}`) || !d.data || typeof d.data !== 'object') continue
    const data = d.data as Record<string, unknown>
    const err = d.collection === 'rows' ? await writeRowEdges(db, d.docId, data, source) : await writeRecordEdges(db, d.docId, data, source)
    if (err) errors.push(err)
  }
  return errors
}
