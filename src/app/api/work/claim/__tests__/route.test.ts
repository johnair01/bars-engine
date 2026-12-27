import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ claim: vi.fn(), refusal: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/work/queue', () => ({ claimTicket: m.claim, claimRefusal: m.refusal }))
import { POST } from '../route'

const call = (token: string | null, lane: string, body: unknown = {}, id?: string) => POST(
  new NextRequest(`http://localhost/api/work/claim?lane=${lane}${id ? `&id=${id}` : ''}`, {
    method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }))

describe('POST /api/work/claim', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'key'
    process.env.WORK_TOKEN_FREEBUFF = 'fb'
    m.claim.mockReset()
    m.refusal.mockReset()
    m.refusal.mockResolvedValue(null)
    m.claim.mockResolvedValue({ id: 't1', lane: 'freebuff' })
  })
  it('turns away a caller with no token', async () => {
    expect((await call(null, 'freebuff')).status).toBe(401)
    expect(m.claim).not.toHaveBeenCalled()
  })
  it('refuses a council-token pull of a Freebuff ticket, with the sentence why', async () => {
    const r = await call('key', 'freebuff')
    expect(r.status).toBe(403)
    expect((await r.json()).error).toMatch(/pulled only from Freebuff itself/)
    expect(m.claim).not.toHaveBeenCalled()
  })
  it('pulls a Freebuff ticket for the Freebuff environment itself', async () => {
    const r = await call('fb', 'freebuff', { by: 'waker (freebuff)' })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ticket: { id: 't1' } })
    expect(m.claim).toHaveBeenCalledWith(expect.anything(), 'freebuff', 'waker (freebuff)', expect.any(Date), undefined)
  })
  it('leaves the council token pulling in every other lane', async () => {
    m.claim.mockResolvedValue({ id: 't2', lane: 'claude' })
    expect((await call('key', 'claude')).status).toBe(200)
    expect(m.claim).toHaveBeenCalledWith(expect.anything(), 'claude', 'claude', expect.any(Date), undefined)
  })
  it('returns a typed actionable refusal when a named claim is auto-held', async () => {
    m.claim.mockResolvedValue(null)
    const boundary = { cause: 'circuit-breaker', reason: 'This ticket is auto-held after 3 attempts. Steer it to a lit lane or lift the hold.',
      evidence: { state: 'held', lane: 'claude', attempts: 3, maxAttempts: 3, recoveries: 0 },
      authority: ['council', 'owner'], remediation: [{ action: 'steer', permitted: true, authority: ['council', 'owner'],
        operation: 'POST /api/work/:id/steer or MCP steer_ticket', detail: 'Steer the ticket to claude.' }],
      verification: ['read_ticket shows attempts 0 after the authorized steer.'], continuation: 'Claim the recovered ticket.' }
    m.refusal.mockResolvedValue({ ok: false, status: 409, error: boundary.reason, cause: boundary.cause, boundary })
    const r = await call('key', 'claude', {}, 't-held')
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ cause: 'circuit-breaker', boundary })
    expect(m.claim).toHaveBeenCalledWith(expect.anything(), 'claude', 'claude', expect.any(Date), 't-held')
    expect(m.refusal).toHaveBeenCalledWith(expect.anything(), 'claude', 't-held', expect.any(Date))
  })
  it('keeps the empty 204 response when the unnamed deck is empty', async () => {
    m.claim.mockResolvedValue(null)
    expect((await call('key', 'claude')).status).toBe(204)
    expect(m.refusal).not.toHaveBeenCalled()
  })
  it('includes the active-claim boundary on a successful named claim', async () => {
    m.claim.mockResolvedValue({ id: 't3', lane: 'claude', state: 'claimed', attempts: 1, leaseUntil: new Date(Date.now() + 3600_000) })
    const r = await call('key', 'claude', {}, 't3')
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ticket: { id: 't3' }, boundary: { cause: 'active-claim', evidence: { attempts: 1, maxAttempts: 3 } } })
  })
})
