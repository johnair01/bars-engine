/** Choosing and proposing a goal, on a real local database. Needs TICKET_GOAL_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.TICKET_GOAL_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))

import { pitchGoal } from '@/lib/lenses/pitch-goal'
import { postChatTicket } from '../chat-ticket'

describe.skipIf(!PG)('a ticket\'s goal on a real local database', () => {
  const run = randomUUID().slice(0, 8), owner = `owner-${run}`
  let db: PrismaClient, year: string, lensId: string
  const post = (title: string, over: Record<string, unknown>) => postChatTicket(db, { title: `${title} ${run}`, brief: 'b', done: 'd', by: 'w', ...over }, [owner])
  const goalOf = async (id: string) => ((await db.workTicket.findUniqueOrThrow({ where: { id } })).basis as { contract: { goal: string } }).contract.goal

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes goals: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: `goal-${run}` } })
    await db.player.create({ data: { id: owner, name: owner, contactType: 'email', contactValue: `${owner}@example.com`, inviteId: invite.id } })
    lensId = (await db.lens.create({ data: { playerId: owner, type: 'yearly', title: 't', periodKey: String(new Date().getFullYear()) } })).id
    year = (await db.lensGoal.create({ data: { playerId: owner, lensId, domain: 'allyship', cadence: 'year', title: 'A year goal' } })).id
  })
  afterAll(async () => {
    await db.workTicket.deleteMany({ where: { title: { endsWith: run } } })
    await db.lensGoal.deleteMany({ where: { playerId: owner } })
    await db.lens.deleteMany({ where: { playerId: owner } })
    await db.player.delete({ where: { id: owner } })
    await db.invite.deleteMany({ where: { token: `goal-${run}` } })
    await db.$disconnect()
  })

  const newGoal = { title: 'Three people help build the game', why: 'no open goal names helpers' }
  it('files under a goal it proposes, one step below the goal above it, as a draft he has yet to keep', async () => {
    const r = await post('one', { ruling: 'r', source: 's', newGoal: { ...newGoal, under: year } })
    if (!r.ok) throw new Error(r.error)
    expect(r.goal).toMatchObject({ title: newGoal.title, proposed: true })
    expect(await goalOf(r.id)).toBe(r.goal.id)
    expect(await db.lensGoal.findUnique({ where: { id: r.goal.id } })).toMatchObject({ status: 'draft', cadence: 'quarter', domain: 'allyship', parentGoalId: year, description: 'Proposed by w: no open goal names helpers' })
    // Proposed again, it is the same goal. Another ticket is offered it.
    const again = await post('two', { ruling: 'r', source: 's', newGoal: { ...newGoal, under: year } })
    expect(again).toMatchObject({ ok: true, goal: { id: r.goal.id, proposed: true } })
    const asked = await post('three', { ruling: 'r', source: 's' })
    expect(!asked.ok && asked.remedy?.options.find(o => o.goal === r.goal.id)?.why).toContain('proposed, not yet kept')
    // Found work keeps its source's goal, or takes the closer one the worker names.
    expect(await post('found', { from: r.id })).toMatchObject({ ok: true, goal: { id: r.goal.id, title: newGoal.title } })
    expect(await post('closer', { from: r.id, goal: year })).toMatchObject({ ok: true, goal: { id: year, title: 'A year goal' } })
    // He keeps it: the same goal turns active.
    expect(await pitchGoal(db, { playerId: owner, lensId, status: 'active' }, { title: newGoal.title, domain: 'allyship', parentId: year })).toMatchObject({ id: r.goal.id, status: 'kept' })
    expect(await post('kept', { ruling: 'r', source: 's', newGoal: { ...newGoal, under: year } })).toMatchObject({ ok: true, goal: { id: r.goal.id } })
    expect(await db.lensGoal.count({ where: { playerId: owner } })).toBe(2)
  })
})
