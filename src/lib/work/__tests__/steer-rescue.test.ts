import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { moveTicket, steerTicket } from '../queue'
import { rescueStuckClaims } from '../tick'

type T = Record<string, unknown>
function fakeDb(tickets: T[], dry: string[] = []) {
  return {
    workLane: { findMany: vi.fn(async () => dry.map(lane => ({ lane, dry: true, dryUntil: null }))) },
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => tickets.find(t => t.id === where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { state: string } }) => tickets.filter(t => t.state === where.state)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: T }) => {
        const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t }),
    },
  } as never
}
const now = new Date('2026-12-04T12:00:00Z')
const claimed = (over: T = {}): T => ({ id: 'a', lane: 'claude', lanes: ['claude', 'deepai'], state: 'claimed', claimedBy: 'w1',
  leaseUntil: new Date(now.getTime() + 600_000), attempts: 1, basis: {}, ...over })

describe('forced steer of a claimed ticket', () => {
  it('clears the claim, bumps attempts and writes basis.steered with forced:true and the reason', async () => {
    const tickets = [claimed()]
    const r = await steerTicket(fakeDb(tickets), 'a', 'deepai', 'owner', now, 'worker is dead')
    expect(r).toMatchObject({ ok: true })
    expect(tickets[0]).toMatchObject({ state: 'ready', lane: 'deepai', claimedBy: null, leaseUntil: null, attempts: 2 })
    expect((tickets[0].basis as { steered: unknown }).steered).toEqual({
      from: 'claude', to: 'deepai', by: 'owner', at: now.toISOString(), reason: 'worker is dead', forced: true })
  })
  it('still refuses a done ticket', async () => {
    expect(await steerTicket(fakeDb([claimed({ state: 'done' })]), 'a', 'deepai', 'owner', now)).toMatchObject({ ok: false, status: 409 })
  })
  it('answers 409 "no longer yours" to the old holder\'s heartbeat and done, and does not overwrite', async () => {
    const tickets = [claimed()]
    const db = fakeDb(tickets)
    await steerTicket(db, 'a', 'deepai', 'council', now, 'x')
    const hb = await moveTicket(db, 'a', 'claude', 'heartbeat', null, now)
    expect(hb).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('no longer yours') })
    const done = await moveTicket(db, 'a', null, 'done', 'https://github.com/o/r/pull/1', now)
    expect(done).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('no longer yours') })
    expect(tickets[0]).toMatchObject({ state: 'ready', result: undefined })
  })
  it('also refuses the old holder after a new worker re-claimed it', async () => {
    const tickets = [claimed()]
    const db = fakeDb(tickets)
    await steerTicket(db, 'a', 'deepai', 'council', now, 'x')
    Object.assign(tickets[0], { state: 'claimed', claimedBy: 'w2', attempts: 3 })
    expect(await moveTicket(db, 'a', null, 'done', 'pr', now, null, false, { by: 'w1' })).toMatchObject({ ok: false, status: 409 })
    expect(await moveTicket(db, 'a', null, 'done', 'pr', now, null, false, { by: 'w2', attempt: 3 })).toMatchObject({ ok: true })
  })
})

describe('the tick rescues stuck claims', () => {
  it('steers a claim in a dry lane to the next lit lane, with the reason filed', async () => {
    const tickets = [claimed()]
    const moved = await rescueStuckClaims(fakeDb(tickets, ['claude']), now)
    expect(moved).toMatchObject([{ id: 'a', to: 'deepai' }])
    expect(tickets[0]).toMatchObject({ state: 'ready', lane: 'deepai', claimedBy: null })
    expect((tickets[0].basis as { steered: { by: string; reason: string; forced: boolean } }).steered)
      .toMatchObject({ by: 'tick', forced: true, reason: expect.stringContaining('lane claude is dry') })
  })
  it('steers a lapsed lease with no heartbeat to the next lit lane', async () => {
    const tickets = [claimed({ leaseUntil: new Date(now.getTime() - 1000) })]
    await rescueStuckClaims(fakeDb(tickets), now)
    expect(tickets[0]).toMatchObject({ state: 'ready', lane: 'deepai' })
    expect((tickets[0].basis as { steered: { reason: string } }).steered.reason).toContain('lease lapsed')
  })
  it('holds the ticket when no lane is lit', async () => {
    const tickets = [claimed()]
    await rescueStuckClaims(fakeDb(tickets, ['claude', 'deepai']), now)
    expect(tickets[0]).toMatchObject({ state: 'held', claimedBy: null })
    expect((tickets[0].basis as { steered: { to: string; reason: string } }).steered).toMatchObject({ to: 'hold', reason: expect.stringContaining('no lit lane') })
  })
  it('leaves a live claim in a lit lane alone', async () => {
    const tickets = [claimed()]
    expect(await rescueStuckClaims(fakeDb(tickets), now)).toEqual([])
    expect(tickets[0]).toMatchObject({ state: 'claimed', claimedBy: 'w1' })
  })
})
