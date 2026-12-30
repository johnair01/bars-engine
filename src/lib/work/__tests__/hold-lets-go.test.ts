import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
vi.mock('server-only', () => ({}))
import { claimTicket, moveTicket, NO_ELIGIBLE_LANE, returnLapsed, setLaneDry, steerTicket } from '../queue'
import { UNLIT_PER_PASS } from '../queue-recover'
import { causeOf, crashRun, idleClaims, isCrash, stoppedByLimit, ticketBoundary } from '../recovery'
import { readWaiters, withWaiters } from '../waiters'
import { saysWait } from '../ticket'

describe('a crash is the worker\'s, not the ticket\'s', () => {
  it('knows the line a dead session leaves, and only that one', () => {
    expect(['session ended with 1', 'Session ended with 137', 'session ended with 0', 'the session ended with 1 look', '', null].map(isCrash)).toEqual([true, true, false, false, false, false])
  })
  it('does not count a crash as a claim that did nothing', () => {
    expect(idleClaims({ attempts: 3, basis: { crashes: [1, 2, 3] } })).toBe(0)
    expect(idleClaims({ attempts: 4, basis: { crashes: [1, 3], moveLogged: { attempt: 2 } } })).toBe(1)
    expect(idleClaims({ attempts: 2, basis: { crashes: [9, 'x'] } })).toBe(2)
    expect(crashRun({ attempts: 4, basis: { crashes: [1, 3, 4] } })).toBe(2)
  })
})

describe('a held ticket says its current reason', () => {
  const held = (over: object) => ticketBoundary({ state: 'held', lane: 'claude', lanes: ['claude'], attempts: 0, result: null, basis: {}, ...over }).reason
  const waits = { on: ['ticket:abc'], at: '2026-12-30T19:00:00Z' }
  it('names what it waits on before what held it earlier', () => {
    expect(held({ basis: { waits } })).toBe('Waits on ticket:abc. Steer to a lit lane or unhold to lift the hold.')
    expect(held({ basis: { waits, hold: { at: '2026-12-14T00:00:00Z', reason: 'needs a pick' } } })).toMatch(/^Waits on ticket:abc\. Held before that: needs a pick\./)
    expect(held({ basis: { waits }, result: 'auto-held: claimed 3 times' })).toMatch(/^Waits on ticket:abc\. Auto-held/)
  })
  it('lets a hold written after the wait speak alone', () => {
    expect(held({ basis: { waits, hold: { at: '2026-12-31T00:00:00Z', reason: 'needs a phone' } } })).toMatch(/^Held on purpose: needs a phone\./)
  })
  it('reads as before when it waits on nothing', () => expect(held({ result: 'x' })).toBe('x Steer to a lit lane or unhold to lift the hold.'))
})

it('hears a no or a not yet, and no other answer, as a reason to keep waiting', () => {
  expect([['no', 'Leave them held.'], ['not-yet', 'Not yet'], ['B', 'Not yet. I will say why.'], ['C', 'No. Drop it.']].every(([a, l]) => saysWait(a, l))).toBe(true)
  expect([['A', 'Yes'], ['north', 'Northern gate'], ['drop', 'Drop it'], ['A', 'Note it and go on']].some(([a, l]) => saysWait(a, l))).toBe(false)
})

const URL_PG = process.env.WORK_LOOP_TEST_DATABASE_URL
const pg = URL_PG ? describe : describe.skip

pg('holds that let go, on PostgreSQL', () => {
  const schema = `letgo_${randomUUID().replace(/-/g, '').slice(0, 10)}`
  const url = new URL(URL_PG ?? 'postgresql://localhost/none')
  url.searchParams.set('schema', schema)
  const admin = new PrismaClient({ datasources: { db: { url: URL_PG ?? 'postgresql://localhost/none' } } })
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } })
  let now = new Date('2026-12-30T16:00:00Z')
  const later = (minutes: number) => (now = new Date(now.getTime() + minutes * 60_000))
  const read = (id = 't') => db.workTicket.findUniqueOrThrow({ where: { id } })
  const put = (id: string, over: object = {}) => db.workTicket.create({ data: { id, sourceKey: `chat:${id}`, title: 'A ticket', brief: 'b', basis: { rows: [], contract: { done: 'x', repo: 'a/b', files: ['c'] } }, lanes: ['claude'], lane: 'claude', ...over } })
  const crash = async () => { expect(await claimTicket(db, 'claude', `claude:chat-${randomUUID()}`, now, 't')).not.toBeNull(); return moveTicket(db, 't', 'claude', 'release', 'session ended with 1', now) }

  beforeAll(async () => {
    vi.stubEnv('CLAUDE_ROUTINE_TOKEN', '')
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
    await db.$executeRawUnsafe(`CREATE TABLE "${schema}"."work_tickets" ("id" TEXT PRIMARY KEY, "source_key" TEXT NOT NULL UNIQUE, "title" TEXT NOT NULL, "brief" TEXT NOT NULL,
      "basis" JSONB NOT NULL, "lanes" TEXT[], "lane" TEXT NOT NULL, "state" TEXT NOT NULL DEFAULT 'ready', "claimed_by" TEXT, "lease_until" TIMESTAMP(3),
      "attempts" INTEGER NOT NULL DEFAULT 0, "result" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL, "done_at" TIMESTAMP(3))`)
    await db.$executeRawUnsafe(`CREATE TABLE "${schema}"."work_lanes" ("lane" TEXT PRIMARY KEY, "dry" BOOLEAN NOT NULL DEFAULT false, "dry_until" TIMESTAMP(3), "note" TEXT, "updated_at" TIMESTAMP(3) NOT NULL)`)
  }, 30_000)
  beforeEach(async () => { now = new Date('2026-12-30T16:00:00Z'); await db.workTicket.deleteMany({}); await db.workLane.deleteMany({}) })
  afterAll(async () => {
    vi.unstubAllEnvs(); await db.$disconnect()
    if (URL_PG) await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await admin.$disconnect()
  }, 30_000)

  it('survives two crashes with every retry left, then an idle claim counts as one', async () => {
    await put('t'); await crash(); await crash()
    const t = await read()
    expect(t).toMatchObject({ state: 'ready', attempts: 2 })
    expect(idleClaims(t)).toBe(0)
    for (let i = 0; i < 2; i++) { await claimTicket(db, 'claude', 'c', now, 't'); await moveTicket(db, 't', 'claude', 'release', 'could not start', now) }
    expect(await read()).toMatchObject({ state: 'ready', attempts: 4 })
    later(1); await returnLapsed(db, now)
    expect((await read()).state).toBe('ready')
  })
  it('rests after three crashes in a row, blames the worker, and a steer starts it fresh', async () => {
    await put('t'); await crash(); await crash(); await crash()
    const t = await read()
    expect(t).toMatchObject({ state: 'held', result: expect.stringMatching(/^worker-crash: .*The ticket is not at fault/) })
    expect([causeOf(t), stoppedByLimit(t)]).toEqual(['circuit-breaker', true])
    expect(await steerTicket(db, 't', 'claude', 'council', now)).toMatchObject({ ok: true, ticket: { state: 'ready', attempts: 0, result: null } })
    await crash()
    expect(await read()).toMatchObject({ state: 'ready', attempts: 1, basis: { crashes: [1] } })
  })

  const unlit = { state: 'held', result: NO_ELIGIBLE_LANE }
  it('returns a ticket held for want of a lamp when the lamp is lit by hand', async () => {
    await setLaneDry(db, 'claude', true, 'limit', now); await put('t', unlit)
    await returnLapsed(db, now)
    expect((await read()).state).toBe('held')
    expect(await setLaneDry(db, 'claude', false, null, now)).toMatchObject({ moved: 1 })
    expect(await read()).toMatchObject({ state: 'ready', result: null })
  })
  it('returns it on the next pass when the lamp relights by itself', async () => {
    await setLaneDry(db, 'claude', true, 'limit', now); await put('t', unlit)
    later(5 * 60 + 1); await returnLapsed(db, now)
    expect((await read()).state).toBe('ready')
  })
  it('leaves one that was pointed at something since, and drops only the old line', async () => {
    await put('t', { ...unlit, basis: { waits: { on: ['ticket:abc'] } } })
    await returnLapsed(db, now)
    expect(await read()).toMatchObject({ state: 'held', result: null })
  })
  it('returns a long pile a few at a time', async () => {
    for (let i = 0; i < UNLIT_PER_PASS + 2; i++) await put(`t${i}`, unlit)
    await returnLapsed(db, now)
    expect(await db.workTicket.count({ where: { state: 'ready' } })).toBe(UNLIT_PER_PASS)
    await returnLapsed(db, now)
    expect(await db.workTicket.count({ where: { state: 'held' } })).toBe(0)
  })

  it('finds who waits on a question and who has heard it, with the real query', async () => {
    await put('waits', { state: 'held', basis: { waits: { on: ['row:q1', 'ticket:x'] } } })
    await put('heard', { state: 'done', basis: { carried: [{ key: 'council/questions/q1@A' }] } })
    await put('reason', { state: 'held', basis: { waits: { holdReason: 'owner-choice' } } }); await put('plain'); await put('odd', { basis: 'x' })
    const stored = await readWaiters(db)
    expect(stored.map(s => s.id).sort()).toEqual(['heard', 'waits'])
    expect(withWaiters(null, 'q1', stored)!.waiters!.map(x => [x.id, x.open]).sort()).toEqual([['heard', false], ['waits', true]])
    expect(withWaiters(null, 'q2', stored)).toBeNull()
  })
})
