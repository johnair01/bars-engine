/**
 * @file Materialize the dependencies record bodies declare (`depends: [n]`, `dependsOn: [id]`) as stored `blocks` edges,
 * so graph_neighbors can walk them (record `graph-maturity-campaign-001`, M5).
 * @description The reading of a body is `projectDepends` (bottlenecks.ts), the same one `frontier` uses. A `links` entry
 * of kind `depends` is still not turned into an edge: the stored ones run from the prerequisite to the waiting record,
 * the reverse of the word, and the bodies are used.
 *
 * A derived edge is owned by the record that waits (`to`), and carries `source: body.depends | body.dependsOn`. Only
 * edges with those sources are retired here, so a `blocks` link someone wrote by hand is never touched.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { isPrivateDoc } from '@/lib/graph/subgraph'
import { projectDepends, type BlockEdge } from './bottlenecks'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
export const DERIVED_SOURCES = ['body.depends', 'body.dependsOn']

const local = (n: string) => n.slice(n.indexOf(':') + 1)
const isRecord = { startsWith: 'record:' }

async function latestRecords(db: Db, ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  if (!ids.length) return new Map()
  const saves = await db.$queryRaw<{ doc_id: string; data: Record<string, unknown> | null }[]>`
    SELECT DISTINCT ON (doc_id) doc_id, data FROM board_saves
    WHERE board = ${BOARD} AND collection = 'records' AND doc_id IN (${Prisma.join(ids)})
    ORDER BY doc_id, received_at DESC, id DESC`
  return new Map(saves.map(s => [`record:${s.doc_id}`, s.data ?? {}]))
}

/** The records that serve the same campaigns as these, with each one's campaigns. The given records are included. */
async function siblings(db: Db, targets: string[]): Promise<Map<string, string[]>> {
  const serves = (where: Prisma.BoardEdgeWhereInput) => db.boardEdge.findMany({
    where: { board: BOARD, kind: 'serves', retiredAt: null, ...where }, select: { fromNode: true, toNode: true } })
  const own = await serves({ fromNode: { in: targets }, toNode: isRecord })
  const campaigns = [...new Set(own.map(s => s.toNode))]
  const members = campaigns.length ? await serves({ fromNode: isRecord, toNode: { in: campaigns } }) : []
  const of = new Map<string, string[]>(targets.map(t => [t, []]))
  for (const m of members) (of.get(m.fromNode) ?? of.set(m.fromNode, []).get(m.fromNode)!).push(m.toNode)
  return of
}

/**
 * Make the stored derived `blocks` edges into `targets` match what the bodies declare now. A second run changes nothing.
 * Private records declare nothing here, as in `frontier`; a `dependsOn` id with no record makes no edge.
 */
export async function syncDependsEdges(db: Db, targets: string[]): Promise<number> {
  if (!targets.length) return 0
  const campaignsOf = await siblings(db, targets)
  const docs = await latestRecords(db, [...campaignsOf.keys()].map(local))
  const sources = [...campaignsOf].flatMap(([node, campaigns]) => {
    const doc = docs.get(node)
    return doc && !isPrivateDoc(doc) ? [{ node, campaigns, doc }] : []
  })
  const wanted = new Set(targets)
  let edges: BlockEdge[] = projectDepends(sources).edges.filter(e => wanted.has(e.to) && e.from !== e.to)
  const unknown = [...new Set(edges.map(e => e.from).filter(n => n.startsWith('record:') && !docs.has(n)))]
  if (unknown.length) {
    const found = await latestRecords(db, unknown.map(local))
    edges = edges.filter(e => !unknown.includes(e.from) || found.has(e.from))
  }
  for (const e of edges) {
    await db.boardEdge.upsert({
      where: { board_fromNode_toNode_kind: { board: BOARD, fromNode: e.from, toNode: e.to, kind: 'blocks' } },
      create: { board: BOARD, fromNode: e.from, toNode: e.to, kind: 'blocks', source: e.source },
      update: { retiredAt: null },
    })
  }
  const keep = new Set(edges.map(e => `${e.from}|${e.to}`))
  const live = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null, toNode: { in: targets }, source: { in: DERIVED_SOURCES } } })
  const stale = live.filter(e => !keep.has(`${e.fromNode}|${e.toNode}`)).map(e => e.id)
  if (stale.length) await db.boardEdge.updateMany({ where: { id: { in: stale } }, data: { retiredAt: new Date() } })
  return edges.length
}

const declares = (doc: Record<string, unknown>) => {
  let body: unknown = doc.body
  if (typeof body === 'string' && body.trimStart().startsWith('{')) { try { body = JSON.parse(body) } catch { return false } }
  return !!body && typeof body === 'object' && ['number', 'depends', 'dependsOn'].some(k => k in (body as object))
}

/**
 * After a record is saved: resync it and its campaign siblings, since a sibling may wait on its number. Skipped for a
 * record that declares nothing and has no derived edge to or from it.
 */
export async function syncDependsAfterWrite(db: Db, docId: string, data: Record<string, unknown>) {
  const node = `record:${docId}`
  if (!declares(data)) {
    const derived = await db.boardEdge.findFirst({ where: { board: BOARD, kind: 'blocks', retiredAt: null, source: { in: DERIVED_SOURCES }, OR: [{ fromNode: node }, { toNode: node }] } })
    if (!derived) return
  }
  await syncDependsEdges(db, [...(await siblings(db, [node])).keys()])
}

/** One page of the `depends` backfill pass: records that serve a record, or already hold a derived edge, by node id. */
export async function backfillDepends(db: Db, opts: { after?: string; take?: number }) {
  const take = Math.max(1, Math.min(opts.take ?? 300, 1000))
  const page = await db.$queryRaw<{ node: string }[]>`
    SELECT node FROM (
      SELECT from_node AS node FROM board_edges
      WHERE board = ${BOARD} AND kind = 'serves' AND retired_at IS NULL AND from_node LIKE 'record:%' AND to_node LIKE 'record:%'
      UNION
      SELECT to_node FROM board_edges
      WHERE board = ${BOARD} AND kind = 'blocks' AND retired_at IS NULL AND source IN (${Prisma.join(DERIVED_SOURCES)})
    ) t WHERE node > ${opts.after ?? ''} ORDER BY node ASC LIMIT ${take}`
  const edges = await syncDependsEdges(db, page.map(p => p.node))
  return { records: page.length, edges, next: page.length === take ? page[page.length - 1].node : null }
}
