import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { amendTicket } from '../amend'

interface EdgeRow { id: string; board: string; fromNode: string; toNode: string; kind: string; source: string; retiredAt: Date | null }
type Target = string | { startsWith: string; not: string }
type Where = { board: string; kind?: string | { in: string[] }; retiredAt?: null; fromNode?: string; source?: { in: string[] }; id?: { in: string[] }; OR?: { fromNode: string; toNode: Target }[] }

const OWNER = 'p1'
beforeAll(() => { vi.stubEnv('COUNCIL_MENU_PLAYER_ID', OWNER) })
afterAll(() => { vi.unstubAllEnvs() })

const goals = ['old', 'new'].map(id => ({ id, stableKey: id, playerId: OWNER, title: `Goal ${id}`, cadence: 'quarter', status: 'active', supersededById: null }))

function fakeDb(ticket: Record<string, unknown>, edges: EdgeRow[]) {
  return {
    lensGoal: { findMany: async ({ where }: { where: { OR: { id?: string; stableKey?: string }[] } }) =>
      goals.filter(g => where.OR.some(o => o.id === g.id || o.stableKey === g.stableKey)) },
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
      findMany: async ({ where }: { where: Where }) => edges.filter(e => e.board === where.board && e.retiredAt === null &&
        (where.fromNode === undefined || e.fromNode === where.fromNode) &&
        (where.kind === undefined || (typeof where.kind === 'string' ? e.kind === where.kind : where.kind.in.includes(e.kind))) &&
        (!where.source || where.source.in.includes(e.source))),
      updateMany: async ({ where, data }: { where: Where; data: { retiredAt: Date } }) => {
        const hits = edges.filter(e => e.retiredAt === null && (where.id
          ? where.id.in.includes(e.id)
          : e.board === where.board && (where.kind === undefined || e.kind === where.kind) && (where.OR ?? []).some(o =>
            o.fromNode === e.fromNode && typeof o.toNode !== 'string' && e.toNode.startsWith(o.toNode.startsWith) && e.toNode !== o.toNode.not)))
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
// The ticket writer retires every serves or parent edge the ticket no longer names, so the old record link goes too.
const kept = ['record:r-1 cites ticket:t1', 'ticket:t1 built_by pr:a/b#1', 'ticket:t1 cites record:campaign-001', 'ticket:t2 serves goal:old']
// Replacing a goal that still resolves needs the person's words; the resolver and the authority gate are the merge's.
const opts = { owners: [OWNER], authority: { ruling: 'Use the new goal.', source: 'thread test' } }

describe('amend_ticket and the goal edge', () => {
  it('retires the replaced goal edge, keeps the new one and leaves other links alone', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves'), ...unrelated()]
    await amendTicket(fakeDb(ticket('old'), edges), 't1', { goal: 'new' }, 'test', '', new Date(), opts)
    expect(live(edges)).toEqual([...kept, 'ticket:t1 serves goal:new'].sort())
  })
  it('brings the edge back when the goal is reverted', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves')]
    const db = fakeDb(ticket('old'), edges)
    await amendTicket(db, 't1', { goal: 'new' }, 'test', '', new Date(), opts)
    await amendTicket(db, 't1', { goal: 'old' }, 'test', '', new Date(), opts)
    expect(live(edges)).toEqual(['ticket:t1 serves goal:old'])
  })
  it('repairs a ticket already serving two goals when its current goal is sent again', async () => {
    const edges = [edge('ticket:t1', 'goal:old', 'serves'), edge('ticket:t1', 'goal:new', 'serves'), ...unrelated()]
    const r = await amendTicket(fakeDb(ticket('new'), edges), 't1', { goal: 'new' }, 'test', '', new Date(), opts)
    expect(r.ok && r.changed).toBe(false)
    expect(live(edges)).toEqual([...kept, 'ticket:t1 serves goal:new'].sort())
  })
})
