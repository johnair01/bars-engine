import { describe, expect, it } from 'vitest'
import { amendTicket } from '../amend'

interface EdgeRow { id: string; board: string; fromNode: string; toNode: string; kind: string; source: string; retiredAt: Date | null }
type Target = string | { startsWith: string; not: string }
type Where = { board: string; kind?: string; retiredAt?: null; OR: { fromNode: string; toNode: Target }[] }

function fakeDb(ticket: Record<string, unknown>, edges: EdgeRow[]) {
  return {
    workTicket: {
      findUnique: async () => ticket,
      updateMany: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(ticket, data); return { count: 1 } },
    },
    boardEdge: {
      upsert: async ({ create }: { create: Omit<EdgeRow, 'id' | 'retiredAt'> }) => {
        const hit = edges.find(e => e.fromNode === create.fromNode && e.toNode === create.toNode && e.kind === create.kind)
        if (hit) hit.retiredAt = null
        else edges.push({ ...create, id: `e${edges.length}`, retiredAt: null })
      },
      updateMany: async ({ where, data }: { where: Where; data: { retiredAt: Date } }) => {
        const hits = edges.filter(e => e.board === where.board && e.kind === where.kind && e.retiredAt === null && where.OR.some(o =>
          o.fromNode === e.fromNode && typeof o.toNode !== 'string' && e.toNode.startsWith(o.toNode.startsWith) && e.toNode !== o.toNode.not))
        for (const e of hits) e.retiredAt = data.retiredAt
        return { count: hits.length }
      },
    },
  } as never
}

const edge = (fromNode: string, toNode: string, kind: string): EdgeRow =>
  ({ id: `${fromNode}|${toNode}|${kind}`, board: 'council', fromNode, toNode, kind, source: 'ticket', retiredAt: null })
const ticket = (goal: string) => ({ id: 't1', brief: 'Do it.', lane: 'claude', state: 'ready', result: null,
  basis: { rows: [], contract: { repo: 'a/b', files: ['x.ts'], done: 'd', goal } } })
const live = (edges: EdgeRow[]) => edges.filter(e => !e.retiredAt).map(e => `${e.fromNode} ${e.kind} ${e.toNode}`).sort()
const unrelated = () => [
  edge('ticket:t1', 'record:campaign-001', 'cites'), edge('ticket:t1', 'pr:a/b#1', 'built_by'),
  edge('ticket:t1', 'record:campaign-001', 'serves'), edge('ticket:t2', 'goal:old', 'serves'), edge('record:r-1', 'ticket:t1', 'cites'),
]
const kept = ['record:r-1 cites ticket:t1', 'ticket:t1 built_by pr:a/b#1', 'ticket:t1 cites record:campaign-001',
  'ticket:t1 serves record:campaign-001', 'ticket:t2 serves goal:old']

describe('amend_ticket and the goal edge', () => {
  it('retires the replaced goal edge, keeps the new one and leaves other links alone', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves'), ...unrelated()]
    await amendTicket(fakeDb(ticket('old'), edges), 't1', { goal: 'new' }, 'test')
    expect(live(edges)).toEqual([...kept, 'ticket:t1 serves goal:new'].sort())
  })
  it('brings the edge back when the goal is reverted', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves')]
    const db = fakeDb(ticket('old'), edges)
    await amendTicket(db, 't1', { goal: 'new' }, 'test')
    await amendTicket(db, 't1', { goal: 'old' }, 'test')
    expect(live(edges)).toEqual(['ticket:t1 serves goal:old'])
  })
  it('repairs a ticket already serving two goals when its current goal is sent again', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves'), edge('ticket:t1', 'goal:new', 'serves'), ...unrelated()]
    const r = await amendTicket(fakeDb(ticket('new'), edges), 't1', { goal: 'new' }, 'test')
    expect(r.ok && r.changed).toBe(false)
    expect(live(edges)).toEqual([...kept, 'ticket:t1 serves goal:new'].sort())
  })
})
