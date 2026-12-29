/** A campaign invite works from link to membership, on a real local database. Needs CAMPAIGN_INVITE_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.CAMPAIGN_INVITE_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown, player: '' }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => ({ id: h.player }) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: h.player }) }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { generateCampaignInviteLink } from '@/actions/campaign-crud'
import { joinCampaign as joinByToken } from '@/actions/campaign-join'
import { submitSuperpowerIntake } from '@/actions/superpower-intake'
import { joinCampaign as joinByForm } from '@/app/campaign/[ref]/join/actions'
import { playerCampaignRefs } from '../player-campaigns'

describe.skipIf(!PG)('a campaign invite on a real local database', () => {
  const run = randomUUID().slice(0, 8)
  const id = (n: string) => `${n}-${run}`
  let db: PrismaClient, instanceId: string, campaignId: string
  const form = (token: string | null) => {
    const f = new FormData()
    f.set('campaignId', campaignId); f.set('campaignSlug', id('camp')); if (token) f.set('inviteToken', token)
    return joinByForm(null, f)
  }
  const link = async (maxUses?: number) => {
    h.player = 'test-admin'
    const r = await generateCampaignInviteLink({ campaignId, maxUses })
    if ('error' in r) throw new Error(r.error)
    return r
  }
  const as = (p: string) => { h.player = id(p) }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes members: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    instanceId = (await db.instance.create({ data: { slug: id('inst'), name: run, domainType: 'test' } as never })).id
    campaignId = (await db.campaign.create({ data: { slug: id('camp'), name: run, status: 'LIVE', instanceId, createdById: 'test-admin' } })).id
    const invite = await db.invite.create({ data: { token: id('account'), maxUses: 9 } })
    for (const p of ['ann', 'ben', 'cat']) await db.player.create({ data: { id: id(p), name: p, contactType: 'email', contactValue: `${id(p)}@example.com`, inviteId: invite.id } })
  })
  beforeEach(async () => {
    await db.campaignMembership.deleteMany({ where: { campaignId, playerId: { endsWith: run } } })
    await db.instanceMembership.deleteMany({ where: { instanceId, playerId: { endsWith: run } } })
  })
  afterAll(async () => {
    await db.player.deleteMany({ where: { id: { endsWith: run } } })
    await db.invite.deleteMany({ where: { OR: [{ campaignId }, { token: { endsWith: run } }] } })
    await db.instance.delete({ where: { id: instanceId } })
    await db.$disconnect()
  })

  it.each([['the join page', form], ['the token action', joinByToken]] as const)('lets several people in through one unlimited link, by %s', async (_n, join) => {
    const { inviteUrl, token } = await link()
    expect(new URL(inviteUrl, 'https://x.test').pathname).toBe(`/campaign/${id('camp')}/join`)
    for (const p of ['ann', 'ben']) {
      as(p)
      expect(await join(token)).toMatchObject({ success: true, alreadyMember: false })
      expect(await playerCampaignRefs(id(p))).toEqual([campaignId, id('camp')])
    }
    expect(await join(token)).toMatchObject({ success: true, alreadyMember: true })
    expect(await db.invite.findUnique({ where: { token } })).toMatchObject({ uses: 2, status: 'active' })
  })

  it('gives the last place of a limited link to one person', async () => {
    const { token } = await link(1)
    as('ann'); expect(await form(token)).toMatchObject({ success: true })
    as('ben'); expect(await form(token)).toHaveProperty('error')
    expect(await playerCampaignRefs(id('ben'))).toEqual([])
    expect(await db.invite.findUnique({ where: { token } })).toMatchObject({ uses: 1, status: 'used' })
  })

  it('adds someone already in the instance to the campaign', async () => {
    await db.instanceMembership.create({ data: { instanceId, playerId: id('cat') } })
    const { token } = await link()
    as('cat'); expect(await form(token)).toMatchObject({ success: true, alreadyMember: false })
    expect(await playerCampaignRefs(id('cat'))).toHaveLength(2)
  })

  it('opens no campaign board without an invite made for that campaign', async () => {
    await db.invite.create({ data: { token: id('sitewide'), maxUses: 1000 } })
    for (const [p, token] of [['ann', null], ['ben', id('sitewide')]] as const) {
      as(p); expect(await form(token)).toMatchObject({ success: true })
      expect(await db.instanceMembership.count({ where: { instanceId, playerId: id(p) } })).toBe(1)
      expect(await playerCampaignRefs(id(p))).toEqual([])
    }
  })

  it('keeps a quiz result without letting its taker in, then lets them in by invite', async () => {
    as('ann')
    const quiz = () => submitSuperpowerIntake({ answers: [{ itemId: 'any', optionId: 'any' }], campaignRef: id('camp') })
    expect(await quiz()).toMatchObject({ ok: true, persisted: true })
    expect(await form(null)).toMatchObject({ success: true })
    expect(await playerCampaignRefs(id('ann'))).toEqual([])
    // Holding only the quiz result, with no instance membership: the invite still writes both.
    await db.instanceMembership.deleteMany({ where: { instanceId, playerId: id('ann') } })
    const { inviteUrl, token } = await link()
    expect(inviteUrl).toMatch(/^https?:\/\//)
    as('ann'); expect(await form(token)).toMatchObject({ success: true, alreadyMember: false })
    expect(await db.instanceMembership.count({ where: { instanceId, playerId: id('ann') } })).toBe(1)
    expect(await playerCampaignRefs(id('ann'))).toEqual([campaignId, id('camp')])
    expect(await quiz()).toMatchObject({ persisted: true })
    expect(await playerCampaignRefs(id('ann'))).toHaveLength(2)
    expect(await form(token)).toMatchObject({ alreadyMember: true })
  })
})
