/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from 'vitest'
import { normalizeMove, parseRelease, releaseTicket, NEEDS_DISPOSITION } from '../disposition'

function fakeDb(tickets: Record<string, unknown>[], dry: string[] = []) {
  return {
    workLane: { findMany: vi.fn(async () => dry.map(lane => ({ lane, dry: true, dryUntil: null }))) },
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; sourceKey?: string } }) =>
        tickets.find(t => (where.id && t.id === where.id) || (where.sourceKey && t.sourceKey === where.sourceKey)) ?? null),
      groupBy: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { const t = { id: 'c' + tickets.length, state: 'ready', ...data }; tickets.push(t); return t }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const t = tickets.find(x => x.id === where.id && (!where.state || x.state === where.state) && (!where.claimedBy || x.claimedBy === where.claimedBy)
          && (where.attempts === undefined || x.attempts === where.attempts) && (!where.lane || x.lane === where.lane))
        if (!t) return { count: 0 }
        Object.assign(t, data); return { count: 1 }
      }),
    },
  } as never
}
const claimed = (): Record<string, any> => ({ id: 'p', title: 'Robe shapes', brief: 'b', basis: { rows: ['r1'] }, lanes: ['claude'], lane: 'claude', state: 'claimed', claimedBy: 'w', leaseUntil: new Date(), attempts: 1 })
const child = (move: string) => ({ title: 'a part', brief: 'Build the harness in the kit store, then bake one robe shape and view the crop.', move, done: 'the harness is in the kit store' })

describe('normalizeMove', () => {
  it('reads the five basic moves loosely and rejects the rest', () => {
    expect(normalizeMove('Wake Up')).toBe('wake up')
    expect(normalizeMove('clean-up')).toBe('clean up')
    expect(normalizeMove('show')).toBe('show up')
    expect(normalizeMove('ship it')).toBeNull()
  })
})

describe('parseRelease', () => {
  it('reads a steer, a split and a hold, and refuses thin or mixed ones', () => {
    expect(parseRelease({ steer: 'chatgpt', result: 'needs an image model; this lane has none' })).toMatchObject({ kind: 'steer', to: 'chatgpt' })
    expect(parseRelease({ steer: 'chatgpt', result: 'no' })).toHaveProperty('error')
    expect(parseRelease({ steer: 'mars', result: 'long enough reason here' })).toHaveProperty('error')
    expect(parseRelease({ hold: true, result: 'waits on council #1722 merging' })).toMatchObject({ kind: 'hold' })
    expect(parseRelease({ hold: true })).toHaveProperty('error')
    expect(parseRelease({ hold: true, steer: 'zo', result: 'long enough reason here' })).toHaveProperty('error')
    expect(parseRelease({ result: 'stopped' })).toMatchObject({ kind: 'plain' })
    expect(parseRelease({ result: 'too big for one run', split: [child('Clean Up')] })).toHaveProperty('error')
    expect(parseRelease({ result: 'too big for one run', split: [child('Clean Up'), { ...child('x') }] })).toHaveProperty('error')
    expect(parseRelease({ result: 'too big for one run', split: [child('Clean Up'), { ...child('Grow Up'), done: '' }] })).toHaveProperty('error')
    expect(parseRelease({ result: 'too big for one run', split: [child('Clean Up'), child('Grow Up')] })).toMatchObject({ kind: 'split' })
  })
})

describe('releaseTicket', () => {
  it('refuses a plain release while the lane is lit, takes it while the lamp is out', async () => {
    const t: Record<string, any>[] = [claimed()]
    expect(await releaseTicket(fakeDb(t), 'p', 'claude', { result: 'could not finish' })).toMatchObject({ ok: false, status: 400, error: NEEDS_DISPOSITION })
    expect(t[0].state).toBe('claimed')
    expect(await releaseTicket(fakeDb(t, ['claude']), 'p', 'claude', { result: 'usage ran out' })).toMatchObject({ ok: true })
    expect(t[0]).toMatchObject({ state: 'ready', claimedBy: null })
  })
  it('steers a claimed ticket to a lit lane and keeps the reason', async () => {
    const t: Record<string, any>[] = [claimed()]
    const r = await releaseTicket(fakeDb(t), 'p', 'claude', { steer: 'chatgpt', result: 'needs an image model; this lane has none' })
    expect(r).toMatchObject({ ok: true })
    expect(t[0]).toMatchObject({ state: 'ready', lane: 'chatgpt', claimedBy: null, attempts: 0 })
    expect(String(t[0].result)).toMatch(/^steered to chatgpt: needs an image model/)
    expect(((t[0].basis as { releases: { kind: string }[] }).releases[0]).kind).toBe('steer')
  })
  it('puts the claim back when the steer is refused by a dark lane', async () => {
    const t: Record<string, any>[] = [claimed()]
    const r = await releaseTicket(fakeDb(t, ['chatgpt']), 'p', 'claude', { steer: 'chatgpt', result: 'needs an image model; this lane has none' })
    expect(r).toMatchObject({ ok: false, status: 409 })
    expect(t[0]).toMatchObject({ state: 'claimed', claimedBy: 'w' })
  })
  it('holds with the named blocker and logs it', async () => {
    const t: Record<string, any>[] = [claimed()]
    expect(await releaseTicket(fakeDb(t), 'p', 'claude', { hold: true, holdReason: 'owner-choice', result: 'waits on council #1722 merging' })).toMatchObject({ ok: true })
    expect(t[0]).toMatchObject({ state: 'held' })
    expect((t[0].basis as { hold: { reason: string } }).hold.reason).toMatch(/1722/)
  })
  it('splits into tagged children and closes the parent as split, once per source key', async () => {
    const t: Record<string, unknown>[] = [claimed()]
    const r = await releaseTicket(fakeDb(t), 'p', 'claude', { result: 'too big for one hourly run', quest: 'Dress the village', split: [child('Clean Up'), child('Grow Up'), child('Show Up')] })
    expect(r).toMatchObject({ ok: true, children: expect.any(Array) })
    expect(t).toHaveLength(4)
    expect(t[0]).toMatchObject({ state: 'done' })
    expect(String(t[0].result)).toMatch(/^split into 3 tickets/)
    expect(t[1].basis).toMatchObject({ parent: 'p', move: 'clean up', quest: 'Dress the village', part: 1, of: 3 })
    expect(String(t[1].brief)).toMatch(/done: the harness is in the kit store/)
    expect(t[1].sourceKey).toBe('split:p:1')
  })
  it('refuses a hold that names neither what it waits on nor why it waits on nothing', async () => {
    const t: Record<string, any>[] = [claimed()]
    expect(await releaseTicket(fakeDb(t), 'p', 'claude', { hold: true, result: 'waits on council #1722 merging' })).toMatchObject({ ok: false, status: 400 })
    expect(t[0]).toMatchObject({ state: 'claimed' })
  })
  it('keeps one lane from releasing another lane\'s ticket', async () => {
    expect(await releaseTicket(fakeDb([claimed()]), 'p', 'freebuff', { hold: true, result: 'waits on council #1722 merging' })).toMatchObject({ ok: false, status: 403 })
  })
})
