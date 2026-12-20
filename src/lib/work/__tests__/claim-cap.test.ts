import { describe, expect, it, vi } from 'vitest'
import { claimTicket } from '../queue'
import { CAP_LIVE_MS, FREEBB_LEASE_MS, LANE_WORKERS, LEASE_MS, lanePullRefusal, leaseMs } from '../lanes'

const now = new Date('2026-11-19T00:00:00Z')
function db(live: number) {
  const queryRaw = vi.fn(async () => [{ id: 't1' }])
  return {
    queryRaw,
    db: {
      workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), findMany: vi.fn(async () => []), count: vi.fn(async () => live) },
      $queryRaw: queryRaw,
    } as never,
  }
}

describe('the per-lane worker cap', () => {
  it('holds a lease for six hours', () => {
    expect(LEASE_MS).toBe(6 * 60 * 60 * 1000)
  })
  it('counts a claim against the cap only for three hours after its last touch', async () => {
    const count = vi.fn(async () => 0)
    const d = { workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), findMany: vi.fn(async () => []), count }, $queryRaw: vi.fn(async () => [{ id: 't1' }]) } as never
    await claimTicket(d, 'claude', 'pickup routine', now)
    expect(CAP_LIVE_MS).toBeLessThan(LEASE_MS)
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ lane: 'claude', state: 'claimed',
      updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) } }) })
  })
  it('refuses a claim when the lane already holds its live claims', async () => {
    const { db: d, queryRaw } = db(LANE_WORKERS)
    expect(await claimTicket(d, 'claude', 'pickup routine', now)).toBeNull()
    expect(queryRaw).not.toHaveBeenCalled()
  })
  it('takes a claim while the lane has a free worker', async () => {
    const { db: d, queryRaw } = db(LANE_WORKERS - 1)
    expect(await claimTicket(d, 'claude', 'pickup routine', now)).toMatchObject({ id: 't1' })
    expect(queryRaw).toHaveBeenCalledTimes(1)
  })
  it('lets the settle pass claim a ticket only to close it, even in a full lane', async () => {
    const { db: d } = db(LANE_WORKERS + 10)
    expect(await claimTicket(d, 'claude', 'settle', now, 'x')).toMatchObject({ id: 't1' })
  })
})

describe('the Freebuff lane is its own', () => {
  it('holds its claim four hours, and six in every other lane', () => {
    expect(FREEBB_LEASE_MS).toBe(4 * 60 * 60 * 1000)
    expect(leaseMs('freebuff')).toBe(FREEBB_LEASE_MS)
    expect(leaseMs('claude')).toBe(LEASE_MS)
  })
  it('is pulled only by its own environment, never by the council token', () => {
    expect(lanePullRefusal('freebuff', 'council') ?? '').toMatch(/^The freebuff lane is pulled only from Freebuff itself/)
    expect(lanePullRefusal('freebuff', 'lane')).toBeNull()
    expect(lanePullRefusal('claude', 'council')).toBeNull()
    expect(lanePullRefusal('deepai', 'council')).toBeNull()
  })
})
