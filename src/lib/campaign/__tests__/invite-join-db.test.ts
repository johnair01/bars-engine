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
import { createCharacter } from '@/actions/conclave'
import { acceptGoldenPathInvitation } from '@/actions/invitations'
import { submitSuperpowerIntake } from '@/actions/superpower-intake'
import { helperLinkState, resolveCouncilAccess, revokeCouncilInvite, acceptCouncilInviteForPlayer } from '@/lib/council/access'
import { inviteLinkAs } from '../open'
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
  const helperLink = async (role = 'contributor', name = `${randomUUID().slice(0, 6)} ${run}`) => {
    const r = await inviteLinkAs('test-admin', { campaignId, helper: { name, role } })
    if ('error' in r) throw new Error(r.error)
    return r
  }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes members: a local database only')
    process.env.BOARD_OWNER_PLAYER_ID = 'test-admin'
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    instanceId = (await db.instance.create({ data: { slug: id('inst'), name: run, domainType: 'test' } as never })).id
    campaignId = (await db.campaign.create({ data: { slug: id('camp'), name: run, status: 'LIVE', instanceId, createdById: 'test-admin' } })).id
    const invite = await db.invite.create({ data: { token: id('account'), maxUses: 9 } })
    for (const p of ['ann', 'ben', 'cat']) await db.player.create({ data: { id: id(p), name: p, contactType: 'email', contactValue: `${id(p)}@example.com`, inviteId: invite.id } })
  })
  beforeEach(async () => {
    await db.councilMember.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.campaignMembership.deleteMany({ where: { campaignId, playerId: { endsWith: run } } })
    await db.instanceMembership.deleteMany({ where: { instanceId, playerId: { endsWith: run } } })
  })
  afterAll(async () => {
    await db.councilMember.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.councilInvite.deleteMany({ where: { email: { endsWith: run } } })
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

  it.each([['the join page', form], ['the token action', joinByToken]] as const)('makes one person a member and a contributor through one helper link, by %s', async (_n, join) => {
    const { token } = await helperLink()
    expect(await helperLinkState(token, id('ann'))).toEqual({ role: 'contributor', state: 'open' })
    as('ann'); expect(await join(token)).toMatchObject({ success: true, alreadyMember: false })
    expect(await playerCampaignRefs(id('ann'))).toEqual([campaignId, id('camp')])
    expect(await resolveCouncilAccess(id('ann'))).toMatchObject({ kind: 'member', role: 'contributor', lanes: [], permissions: [], campaigns: [campaignId, id('camp')] })
    expect(await helperLinkState(token, id('ann'))).toEqual({ role: 'contributor', state: 'mine' })
    as('ben'); expect(await join(token)).toHaveProperty('error')
    expect(await playerCampaignRefs(id('ben'))).toEqual([])
    expect(await resolveCouncilAccess(id('ben'))).toBeNull()
    expect(await helperLinkState(token, id('ben'))).toEqual({ role: 'contributor', state: 'spent' })
  })

  it('lets one of two people in when both press at once', async () => {
    const { token } = await helperLink()
    const { joinThroughInvite } = await import('../invite-join')
    const invite = await db.invite.findUniqueOrThrow({ where: { token } })
    const both = await Promise.allSettled(['ann', 'ben'].map((p) => db.$transaction((tx) => joinThroughInvite(tx, { playerId: id(p), campaignId, instanceId, invite }))))
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await db.councilMember.count({ where: { playerId: { endsWith: run } } })).toBe(1)
    expect(await db.campaignMembership.count({ where: { campaignId } })).toBe(1)
  })

  it('gives no Council role through an ordinary campaign link', async () => {
    const { token } = await link()
    expect(await helperLinkState(token, id('ann'))).toBeNull()
    as('ann'); expect(await form(token)).toMatchObject({ success: true })
    expect(await resolveCouncilAccess(id('ann'))).toBeNull()
  })

  it('gives the role to someone already in the campaign, and never lowers one', async () => {
    as('cat'); await form((await link()).token)
    as('cat'); expect(await form((await helperLink('observer')).token)).toMatchObject({ success: true })
    expect(await resolveCouncilAccess(id('cat'))).toMatchObject({ role: 'observer' })
    as('cat'); await form((await helperLink()).token)
    expect(await resolveCouncilAccess(id('cat'))).toMatchObject({ role: 'contributor' })
    as('cat'); await form((await helperLink('observer')).token)
    expect(await resolveCouncilAccess(id('cat'))).toMatchObject({ role: 'contributor' })
  })

  it('writes nothing for a revoked, expired or forged link', async () => {
    const council = async (token: string) => (await db.invite.findUniqueOrThrow({ where: { token } })).invitationTargetId!
    const revoked = await helperLink(), expired = await helperLink(), real = await helperLink()
    expect(await revokeCouncilInvite('test-admin', await council(revoked.token))).toEqual({ ok: true })
    await db.councilInvite.update({ where: { id: await council(expired.token) }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await db.invite.create({ data: { token: id('forged'), campaignId, instanceId, maxUses: 1, invitationTargetType: 'council_invite', invitationTargetId: await council(real.token) } })
    for (const token of [revoked.token, expired.token, id('forged')]) {
      expect(await helperLinkState(token)).toMatchObject({ state: 'spent' })
      as('ann'); expect(await form(token)).toHaveProperty('error')
    }
    expect(await playerCampaignRefs(id('ann'))).toEqual([])
    expect(await resolveCouncilAccess(id('ann'))).toBeNull()
    expect(await helperLinkState(real.token)).toMatchObject({ state: 'open' })
  })

  it('stays unused when the owner opens it, and cannot be accepted by an address', async () => {
    const { token } = await helperLink('contributor', `dana ${run}`)
    h.player = 'test-admin'; expect(await form(token)).toMatchObject({ error: expect.stringContaining('still unused') })
    expect(await acceptCouncilInviteForPlayer(id('ben'), `dana ${run}`, { emailVerified: true })).toBe(false)
    expect(await helperLinkState(token)).toMatchObject({ state: 'open' })
  })

  it('cannot be half-spent through the older sign-up and accept paths', async () => {
    const { token, inviteId } = await helperLink()
    const f = new FormData()
    const email = `old-${run}@example.com`
    f.set('token', token)
    f.set('identity', JSON.stringify({ name: 'Old Door', pronouns: 'they/them', contact: email, password: 'password1' }))
    for (const k of ['nationId', 'playbookId']) f.set(k, 'x')
    expect(await createCharacter(null, f)).toMatchObject({ error: expect.stringContaining('campaign page') })
    as('ann')
    expect(await acceptGoldenPathInvitation(inviteId, id('ann'))).toMatchObject({ error: expect.stringContaining('campaign page') })
    expect(await db.invite.findUnique({ where: { token } })).toMatchObject({ uses: 0, status: 'active' })
    expect(await db.account.findUnique({ where: { email } })).toBeNull()
  })

  it('is made only by a Council manager, for one named person, without the steward role', async () => {
    const ask = (who: string, helper: Record<string, unknown>) => inviteLinkAs(who, { campaignId, helper })
    await helperLink('observer', `eve ${run}`)
    for (const [who, helper] of [
      [id('ann'), { name: `x ${run}`, role: 'observer' }], ['test-admin', { name: '', role: 'observer' }],
      ['test-admin', { name: 'a@b.co', role: 'observer' }], ['test-admin', { name: `x ${run}`, role: 'steward' }],
      ['test-admin', { name: `Eve ${run}`, role: 'observer' }],
    ] as const) expect(await ask(who, helper), JSON.stringify(helper)).toHaveProperty('error')
    process.env.BOARD_OWNER_PLAYER_ID = 'someone-else'
    expect(await ask('test-admin', { name: `x ${run}`, role: 'observer' })).toHaveProperty('error')
    process.env.BOARD_OWNER_PLAYER_ID = 'test-admin'
  })
})
