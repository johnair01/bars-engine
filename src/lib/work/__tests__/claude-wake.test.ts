import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/server', () => ({ after: (fn: () => unknown) => { void fn() } }))

import { freeSlots, parseWakeKey, sweepClaudeWake, wakeClaude, wakeKey, WAKE_INFLIGHT_MS, WAKE_MAX_INFLIGHT } from '../claude-wake'

type Ticket = { id: string; lane: string; state: string; title: string; updatedAt: Date; createdAt: Date; leaseUntil?: Date | null; claimedBy?: string | null; attempts?: number }
type Lane = { lane: string; dry: boolean; dryUntil: Date | null; note: string | null; updatedAt: Date }

/** Just enough of Prisma for the wake: the filters it uses, over two arrays. */
function fakeDb(tickets: Ticket[], lanes: Lane[] = []) {
  const matchT = (t: Ticket, w: Record<string, any> = {}) =>
    (w.id === undefined || (typeof w.id === 'string' ? t.id === w.id : w.id.in.includes(t.id)))
    && (w.lane === undefined || t.lane === w.lane) && (w.state === undefined || t.state === w.state)
    && (w.leaseUntil === undefined || (!!t.leaseUntil && t.leaseUntil > w.leaseUntil.gt))
  const matchL = (l: Lane, w: Record<string, any> = {}) =>
    (w.lane === undefined || (typeof w.lane === 'string' ? l.lane === w.lane : l.lane.startsWith(w.lane.startsWith)))
    && (w.updatedAt === undefined || (w.updatedAt.gt ? l.updatedAt > w.updatedAt.gt : l.updatedAt < w.updatedAt.lt))
  return {
    tickets, lanes,
    workTicket: {
      findUnique: async ({ where }: any) => tickets.find(t => t.id === where.id) ?? null,
      findMany: async ({ where }: any) => tickets.filter(t => matchT(t, where)).sort((a, b) => +a.createdAt - +b.createdAt),
      count: async ({ where }: any) => tickets.filter(t => matchT(t, where)).length,
    },
    workLane: {
      findUnique: async ({ where }: any) => lanes.find(l => l.lane === where.lane) ?? null,
      findMany: async ({ where }: any) => lanes.filter(l => matchL(l, where)),
      create: async ({ data }: any) => {
        if (lanes.some(l => l.lane === data.lane)) throw new Error('unique')
        const row = { dry: false, dryUntil: null, note: null, updatedAt: new Date(), ...data }; lanes.push(row); return row
      },
      update: async ({ where, data }: any) => { const l = lanes.find(x => x.lane === where.lane)!; Object.assign(l, data, { updatedAt: new Date() }); return l },
      deleteMany: async ({ where }: any) => { const keep = lanes.filter(l => !matchL(l, where)); const n = lanes.length - keep.length; lanes.splice(0, lanes.length, ...keep); return { count: n } },
    },
  } as any
}

const T0 = new Date('2026-12-07T05:00:00Z')
const ticket = (id: string, over: Partial<Ticket> = {}): Ticket => ({ id, lane: 'claude', state: 'ready', title: `test ${id}`, updatedAt: T0, createdAt: T0, ...over })
const ok = () => vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))

describe('the Claude lane wake', () => {
  beforeEach(() => {
    process.env.WORKER_ROUTINE_FIRE_URL = 'https://api.anthropic.com/v1/claude_code/routines/trig_test/fire'
    process.env.WORKER_ROUTINE_TOKEN = 'tok'
  })
  afterEach(() => { delete process.env.WORKER_ROUTINE_FIRE_URL; delete process.env.WORKER_ROUTINE_TOKEN; vi.restoreAllMocks() })

  it('fires nothing until the worker task trigger is set', async () => {
    delete process.env.WORKER_ROUTINE_TOKEN
    const f = ok()
    expect(await wakeClaude(fakeDb([ticket('a')]), 'a', { fetch: f, now: T0 })).toBe('not-set')
    expect(f).not.toHaveBeenCalled()
  })

  it('fires once for a ready ticket, naming it, with the token', async () => {
    const db = fakeDb([ticket('a')]), f = ok()
    expect(await wakeClaude(db, 'a', { fetch: f, now: T0, reason: 'filed' })).toBe('sent')
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe(process.env.WORKER_ROUTINE_FIRE_URL)
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body).text).toContain('claim --id a')
    expect(JSON.parse(db.lanes[0].note).status).toBe('sent')
  })

  it('a replayed event fires nothing', async () => {
    const db = fakeDb([ticket('a')]), f = ok()
    await wakeClaude(db, 'a', { fetch: f, now: T0 })
    expect(await wakeClaude(db, 'a', { fetch: f, now: new Date(+T0 + 1000) })).toBe('replay')
    // A basis edit moves updatedAt, but the session fired for the ticket is still on its way.
    db.tickets[0].updatedAt = new Date(+T0 + 2000)
    expect(await wakeClaude(db, 'a', { fetch: f, now: new Date(+T0 + 3000) })).toBe('replay')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('held, claimed, other-lane and missing tickets never fire', async () => {
    const db = fakeDb([ticket('h', { state: 'held' }), ticket('c', { state: 'claimed' }), ticket('fb', { lane: 'freebuff' }), ticket('cr', { lane: 'calrunian' })]), f = ok()
    expect(await wakeClaude(db, 'h', { fetch: f, now: T0 })).toBe('held')
    expect(await wakeClaude(db, 'c', { fetch: f, now: T0 })).toBe('not-ready')
    expect(await wakeClaude(db, 'fb', { fetch: f, now: T0 })).toBe('not-claude')
    expect(await wakeClaude(db, 'cr', { fetch: f, now: T0 })).toBe('not-claude')
    expect(await wakeClaude(db, 'zz', { fetch: f, now: T0 })).toBe('no-ticket')
    expect(f).not.toHaveBeenCalled()
  })

  it('a dry Claude lane fires nothing', async () => {
    const db = fakeDb([ticket('a')], [{ lane: 'claude', dry: true, dryUntil: new Date(+T0 + 60_000), note: 'usage limit', updatedAt: T0 }]), f = ok()
    expect(await wakeClaude(db, 'a', { fetch: f, now: T0 })).toBe('lane-dry')
    expect(f).not.toHaveBeenCalled()
  })

  it('stops at the in-flight cap and frees the slot once the window passes or the ticket is claimed', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const db = fakeDb(ids.map(id => ticket(id))), f = ok()
    for (const id of ids.slice(0, WAKE_MAX_INFLIGHT)) expect(await wakeClaude(db, id, { fetch: f, now: T0 })).toBe('sent')
    expect(await wakeClaude(db, 'e', { fetch: f, now: T0 })).toBe('no-free-slot')
    db.tickets[0].state = 'claimed'; db.tickets[0].leaseUntil = new Date(+T0 + 3_600_000)
    // One fired session claimed, so it is live, not in flight: the lane still has room (8 workers, 1 live, 3 flying).
    expect(await wakeClaude(db, 'e', { fetch: f, now: T0 })).toBe('sent')
    expect(f).toHaveBeenCalledTimes(WAKE_MAX_INFLIGHT + 1)
  })

  it('a refused fire is logged, frees its slot and may be tried again, up to the per-ticket cap', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const db = fakeDb([ticket('a')])
    const no = vi.fn().mockResolvedValue(new Response('no', { status: 403 }))
    expect(await wakeClaude(db, 'a', { fetch: no, now: T0 })).toBe('failed')
    expect(db.lanes[0].dryUntil).toBeNull()
    expect(await wakeClaude(db, 'a', { fetch: no, now: T0 })).toBe('failed')
    expect(await wakeClaude(db, 'a', { fetch: no, now: T0 })).toBe('failed')
    expect(await wakeClaude(db, 'a', { fetch: ok(), now: T0 })).toBe('per-ticket-cap')
    expect(no).toHaveBeenCalledTimes(3)
  })

  it('the sweep fires for every unwoken ready ticket, oldest first, and skips the woken one', async () => {
    const db = fakeDb([ticket('old', { createdAt: new Date(+T0 - 1000) }), ticket('new'), ticket('held', { state: 'held' })]), f = ok()
    await wakeClaude(db, 'new', { fetch: f, now: T0 })
    const out = await sweepClaudeWake(db, { fetch: f, now: new Date(+T0 + 1000) })
    expect(out).toEqual({ old: 'sent', new: 'replay' })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('keys and slots are what the guards read', () => {
    expect(parseWakeKey(wakeKey('cmx1', T0, 2))).toEqual({ ticket: 'cmx1', readyAtMs: +T0, n: 2 })
    expect(freeSlots({ live: 7, inflight: 0 })).toBe(1)
    expect(freeSlots({ live: 0, inflight: 4 })).toBe(0)
    expect(WAKE_INFLIGHT_MS).toBe(600_000)
  })
})
