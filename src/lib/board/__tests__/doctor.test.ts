import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const links: string[][] = []
const filed: { sourceKey: string; title: string; lane?: string }[] = []
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/work/waits-on', () => ({ linkBlockers: async (_: unknown, id: string, nodes: string[]) => { links.push([id, ...nodes]) } }))
vi.mock('@/lib/work/queue', () => ({ pushTicket: async (_: unknown, d: { sourceKey: string; title: string }) => { filed.push(d); return { created: true, ticket: { id: 'new1' } } } }))
const retired: string[] = []
vi.mock('../edges-write', () => ({
  droppedBlocks: async () => [{ id: 'e9', fromNode: 'record:r1', toNode: 'ticket:gone' }],
  retireBlocks: async (_: unknown, es: { id: string }[]) => { retired.push(...es.map(e => e.id)) },
}))
vi.mock('../bottlenecks-db', () => ({ recordDocs: async () => new Map([
  // No status at all, as most receipts have none: it still blocks.
  ['record:r1', { links: [{ to: 'ticket:h1', kind: 'blocks', closes: 'the probe passes', closedBy: 'none-yet' }] }],
  ['record:receipt', { links: [{ to: 'ticket:h1', kind: 'blocks' }] }],
  ['record:moot', { links: [{ to: 'ticket:d1', kind: 'blocks' }, { to: 'record:other', kind: 'blocks' }] }],
]) }))
import { diagnose } from '../doctor'

const goal = { contract: { goal: 'g1' } }
const t = (id: string, state: string, basis: object = goal, result = '') => ({ id, title: id, state, lane: 'claude', basis, result, sourceKey: id })
const rows = [t('h1', 'held'), t('h2', 'held', { ...goal, blockedOn: ['d1'] }), t('d1', 'done'), t('ok', 'done', goal, 'x\nLeft over: none (all live)')]
const db = {
  boardEdge: { findMany: async () => [{ fromNode: 'record:r1', toNode: 'ticket:h1' }, { fromNode: 'record:receipt', toNode: 'ticket:h1' },
    { fromNode: 'record:moot', toNode: 'ticket:d1' }, { fromNode: 'record:moot', toNode: 'record:other' }] },
  workTicket: { findMany: async ({ where }: { where: { state?: unknown; id?: { in: string[] }; sourceKey?: unknown } }) =>
    where.sourceKey ? [] : where.id ? rows.filter(r => where.id!.in.includes(r.id))
      : rows.filter(r => (where.state === 'done' ? r.state === 'done' : r.state !== 'done')) },
} as never

describe('graph_doctor', () => {
  it('names each fault and writes nothing without fix', async () => {
    const r = await diagnose(db)
    expect(r.counts).toEqual({ 'blocks-link-dropped': 1, 'closed-without-leftovers': 1, 'hold-link-missing': 1, 'blocker-without-ticket': 2 })
    expect([links.length, filed.length, retired.length, r.repaired]).toEqual([0, 0, 0, 0])
  })

  it('with fix, repairs only what has one answer', async () => {
    const r = await diagnose(db, { fix: true })
    expect(links).toEqual([['h2', 'ticket:d1']])
    expect(filed.map(f => f.title)).toEqual(['Close the blocker r1'])
    expect(retired).toEqual(['e9'])
    expect(r.repaired).toBe(3)
  })
})
