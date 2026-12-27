/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from 'vitest'
import { claudeContext, contextFinding, contextRequired, receiptsOf, type ContextDeps } from '../claude-context'
import { recordDoneShadow, tallyShadow } from '../shadow'

function fakeDb(tickets: Record<string, any>[]) {
  return { workTicket: {
    findUnique: vi.fn(async ({ where }: any) => tickets.find(t => t.id === where.id) ?? null),
    update: vi.fn(async ({ where, data }: any) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t }),
  } } as never
}
const deps: ContextDeps = {
  answers: async ids => ids.map(id => ({ id, answer: 'A' })),
  neighbours: async () => [{ node: 'ticket:parent', kind: 'parent' }],
  frontier: async () => ({ nodes: [] }),
  records: async (_q, kind) => (kind === 'look' ? [{ doc_id: 'look-1' }] : [{ doc_id: 'rec-1' }, { doc_id: 'rec-2' }]),
  canon: async name => (name === 'nope' ? { block: null, error: 'no canon' } : { block: { name }, error: null }),
}
const ticket = (): any => ({ id: 't1', lane: 'claude', title: 'Robe shapes', brief: 'b', state: 'claimed', lanes: ['claude'], attempts: 2,
  basis: { rows: ['r1'], quest: 'Dress the village', move: 'clean up', releases: [{ kind: 'split' }], contract: { goal: 'g1' } } })

describe('claudeContext', () => {
  it('returns the ticket, rulings, graph, records and looks, and writes a receipt the done move can cite', async () => {
    const t = [ticket()]
    const r: any = await claudeContext(fakeDb(t), { ticketId: 't1', canon: 'a,nope' }, deps, 'w')
    expect(r.ticket).toMatchObject({ id: 't1', quest: 'Dress the village', move: 'clean up', bounces: [{ kind: 'split' }] })
    expect(r.rulings).toHaveLength(1)
    expect(r.records).toHaveLength(2)
    expect(r.looks).toHaveLength(1)
    expect(r.canon[0]).toMatchObject({ name: 'a' })
    expect(r.receipt.id).toMatch(/^ctx-[0-9a-f]{10}$/)
    expect(receiptsOf(t[0].basis)[0].reads).toEqual(expect.arrayContaining(['row:r1', 'record:rec-1', 'look:look-1', 'canon:a', 'goal:g1']))
    expect(contextFinding(t[0].basis, [r.receipt.id]).ok).toBe(true)
    expect(contextFinding(t[0].basis, ['ctx-forged']).ok).toBe(false)
    expect(contextFinding(t[0].basis, []).ok).toBe(false)
  })
  it('reads a topic without a receipt, and one failed read does not stop the rest', async () => {
    const r: any = await claudeContext(fakeDb([]), { topic: 'village' }, { ...deps, records: async () => { throw new Error('store down') } }, 'w')
    expect(r.receipt).toBeNull()
    expect(r.failed[0].read).toBe('records')
    expect(await claudeContext(fakeDb([]), {}, deps, 'w')).toHaveProperty('error')
    expect(await claudeContext(fakeDb([]), { ticketId: 'x' }, deps, 'w')).toHaveProperty('error')
  })
})

describe('contextRequired', () => {
  it('refuses a claude-lane done by default, exempts stale closes and other lanes, and rolls back with shadow', () => {
    expect(contextRequired('claude', 'https://github.com/a/b/pull/1', {})).toBe(true)
    expect(contextRequired('claude', 'stale: already merged', {})).toBe(false)
    expect(contextRequired('freebuff', 'pr', {})).toBe(false)
    expect(contextRequired('freebuff', 'pr', { CONTEXT_RECEIPT: 'require' })).toBe(true)
    expect(contextRequired('claude', 'pr', { CONTEXT_RECEIPT: 'shadow' })).toBe(false)
  })
})

describe('done shadow for context', () => {
  it('records a missing or matched receipt for any ticket and counts the misses per lane', async () => {
    const t = [ticket()]
    const r: any = await claudeContext(fakeDb(t), { ticketId: 't1' }, deps, 'w')
    const db = fakeDb(t)
    await recordDoneShadow(db, t[0] as never, { context: [r.receipt.id] })
    expect(t[0].basis.shadow.context).toMatchObject({ ok: true, matched: [r.receipt.id] })
    await recordDoneShadow(db, t[0] as never, {})
    expect(t[0].basis.shadow.context).toMatchObject({ ok: false, wouldRefuse: true })
    const since = new Date(Date.now() - 1000)
    expect(tallyShadow([{ lane: 'claude', basis: t[0].basis }], since)[0]).toMatchObject({ noContext: 1 })
  })
})
