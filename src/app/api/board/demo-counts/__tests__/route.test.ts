import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({
  patreonDemoEvent: { findMany: vi.fn() },
  donation: { findMany: vi.fn() },
}))
vi.mock('@/lib/db', () => ({ db }))

import { GET as funnel } from '../funnel/route'
import { GET as donations } from '../donations/route'

const req = (q = '', auth?: string) => ({
  nextUrl: { searchParams: new URLSearchParams(q) },
  headers: new Headers(auth ? { authorization: `Bearer ${auth}` } : {}),
}) as never

describe('demo counts', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'tok'
  })

  it('refuses a caller without the council token', async () => {
    expect((await funnel(req())).status).toBe(401)
    expect((await donations(req('', 'wrong'))).status).toBe(401)
  })

  it('refuses a malformed date', async () => {
    expect((await funnel(req('since=yesterday', 'tok'))).status).toBe(400)
  })

  it('counts steps per day and leaks no guest hash', async () => {
    db.patreonDemoEvent.findMany.mockResolvedValue([
      { step: 'opened', createdAt: new Date('2026-12-09T10:00:00Z') },
      { step: 'opened', createdAt: new Date('2026-12-09T23:00:00Z') },
      { step: 'planted', createdAt: new Date('2026-12-10T01:00:00Z') },
    ])
    const body = await (await funnel(req('', 'tok'))).json()
    expect(body.counts).toEqual([
      { day: '2026-12-09', step: 'opened', count: 2 },
      { day: '2026-12-10', step: 'planted', count: 1 },
    ])
    expect(db.patreonDemoEvent.findMany.mock.calls[0][0].select).toEqual({ step: true, createdAt: true })
  })

  it('counts and sums donations per instance per day, with no names or player ids', async () => {
    db.donation.findMany.mockResolvedValue([
      { instanceId: 'i1', amountCents: 500, createdAt: new Date('2026-12-09T10:00:00Z') },
      { instanceId: 'i1', amountCents: 700, createdAt: new Date('2026-12-09T12:00:00Z') },
      { instanceId: 'i2', amountCents: 100, createdAt: new Date('2026-12-09T12:00:00Z') },
    ])
    const body = await (await donations(req('since=2026-12-09&until=2026-12-09', 'tok'))).json()
    expect(body.counts).toEqual([
      { day: '2026-12-09', instanceId: 'i1', count: 2, sumCents: 1200 },
      { day: '2026-12-09', instanceId: 'i2', count: 1, sumCents: 100 },
    ])
    expect(db.donation.findMany.mock.calls[0][0].select).toEqual({ instanceId: true, amountCents: true, createdAt: true })
  })

  it('answers 503 when the table is not open', async () => {
    db.patreonDemoEvent.findMany.mockRejectedValue(new Error('no table'))
    expect((await funnel(req('', 'tok'))).status).toBe(503)
  })
})
