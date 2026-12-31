/** The campaign gameboard is retired: its quests finish anywhere, and the stage talisman is still
 * earned. A real local database: SHARED_INSTANCE_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.SHARED_INSTANCE_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => {
  const db = new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] })
  return { db, dbBase: db }
})
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`) } }))
vi.mock('@/actions/instance', () => ({ getActiveInstance: async () => null }))

import { completeQuestForPlayer } from '@/actions/quest-engine'
import RetiredGameboardPage from '@/app/campaign/board/page'

describe('the old board address', () => {
  const visit = (ref?: string | string[]) => RetiredGameboardPage({ searchParams: Promise.resolve({ ref }) })
  it("lands on the same campaign's hub", async () => {
    await expect(visit('a b')).rejects.toThrow('redirect:/campaign/hub?ref=a%20b')
    await expect(visit(['one', 'two'])).rejects.toThrow('redirect:/campaign/hub?ref=one')
    await expect(visit()).rejects.toThrow('redirect:/campaign/hub?ref=bruised-banana')
  })
})

describe.skipIf(!PG)('campaign quests without the board', () => {
  const run = randomUUID().slice(0, 8)
  const id = (n: string) => `${n}-${run}`
  const ref = id('camp')
  let db: PrismaClient, instanceId: string
  const quest = (n: string, more: object = {}) =>
    db.customBar.create({ data: { id: id(n), creatorId: id('maker'), title: n, description: n, type: 'quest', status: 'active', reward: 1, ...more } as never })
  const talismans = () => db.blessedObjectEarned.findMany({ where: { playerId: id('p'), source: 'stage_talisman' } })

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes players: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: id('t'), maxUses: 9 } })
    for (const n of ['p', 'maker'])
      await db.player.create({ data: { id: id(n), name: n, contactType: 'email', contactValue: `${id(n)}@example.com`, inviteId: invite.id } })
    instanceId = (await db.instance.create({ data: { slug: ref, name: ref, campaignRef: ref, domainType: 'test', kotterStage: 3 } as never })).id
    await quest('threaded'); await quest('tagged', { campaignRef: ref }); await quest('plain')
    const adventure = await db.adventure.create({ data: { slug: id('adv'), title: 'a', campaignRef: ref } as never })
    await db.questThread.create({ data: { id: id('thread'), title: 't', adventureId: adventure.id, quests: { create: { questId: id('threaded'), position: 1 } } } as never })
  })
  afterAll(async () => {
    const players = { in: [id('p'), id('maker')] }
    await db.blessedObjectEarned.deleteMany({ where: { playerId: players } })
    await db.playerQuest.deleteMany({ where: { playerId: players } })
    await db.vibulonEvent.deleteMany({ where: { playerId: players } })
    await db.vibulonMark.deleteMany({ where: { playerId: players } })
    await db.vibulon.deleteMany({ where: { ownerId: players } })
    await db.questThread.deleteMany({ where: { id: id('thread') } })
    await db.adventure.deleteMany({ where: { slug: id('adv') } })
    await db.customBar.deleteMany({ where: { creatorId: players } })
    await db.instance.deleteMany({ where: { id: instanceId } })
    await db.player.deleteMany({ where: { id: players } })
    await db.invite.deleteMany({ where: { token: id('t') } })
    await db.$disconnect()
  })

  const finish = async (n: string) => {
    await db.playerQuest.create({ data: { playerId: id('p'), questId: id(n), status: 'assigned' } })
    const r = await completeQuestForPlayer(id('p'), id(n), {}, { source: 'dashboard' }, { skipRevalidate: true })
    expect(r).not.toHaveProperty('error')
    expect(await db.playerQuest.findFirstOrThrow({ where: { playerId: id('p'), questId: id(n) } })).toMatchObject({ status: 'completed' })
  }

  it("a campaign's quest finishes away from the board, and earns its stage talisman once", async () => {
    await finish('plain')
    expect(await talismans()).toEqual([])
    await finish('threaded')
    expect(await talismans()).toMatchObject([{ instanceId, kotterStage: 3, questId: id('threaded') }])
    await finish('tagged')
    expect(await talismans()).toHaveLength(1)
  })
})
