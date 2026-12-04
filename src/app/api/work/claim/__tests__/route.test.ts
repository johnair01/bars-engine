import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ claim: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/work/queue', () => ({ claimTicket: m.claim }))
import { POST } from '../route'

const call = (token: string | null, lane: string, body: unknown = {}) => POST(
  new NextRequest(`http://localhost/api/work/claim?lane=${lane}`, {
    method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }))

describe('POST /api/work/claim', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'key'
    process.env.WORK_TOKEN_FREEBUFF = 'fb'
    m.claim.mockReset()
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
})
