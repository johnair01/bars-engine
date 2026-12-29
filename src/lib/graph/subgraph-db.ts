/**
 * The server reader for subgraph.ts: live edges from `board_edges` and node facts from the board store.
 */
import { db } from '@/lib/db'
import { latestDoc } from '@/lib/board/store'
import { bodySha, isPrivateDoc, MAX_NODES, type BoardEdge, type NodeDoc, type SubgraphReader } from './subgraph'

const BOARD = 'council'
const COLLECTION: Record<string, string> = { record: 'records', row: 'rows' }
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

export function serverSubgraphReader(database: typeof db = db): SubgraphReader {
  const pick = { fromNode: true, toNode: true, kind: true, source: true, createdAt: true } as const
  const asEdge = (e: { fromNode: string; toNode: string; kind: string; source: string; createdAt: Date }): BoardEdge =>
    ({ from: e.fromNode, to: e.toNode, kind: e.kind, source: e.source, createdAt: e.createdAt })
  return {
    async edgesTouching(nodes, kinds) {
      const kind = kinds?.length ? { in: kinds } : undefined
      const rows = await database.boardEdge.findMany({ where: { board: BOARD, retiredAt: null, kind,
        OR: [{ fromNode: { in: nodes } }, { toNode: { in: nodes } }] }, select: pick, take: MAX_NODES * 4 })
      return rows.map(asEdge)
    },
    async allEdges(limit) {
      const rows = await database.boardEdge.findMany({ where: { board: BOARD, retiredAt: null }, select: pick, take: limit, orderBy: { createdAt: 'asc' } })
      return rows.map(asEdge)
    },
    async edgePage(asOf, after, take) {
      const rows = await database.boardEdge.findMany({
        where: { board: BOARD, createdAt: { lte: asOf },
          AND: [
            { OR: [{ retiredAt: null }, { retiredAt: { gt: asOf } }] },
            ...(after ? [{ OR: [{ createdAt: { gt: after.createdAt } },
              { createdAt: after.createdAt, id: { gt: after.id } }] }] : []),
          ] },
        select: { ...pick, id: true }, take, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(e => ({ ...asEdge(e), id: e.id }))
    },
    async docs(nodes) {
      const out = new Map<string, NodeDoc>()
      await Promise.all(nodes.slice(0, MAX_NODES).map(async (n) => {
        const type = n.slice(0, n.indexOf(':')), id = n.slice(n.indexOf(':') + 1)
        const collection = COLLECTION[type]
        if (!collection) return
        const d = await latestDoc(BOARD, collection, id).catch(() => null) as Record<string, unknown> | null
        if (!d) return
        out.set(n, { title: str(d.title) ?? str(d.q) ?? str(d.name), kind: str(d.kind), status: str(d.status), path: str(d.path),
          private: isPrivateDoc(d), bodySha: bodySha(d.body ?? d), campaign: str(d.campaign) })
      }))
      return out
    },
  }
}
