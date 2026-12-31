import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { neighbourPage } from '../edges-db'

type E = { id: string; fromNode: string; toNode: string; kind: string; source: string; createdAt: Date; retiredAt: null; board: string }
type W = { fromNode?: string; toNode?: string; kind?: string; createdAt?: { lt: Date } }

/** 120 blocks links and 5 serves links out of one ticket, one a minute. */
const edges: E[] = Array.from({ length: 125 }, (_, i) => ({ id: `e${i}`, fromNode: 'ticket:hub', toNode: `ticket:t${i}`, kind: i < 120 ? 'blocks' : 'serves',
  source: 'ticket', createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)), retiredAt: null, board: 'council' }))
const match = (w: W) => (e: E) => (!w.fromNode || e.fromNode === w.fromNode) && (!w.toNode || e.toNode === w.toNode)
  && (!w.kind || e.kind === w.kind) && (!w.createdAt || e.createdAt < w.createdAt.lt)
const db = { boardEdge: {
  findMany: async ({ where, take }: { where: W; take: number }) => edges.filter(match(where)).sort((a, b) => +b.createdAt - +a.createdAt).slice(0, take),
  groupBy: async ({ where }: { where: W }) => Object.entries(edges.filter(match(where)).reduce<Record<string, number>>((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {}))
    .map(([kind, n]) => ({ kind, _count: { _all: n } })),
} } as never

describe('neighbourPage', () => {
  it('2026-12-30: a capped page says how many links there are and how to read the rest', async () => {
    const first = await neighbourPage('ticket:hub', { direction: 'out', limit: 40 }, db)
    expect(first.links).toHaveLength(40)
    expect(first.counts.out).toEqual({ blocks: 120, serves: 5 })
    expect(first.more).toBe(true)
    const seen = new Set(first.links.map(l => l.node))
    let next = first.next
    while (next) {
      const page = await neighbourPage('ticket:hub', { direction: 'out', limit: 40, before: next }, db)
      page.links.forEach(l => seen.add(l.node))
      next = page.next
    }
    expect(seen.size).toBe(125)
  })

  it('a page that holds everything says there is no more', async () => {
    const all = await neighbourPage('ticket:hub', { direction: 'out', kind: 'serves', limit: 40 }, db)
    expect([all.links.length, all.more, all.next]).toEqual([5, false, null])
  })
})
