/** No agent can claim a helper's note, on a real local database. Needs HELPER_NOTE_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.HELPER_NOTE_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))

import { claimTicket } from '@/lib/work/queue-admit'
import { postFeedback } from '../note'

describe.skipIf(!PG)('a helper’s note on a real local database', () => {
  const player = `p-${randomUUID().slice(0, 8)}`
  let db: PrismaClient
  beforeAll(() => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes tickets: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
  })
  afterAll(async () => { await db.workTicket.deleteMany({ where: { sourceKey: { contains: player } } }); await db.$disconnect() })

  it('rests held, cannot be claimed by id, and is stored once', async () => {
    const send = () => postFeedback({ note: 'The door will not open', surface: 'play', pageUrl: 'https://x.test/play', at: '2026-12-29T12:00:00.000Z' },
      { via: 'oauth', playerId: player, clientId: 'browser-session' }, undefined, player)
    const r = await send()
    if (!r.ok) throw new Error(r.error)
    expect(r.ticket).toMatchObject({ state: 'held', created: true })
    expect((await send()) as object).toMatchObject({ ticket: { id: r.ticket.id, created: false } })
    expect(await claimTicket(db, r.ticket.lane, 'agent', new Date(), r.ticket.id)).toBeNull()
    // The same ticket, once the hold is lifted, is claimable: the refusal above was the hold.
    const before = await db.workTicket.findUniqueOrThrow({ where: { id: r.ticket.id } })
    expect(before).toMatchObject({ state: 'held', claimedBy: null, attempts: 0 })
    await db.workTicket.update({ where: { id: r.ticket.id }, data: { state: 'ready' } })
    expect(await claimTicket(db, r.ticket.lane, 'agent', new Date(), r.ticket.id)).toMatchObject({ id: r.ticket.id })
  })
})
