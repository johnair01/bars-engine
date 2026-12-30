/** Finished journeys, the quest wizard, the gameboard and the story premise, for a campaign that shares its instance while
 * another instance is active. A real local database: SHARED_INSTANCE_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.SHARED_INSTANCE_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown, player: null as unknown, active: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: (h.player as { id: string }).id }) }) }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => h.player }))
vi.mock('@/actions/instance', () => ({ getActiveInstance: async () => h.active }))

import { createQuestFromWizard } from '@/actions/create-bar'
import { completeSpokeSession } from '@/actions/campaign-deck'
import { getGmFaceMoveAvailabilityForCampaign, getSpokeLandingContext } from '@/actions/campaign-portals'
import { getOrCreateGameboardSlots, replaceSlotWithDraw } from '@/actions/gameboard'
import { saveNarrativeKernel } from '@/app/admin/campaign/[ref]/author/actions'
import { resolveCampaignInstanceForRef } from '@/lib/campaign-instance-resolve'

describe.skipIf(!PG)('a campaign in a shared instance, with another instance active', () => {
  const run = randomUUID().slice(0, 8)
  const id = (n: string) => `${n}-${run}`
  const [one, two, draft] = [id('one'), id('two'), id('draft')]
  const cycles = { GATHERING_RESOURCES: { playedQuestIds: ['kept'], cycleId: 'kept' } }
  let db: PrismaClient, shared: string, other: string
  const instance = (n: string) => db.instance.findUniqueOrThrow({ where: { id: n } })
  const as = (key: string) => { h.player = { id: id('p'), name: 'p', roles: [{ role: { key } }] } }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes campaigns: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: id('t'), maxUses: 9 } })
    await db.player.create({ data: { id: id('p'), name: 'p', contactType: 'email', contactValue: `${id('p')}@example.com`, inviteId: invite.id, nationId: (await db.nation.findFirstOrThrow()).id, archetypeId: (await db.archetype.findFirstOrThrow()).id } })
    as('admin')
    const make = (n: string, more: object) => db.instance.create({ data: { slug: id(n), name: id(n), domainType: 'test', ...more } as never })
    shared = (await make('place', { kotterStage: 1, allyshipDomain: 'GATHERING_RESOURCES', domainDeckCycles: cycles, narrativeKernel: 'place premise', targetDescription: 'place goal' })).id
    h.active = await make('active', { campaignRef: id('active'), kotterStage: 4, narrativeKernel: 'active premise' })
    other = (h.active as { id: string }).id
    for (const [slug, status] of [[one, 'APPROVED'], [two, 'LIVE'], [draft, 'DRAFT']] as const)
      await db.campaign.create({ data: { id: `id-${slug}`, slug, name: `Name ${slug}`, status, instanceId: shared, createdById: id('p'), campaignFlavorLayers: { scope: 'kept' } } })
    for (const ref of [one, two])
      await db.customBar.create({ data: { id: `q-${ref}`, creatorId: id('p'), title: ref, description: ref, type: 'quest', status: 'active', campaignRef: ref, kotterStage: 1, reward: 1 } as never })
  })
  afterAll(async () => {
    await db.gameboardSlot.deleteMany({ where: { instanceId: { in: [shared, other] } } })
    await db.campaignPeriod.deleteMany({ where: { campaignRef: { endsWith: run } } })
    await db.playerQuest.deleteMany({ where: { playerId: id('p') } })
    await db.vibulonEvent.deleteMany({ where: { playerId: id('p') } })
    await db.customBar.deleteMany({ where: { creatorId: id('p') } })
    await db.instance.deleteMany({ where: { id: { in: [shared, other] } } })
    await db.player.deleteMany({ where: { id: id('p') } })
    await db.invite.deleteMany({ where: { token: id('t') } })
    await db.$disconnect()
  })

  it('files the quest of a finished journey under the campaign, and none for an unknown one', async () => {
    const finish = async (ref: string) => {
      const period = await db.campaignPeriod.create({ data: { campaignRef: ref, periodNumber: 1, portals: { create: { campaignRef: ref, slotIndex: 0, hexagramId: 5 } } }, include: { portals: true } })
      const s = await db.spokeSession.create({ data: { portalId: period.portals[0].id, playerId: id('p'), campaignRef: ref } })
      const r = await completeSpokeSession({ sessionId: s.id, outcome: { moveType: 'wakeUp', gmFace: 'shaman', barSeedIds: [], gmFaceMoveId: 'K1_shaman' } } as never)
      expect(r).toMatchObject({ success: true })
      return (await db.customBar.findMany({ where: { creatorId: id('p'), completionEffects: { contains: s.id } } })).map((q) => q.campaignRef)
    }
    expect(await finish(one)).toEqual([one])
    expect(await finish(id('typo'))).toEqual([])
  })

  it('gives the quest wizard the campaign, by slug or id, and names no draft', async () => {
    for (const ref of [one, `id-${one}`]) {
      expect(await getGmFaceMoveAvailabilityForCampaign(ref)).toMatchObject({ campaignRefResolved: one, kotterStage: 1 })
      expect(await getSpokeLandingContext(ref, 0)).toMatchObject({ campaignRefResolved: one, campaignName: `Name ${one}` })
    }
    expect(await getSpokeLandingContext(draft, 0)).toMatchObject({ campaignRefResolved: draft, campaignName: id('place') })
    expect(await getGmFaceMoveAvailabilityForCampaign(id('typo'))).toMatchObject({ campaignRefResolved: id('typo') })
  })

  it('files the quest the wizard makes under that campaign', async () => {
    const context = await getGmFaceMoveAvailabilityForCampaign(`id-${one}`)
    if ('error' in context) throw new Error(context.error)
    const title = id('wizard')
    const r = await createQuestFromWizard({ title, description: 'd', category: 'custom', visibility: 'private', moveType: 'wakeUp', allyshipDomain: 'GATHERING_RESOURCES', inputs: [], campaignRef: context.campaignRefResolved, gmFaceMoveId: 'K1_shaman' })
    expect(r).not.toHaveProperty('error')
    expect(await db.customBar.findFirstOrThrow({ where: { title } })).toMatchObject({ campaignRef: one, kotterStage: 1 })
  })

  it("deals each campaign its own board and leaves the shared deck's cycle alone", async () => {
    for (const [asked, ref] of [[`id-${one}`, one], [two, two]]) {
      const board = await getOrCreateGameboardSlots(asked)
      if ('error' in board) throw new Error(board.error)
      expect(board).toMatchObject({ campaignRef: ref, period: 1 })
      expect(board.slots).toHaveLength(8)
      expect(board.slots.every((s) => s.instanceId === shared && s.campaignRef === ref)).toBe(true)
      const dealt = board.slots.filter((s) => s.questId)
      expect(dealt.length).toBeGreaterThan(0)
      const theirs = await db.customBar.findMany({ where: { id: { in: dealt.map((s) => s.questId!) } } })
      expect(theirs.every((q) => q.campaignRef === ref)).toBe(true)
      expect(await replaceSlotWithDraw(dealt[0].id)).toMatchObject({ success: true })
    }
    expect((await instance(shared)).domainDeckCycles).toEqual(cycles)
    expect(await getOrCreateGameboardSlots(id('typo'))).toHaveProperty('error')
    expect(await db.gameboardSlot.count({ where: { instanceId: other } })).toBe(0)
  })

  it("saves a premise on the campaign's own row, for an admin only", async () => {
    expect(await saveNarrativeKernel(`id-${one}`, ' its premise ')).toEqual({ ok: true })
    expect((await resolveCampaignInstanceForRef(one))?.narrativeKernel).toBe('its premise')
    expect((await resolveCampaignInstanceForRef(two))?.narrativeKernel).toBeNull()
    expect((await db.campaign.findUniqueOrThrow({ where: { slug: one } })).campaignFlavorLayers).toMatchObject({ scope: 'kept' })
    expect((await instance(shared)).narrativeKernel).toBe('place premise')
    expect((await instance(other)).narrativeKernel).toBe('active premise')
    expect(await saveNarrativeKernel(id('typo'), 'x')).toHaveProperty('error')
    as('player')
    expect(await saveNarrativeKernel(one, 'x')).toEqual({ error: 'Admin role required' })
    as('admin')
  })

  it('an instance that is the campaign keeps its premise on the instance', async () => {
    expect(await saveNarrativeKernel(id('active'), 'new')).toEqual({ ok: true })
    expect((await instance(other)).narrativeKernel).toBe('new')
  })
})
