import { describe, expect, it } from 'vitest'
import { backfillDepends, syncDependsEdges } from '../edges-depends'
import { writeRecordEdges } from '../edges-write'

interface EdgeRow { id: string; board: string; fromNode: string; toNode: string; kind: string; source: string; retiredAt: Date | null }
type Cond = unknown
const match = (value: unknown, c: Cond): boolean => {
  if (c === null || typeof c !== 'object') return value === c
  const o = c as { in?: unknown[]; startsWith?: string }
  return (!o.in || o.in.includes(value)) && (o.startsWith === undefined || String(value).startsWith(o.startsWith))
}
const where = (e: EdgeRow, w: Record<string, unknown>): boolean => Object.entries(w).every(([k, c]) =>
  k === 'OR' ? (c as Record<string, unknown>[]).some(o => where(e, o)) : c === undefined || match(e[k as keyof EdgeRow], c))

/** The five living-binding milestones as the store holds them: the bodies, and `depends` links that run the other way. */
const CAMPAIGN = 'living-binding-capacity-campaign-001'
const M = (n: number) => `living-binding-capacity-m${n}-001`
const milestone = (n: number, depends: number[], linksTo?: number) => ({
  body: JSON.stringify({ number: n, depends }),
  links: [{ to: `record:${CAMPAIGN}`, kind: 'serves' }, ...(linksTo ? [{ to: `record:${M(linksTo)}`, kind: 'depends' }] : [])],
})
const chain = () => new Map<string, Record<string, unknown>>([
  [M(1), milestone(1, [], 3)], [M(2), milestone(2, [], 3)], [M(3), milestone(3, [1, 2], 4)], [M(4), milestone(4, [3], 5)], [M(5), milestone(5, [4])],
])
const serves = (docs: Map<string, unknown>): EdgeRow[] => [...docs.keys()].map(id =>
  ({ id: `s-${id}`, board: 'council', fromNode: `record:${id}`, toNode: `record:${CAMPAIGN}`, kind: 'serves', source: 'backfill', retiredAt: null }))

function fakeDb(docs: Map<string, Record<string, unknown>>, edges: EdgeRow[]) {
  return {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      if (sql.join('').includes('FROM board_edges')) {
        const [, , , after, take] = values as [string, string, unknown, string, number]
        const nodes = [...new Set(edges.filter(e => !e.retiredAt && e.kind === 'serves').map(e => e.fromNode))]
        return nodes.filter(n => n > after).sort().slice(0, take).map(node => ({ node }))
      }
      const ids = (values[1] as { values: string[] }).values
      return ids.filter(id => docs.has(id)).map(id => ({ doc_id: id, data: docs.get(id) }))
    },
    boardDocHead: { findMany: async () => [] },
    boardEdge: {
      findMany: async ({ where: w }: { where: Record<string, unknown> }) => edges.filter(e => where(e, w)),
      findFirst: async ({ where: w }: { where: Record<string, unknown> }) => edges.find(e => where(e, w)) ?? null,
      upsert: async ({ create }: { create: Omit<EdgeRow, 'id' | 'retiredAt'> }) => {
        const hit = edges.find(e => e.fromNode === create.fromNode && e.toNode === create.toNode && e.kind === create.kind)
        if (hit) hit.retiredAt = null
        else edges.push({ ...create, id: `e${edges.length}`, retiredAt: null })
      },
      updateMany: async ({ where: w, data }: { where: Record<string, unknown>; data: { retiredAt: Date } }) => {
        const hits = edges.filter(e => where(e, w))
        for (const e of hits) e.retiredAt = data.retiredAt
        return { count: hits.length }
      },
    },
  } as never
}
const blocks = (edges: EdgeRow[]) => edges.filter(e => e.kind === 'blocks' && !e.retiredAt)
  .map(e => `${e.fromNode.replace(/.*-(m\d)-001/, '$1')}>${e.toNode.replace(/.*-(m\d)-001/, '$1')}`).sort()
const all = [1, 2, 3, 4, 5].map(n => `record:${M(n)}`)
const CHAIN = ['m1>m3', 'm2>m3', 'm3>m4', 'm4>m5']

describe('declared dependencies as blocks edges', () => {
  it('writes the m1 to m5 chain from the bodies, not from the reversed `depends` links', async () => {
    const docs = chain(); const edges = serves(docs)
    await syncDependsEdges(fakeDb(docs, edges), all)
    expect(blocks(edges)).toEqual(CHAIN)
  })
  it('adds nothing on a second backfill', async () => {
    const docs = chain(); const edges = serves(docs); const db = fakeDb(docs, edges)
    const first = await backfillDepends(db, {})
    const count = edges.length
    const second = await backfillDepends(db, {})
    expect([first.edges, second.edges, first.next]).toEqual([4, 4, null])
    expect(edges).toHaveLength(count)
    expect(blocks(edges)).toEqual(CHAIN)
  })
  it('gives the same chain page by page', async () => {
    const docs = chain(); const edges = serves(docs); const db = fakeDb(docs, edges)
    let after: string | undefined
    do { after = (await backfillDepends(db, { after, take: 2 })).next ?? undefined } while (after)
    expect(blocks(edges)).toEqual(CHAIN)
  })
  it('retires a dependency the body drops, and leaves a hand-written blocks link', async () => {
    const docs = chain()
    const edges = [...serves(docs), { id: 'hand', board: 'council', fromNode: 'ticket:t1', toNode: `record:${M(3)}`, kind: 'blocks', source: 'session', retiredAt: null }]
    const db = fakeDb(docs, edges)
    await syncDependsEdges(db, all)
    docs.set(M(3), milestone(3, [2]))
    await syncDependsEdges(db, all)
    expect(blocks(edges)).toEqual(['m2>m3', 'm3>m4', 'm4>m5', 'ticket:t1>m3'])
  })
  it('keeps the graph current when a milestone is saved', async () => {
    const docs = chain(); const edges = serves(docs)
    expect(await writeRecordEdges(fakeDb(docs, edges), M(2), docs.get(M(2))!, 'test')).toBeNull()
    expect(blocks(edges)).toEqual(CHAIN)
  })
})
