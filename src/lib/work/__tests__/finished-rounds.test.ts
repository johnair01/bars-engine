import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { claimTicket, MAX_ATTEMPTS, moveTicket, returnLapsed, steerTicket } from '../queue'
import { causeOf, idleClaims, stoppedByLimit, ticketBoundary } from '../recovery'
import { markMoveLogged } from '../progress'

describe('the three-claim stop counts claims that logged no move', () => {
  it('counts every claim when no move was ever logged', () => {
    expect(idleClaims({ attempts: 3, basis: {} })).toBe(3)
    expect(idleClaims({ attempts: 3, basis: null })).toBe(3)
  })
  it('starts over from the claim that logged the last move', () => {
    expect(idleClaims({ attempts: 5, basis: { moveLogged: { attempt: 5 } } })).toBe(0)
    expect(idleClaims({ attempts: 5, basis: { moveLogged: { attempt: 3 } } })).toBe(2)
  })
  it('does not read a mark from before the count was reset, or a broken one', () => {
    expect(idleClaims({ attempts: 2, basis: { moveLogged: { attempt: 9 } } })).toBe(2)
    expect(idleClaims({ attempts: 3, basis: { moveLogged: { attempt: 'x' } } })).toBe(3)
    expect(idleClaims({ attempts: 3, basis: { moveLogged: 'x' } })).toBe(3)
  })
  it('reads a worked ticket as ready to claim, with every retry left', () => {
    const t = { state: 'ready', lane: 'claude', lanes: ['claude'], attempts: 4, basis: { moveLogged: { attempt: 4 } } }
    expect(causeOf(t)).toBe('ready')
    expect(ticketBoundary(t).evidence).toMatchObject({ attempts: 4, idleClaims: 0, retriesRemaining: MAX_ATTEMPTS })
  })
  it('still knows a ticket the old rule held, so a steer clears it', () => {
    expect(stoppedByLimit({ state: 'held', attempts: 3, basis: {}, result: 'auto-held: claimed 3 times and released without a result (last: x). Lift the hold or steer it from the board.' })).toBe(true)
    expect(stoppedByLimit({ state: 'held', attempts: 3, basis: { moveLogged: { attempt: 3 } }, result: 'auto-held: x' })).toBe(true)
    expect(stoppedByLimit({ state: 'ready', attempts: 3, basis: { moveLogged: { attempt: 3 } }, result: null })).toBe(false)
  })
})

const URL_PG = process.env.WORK_LOOP_TEST_DATABASE_URL
const pg = URL_PG ? describe : describe.skip

// The real SQL, on a real PostgreSQL: the claim, the mark, the release and the sweep.
pg('a ticket worked in rounds, on PostgreSQL', () => {
  const schema = `rounds_${randomUUID().replace(/-/g, '').slice(0, 10)}`
  const url = new URL(URL_PG ?? 'postgresql://localhost/none')
  url.searchParams.set('schema', schema)
  const admin = new PrismaClient({ datasources: { db: { url: URL_PG ?? 'postgresql://localhost/none' } } })
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } })
  const MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp']
  let now = new Date('2026-12-30T16:00:00Z')
  const later = (minutes: number) => (now = new Date(now.getTime() + minutes * 60_000))
  const read = (id = 't') => db.workTicket.findUniqueOrThrow({ where: { id } })
  const claim = async () => { const t = await claimTicket(db, 'claude', `claude:chat-${randomUUID()}`, now, 't'); expect(t, 'the ticket could not be claimed').not.toBeNull(); return t! }

  beforeAll(async () => {
    vi.stubEnv('CLAUDE_ROUTINE_TOKEN', '')
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
    await db.$executeRawUnsafe(`CREATE TABLE "${schema}"."work_tickets" ("id" TEXT PRIMARY KEY, "source_key" TEXT NOT NULL UNIQUE, "title" TEXT NOT NULL, "brief" TEXT NOT NULL,
      "basis" JSONB NOT NULL, "lanes" TEXT[], "lane" TEXT NOT NULL, "state" TEXT NOT NULL DEFAULT 'ready', "claimed_by" TEXT, "lease_until" TIMESTAMP(3),
      "attempts" INTEGER NOT NULL DEFAULT 0, "result" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL, "done_at" TIMESTAMP(3))`)
    await db.$executeRawUnsafe(`CREATE TABLE "${schema}"."work_lanes" ("lane" TEXT PRIMARY KEY, "dry" BOOLEAN NOT NULL DEFAULT false, "dry_until" TIMESTAMP(3), "note" TEXT, "updated_at" TIMESTAMP(3) NOT NULL)`)
  }, 30_000)
  beforeEach(async () => {
    now = new Date('2026-12-30T16:00:00Z')
    await db.workTicket.deleteMany({})
    await db.workTicket.create({ data: { id: 't', sourceKey: 'chat:t', title: 'A ticket', brief: 'repo: a/b', basis: { rows: [], contract: { done: 'x' } }, lanes: ['claude'], lane: 'claude' } })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await db.$disconnect()
    if (URL_PG) await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await admin.$disconnect()
  }, 30_000)

  it('goes through all five moves in five claims and is never held', async () => {
    for (const [i, move] of MOVES.entries()) {
      expect((await claim()).attempts).toBe(i + 1)
      expect(await markMoveLogged(db, 't', move, now)).toBe(true)
      expect(await moveTicket(db, 't', 'claude', 'release', `${move} logged; his read comes next`, now)).toMatchObject({ ok: true, ticket: { state: 'ready' } })
      later(5)
    }
    const t = await read()
    expect(t).toMatchObject({ state: 'ready', attempts: 5 })
    expect(t.basis).toMatchObject({ contract: { done: 'x' }, moveLogged: { move: 'showUp', attempt: 5 } })
  })

  it('is not held when he takes longer than the lease to answer: a lapsed claim that logged its move goes back to ready', async () => {
    for (const move of MOVES) {
      await claim()
      await markMoveLogged(db, 't', move, now)
      later(7 * 60)
      await returnLapsed(db, now)
      expect(await read()).toMatchObject({ state: 'ready', claimedBy: null })
    }
    expect((await read()).attempts).toBe(5)
  })

  it('still stops three claims in a row that log nothing, by release', async () => {
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      await claim()
      expect(await moveTicket(db, 't', 'claude', 'release', 'could not start', now)).toMatchObject({ ok: true, ticket: { state: i < MAX_ATTEMPTS ? 'ready' : 'held' } })
    }
    expect((await read()).result).toMatch(/^auto-held: claimed 3 times and released with no move logged \(last: could not start\)/)
  })

  it('still stops three claims in a row that log nothing, by lapse', async () => {
    for (let i = 1; i <= MAX_ATTEMPTS; i++) { await claim(); later(7 * 60); await returnLapsed(db, now) }
    expect(await read()).toMatchObject({ state: 'held', attempts: 3 })
  })

  it('counts from the last logged move, so a ticket that stops being worked is stopped too', async () => {
    await claim(); await markMoveLogged(db, 't', 'wakeUp', now); await moveTicket(db, 't', 'claude', 'release', 'Wake Up logged', now)
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      expect((await read()).state).toBe('ready')
      await claim(); await moveTicket(db, 't', 'claude', 'release', 'nothing', now)
    }
    expect(await read()).toMatchObject({ state: 'held', attempts: 4 })
  })

  it('drops the old mark at the first claim after a reset, so three idle claims are three again', async () => {
    for (let i = 0; i < 3; i++) { await claim(); await markMoveLogged(db, 't', 'wakeUp', now); await moveTicket(db, 't', 'claude', 'release', 'x', now) }
    await db.workTicket.update({ where: { id: 't' }, data: { attempts: 0 } })
    for (let i = 1; i <= MAX_ATTEMPTS; i++) { await claim(); await moveTicket(db, 't', 'claude', 'release', 'nothing', now) }
    const t = await read()
    expect(t).toMatchObject({ state: 'held', attempts: 3 })
    expect(t.basis).not.toHaveProperty('moveLogged')
  })

  it('lifts a ticket the old rule held, and it is then worked to the end', async () => {
    await db.workTicket.update({ where: { id: 't' }, data: { state: 'held', attempts: 3, result: 'auto-held: claimed 3 times and released without a result (last: Open Up logged). Lift the hold or steer it from the board.' } })
    expect(await steerTicket(db, 't', 'claude', 'council', now)).toMatchObject({ ok: true, recovery: { cause: 'circuit-breaker' }, ticket: { state: 'ready', attempts: 0, result: null } })
    for (const move of MOVES) { await claim(); await markMoveLogged(db, 't', move, now); await moveTicket(db, 't', 'claude', 'release', 'x', now) }
    expect((await read()).state).toBe('ready')
  })

  it('leaves a ticket nobody has claimed unmarked', async () => {
    expect(await markMoveLogged(db, 't', 'wakeUp', now)).toBe(false)
  })
})
