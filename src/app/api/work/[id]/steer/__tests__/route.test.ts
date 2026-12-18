import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ owner: false, rows: [] as Record<string, unknown>[], laneRows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => m.owner }))
vi.mock('@/lib/db', () => ({
  db: { workTicket: {
    findUnique: async ({ where }: { where: { id: string } }) => m.rows.find((t) => t.id === where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const t = m.rows.find((x) => x.id === where.id)!; Object.assign(t, data); return t },
  }, workLane: { findMany: async () => m.laneRows } },
}))
import { POST } from '../route'

const call = (headers: Record<string, string>, body: unknown) => POST(
  new NextRequest('http://localhost/api/work/t1/steer', { method: 'POST', headers, body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: 't1' }) })

describe('POST /api/work/:id/steer', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'key'
    m.owner = false
    m.laneRows = []
    m.rows = [{ id: 't1', state: 'ready', lane: 'claude', lanes: ['claude'], attempts: 0, result: null, leaseUntil: null, basis: {} }]
  })
  it('turns away a caller with neither the council key nor the owner sign-in, with a typed boundary', async () => {
    const r = await call({}, { lane: 'freebuff' })
    expect(r.status).toBe(401)
    expect(await r.json()).toMatchObject({ cause: 'unauthorized', boundary: { cause: 'unauthorized', continuation: expect.any(String) } })
    expect(m.rows[0].lane).toBe('claude')
  })
  it('writes the store at once for the council key', async () => {
    const r = await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })
    expect(r.status).toBe(200)
    expect(m.rows[0]).toMatchObject({ lane: 'freebuff', state: 'ready' })
  })
  it("writes the store at once for the board owner's page, and holds on request", async () => {
    m.owner = true
    expect((await call({}, { lane: 'hold' })).status).toBe(200)
    expect(m.rows[0].state).toBe('held')
  })
  it('steers to calrunian as its only lane', async () => {
    m.rows[0].lanes = ['claude', 'freebuff']
    expect((await call({ authorization: 'Bearer key' }, { lane: 'calrunian' })).status).toBe(200)
    expect(m.rows[0]).toMatchObject({ lane: 'calrunian', lanes: ['calrunian'] })
  })
  it('answers 409 for a claimed ticket and 400 for a bad lane', async () => {
    m.owner = true
    expect((await call({}, { lane: 'mars' })).status).toBe(400)
    m.rows[0].state = 'claimed'
    expect((await call({}, { lane: 'freebuff' })).status).toBe(409)
  })
  it('refuses an active claim and an expired claim with distinct typed boundaries and no state change', async () => {
    m.owner = true
    m.rows[0] = { ...m.rows[0], state: 'claimed', attempts: 1, leaseUntil: new Date(Date.now() + 3600_000) }
    const active = await call({}, { lane: 'freebuff' })
    expect(active.status).toBe(409)
    expect(await active.json()).toMatchObject({ cause: 'active-claim', boundary: { cause: 'active-claim', remediation: expect.arrayContaining([
      expect.objectContaining({ action: 'release', permitted: true })]) } })
    expect(m.rows[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })

    m.rows[0].leaseUntil = new Date(Date.now() - 1000)
    const expired = await call({}, { lane: 'freebuff' })
    expect(expired.status).toBe(409)
    expect(await expired.json()).toMatchObject({ cause: 'expired-claim', boundary: { cause: 'expired-claim' } })
    expect(m.rows[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })
  })
  it('refuses a steer into a dark lane with a typed boundary and leaves the ticket held', async () => {
    m.laneRows = [{ lane: 'freebuff', dry: true, dryUntil: null }]
    m.rows[0] = { id: 't1', state: 'held', lane: 'claude', lanes: ['claude', 'freebuff'], attempts: 3,
      result: 'auto-held: claimed 3 or more times and never closed. Lift the hold or steer it from the board.', basis: {} }
    const r = await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ cause: 'dark-lane', boundary: { cause: 'dark-lane', authority: expect.arrayContaining(['council', 'owner']),
      remediation: expect.arrayContaining([expect.objectContaining({ permitted: true })]), continuation: expect.any(String) } })
    expect(m.rows[0]).toMatchObject({ state: 'held', lane: 'claude', attempts: 3 })
  })
  it('recovers an auto-held ticket to a lit lane, clears attempts and keeps the prior hold and attempts', async () => {
    m.rows[0] = { id: 't1', state: 'held', lane: 'claude', lanes: ['claude', 'freebuff'], attempts: 3,
      result: 'auto-held: claimed 3 or more times and never closed. Lift the hold or steer it from the board.',
      basis: { rows: ['r1'], laneSession: { claimId: 'old', checkpoints: [{ n: 1, summary: 'keep' }] }, hold: { reason: 'auto-held', by: 'x', at: new Date().toISOString() } } }
    const r = await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ recovered: true, ticket: { id: 't1', state: 'ready', lane: 'freebuff', attempts: 0 },
      recovery: { action: 'steer', cause: 'circuit-breaker', attemptsBefore: 3, attemptsAfter: 0, by: 'council' },
      boundary: { cause: 'ready', evidence: { attempts: 0, recoveries: 1 } } })
    expect(m.rows[0]).toMatchObject({ state: 'ready', lane: 'freebuff', attempts: 0, result: null })
    const basis = m.rows[0].basis as Record<string, unknown>
    expect(basis.rows).toEqual(['r1'])
    expect(basis.laneSession).toMatchObject({ claimId: 'old' })
    expect((basis.recoveries as Record<string, unknown>[])[0]).toMatchObject({ attemptsBefore: 3, action: 'steer' })
  })
})
