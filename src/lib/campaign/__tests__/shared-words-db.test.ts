/**
 * Two people tend one campaign, on a real local database: each reads what the other shared, neither reads the other's
 * private answers, and someone who has not joined reads neither. Needs SHARED_WORDS_TEST_DATABASE_URL, from
 * `scripts/local/dev.sh env`.
 */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.SHARED_WORDS_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown, player: '' }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => (h.player ? { id: h.player } : null) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (h.player ? { value: h.player } : undefined) }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { getCampaignHomeData } from '@/actions/campaign-home'
import { getMyContributions } from '@/actions/campaign-contributions'
import { shareWithCampaign, takeBackFromCampaign } from '@/actions/campaign-share'
import { playReadStored, playSayStored } from '@/lib/cultivation/chat/store'
import { readNativeCampaign } from '../native-campaign'
import { readShared, SHARE_MAX } from '../shared-words'

describe.skipIf(!PG)('two people tend one campaign, on a real local database', () => {
  const run = randomUUID().slice(0, 8)
  const id = (n: string) => `${n}-${run}`
  const slug = id('courage'), game = 'the-courage-to-be-disliked'
  let db: PrismaClient, instanceId: string, campaignId: string
  const home = async (p: string) => {
    h.player = id(p)
    const r = await getCampaignHomeData(slug)
    if ('error' in r) throw new Error(r.error)
    return r.data.words
  }
  const shared = async (p: string) => (await home(p))?.shared.map((s) => [s.by, s.words, s.mine])
  const share = (p: string, words: string, barId?: string) => { h.player = id(p); return shareWithCampaign({ slug, words, barId }) }
  const answer = async (p: string, words: string) => {
    let a = await playReadStored(db, id(p), game)
    for (const say of ['1', `1: ${words}`]) {
      if ('error' in a) throw new Error(a.error)
      a = await playSayStored(db, id(p), game, say, a.digest, { by: 'test' })
    }
    if ('error' in a || a.refused) throw new Error('the game refused the answer')
  }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes members: a local database only')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: id('account'), maxUses: 9 } })
    for (const p of ['maker', 'elliot', 'stranger']) {
      await db.player.create({ data: { id: id(p), name: p, contactType: 'email', contactValue: `${id(p)}@example.com`, inviteId: invite.id } })
    }
    instanceId = (await db.instance.create({ data: { slug: id('inst'), name: run, domainType: 'test' } as never })).id
    // The maker has no membership row of any kind, which is what createCampaign leaves for an admin.
    campaignId = (await db.campaign.create({ data: { slug, name: 'The Courage to Be Disliked', status: 'LIVE', instanceId, createdById: id('maker') } })).id
    await db.instanceMembership.create({ data: { instanceId, playerId: id('elliot') } })
    await db.campaignMembership.create({ data: { campaignId, playerId: id('elliot'), role: 'MEMBER', joinedAt: new Date() } })
    // In the same instance with a quiz result for this campaign, but never invited to it.
    await db.instanceMembership.create({ data: { instanceId, playerId: id('stranger') } })
    await db.campaignMembership.create({ data: { campaignId, playerId: id('stranger'), role: 'MEMBER', superpower: 'connector' } })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await db.contributionAnnotation.deleteMany({ where: { createdById: { endsWith: run } } })
    for (const t of [db.vibulonMark, db.vibulonEvent] as unknown as (typeof db.vibulonMark)[]) await t.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.vibulon.deleteMany({ where: { ownerId: { endsWith: run } } })
    await db.customBar.deleteMany({ where: { creatorId: { endsWith: run } } })
    await db.instance.delete({ where: { id: instanceId } })
    await db.player.deleteMany({ where: { id: { endsWith: run } } })
    await db.invite.deleteMany({ where: { token: { endsWith: run } } })
    await db.$disconnect()
  })

  it('shows each what the other shared, neither the other\'s private answers, and a third person nothing', async () => {
    await answer('maker', 'maker private answer')
    await answer('elliot', 'elliot private answer')
    expect(await share('maker', 'What I separate: my task and yours.')).toEqual({ ok: true })
    expect(await share('elliot', 'I tried it at dinner.')).toEqual({ ok: true })

    expect(await shared('maker')).toEqual([['elliot', 'I tried it at dinner.', false], ['maker', 'What I separate: my task and yours.', true]])
    expect(await shared('elliot')).toEqual([['elliot', 'I tried it at dinner.', true], ['maker', 'What I separate: my task and yours.', false]])
    for (const [reader, other] of [['maker', 'elliot'], ['elliot', 'maker']] as const) {
      expect(JSON.stringify(await home(reader))).not.toContain(`${other} private answer`)
      expect(JSON.stringify(await playReadStored(db, id(other), game))).toContain(`${other} private answer`)
      expect((await home(reader))?.own.filter((b) => b.id.startsWith('cult-'))).toEqual([])
      expect(JSON.stringify(await playReadStored(db, id(reader), game))).not.toContain(`${other} private answer`)
    }

    expect(await home('stranger')).toBeNull()
    expect(await share('stranger', 'let me in')).toHaveProperty('error')
    expect(await readShared(db, '', slug)).toBeNull()
  })

  it('shares the words that were on the screen, and no later edit or unshared BAR', async () => {
    const bar = await db.customBar.create({ data: { creatorId: id('elliot'), title: 'Dinner', description: 'draft one', type: 'bar', visibility: 'private' } })
    expect((await home('elliot'))?.own.map((b) => b.id)).toContain(bar.id)
    expect(JSON.stringify(await home('maker'))).not.toContain('draft one')
    expect(await share('elliot', 'draft one', bar.id)).toEqual({ ok: true })
    await db.customBar.update({ where: { id: bar.id }, data: { description: 'something I only wrote for me' } })
    expect((await shared('maker'))?.[0]).toEqual(['elliot', 'draft one', false])
    expect(JSON.stringify(await home('maker'))).not.toContain('something I only wrote for me')
    expect(await db.customBar.findUnique({ where: { id: bar.id } })).toMatchObject({ visibility: 'private', campaignRef: null })
    expect(await share('maker', 'mine now', bar.id)).toEqual({ error: 'You can only share your own BAR.' })
    await db.customBar.delete({ where: { id: bar.id } })
    expect(JSON.stringify(await home('maker'))).not.toContain('draft one')
  })

  it('lets only the person who shared take it back', async () => {
    const mine = (await home('elliot'))!.shared.find((s) => s.mine)!
    h.player = id('maker')
    expect(await takeBackFromCampaign({ slug, shareId: mine.id })).toHaveProperty('error')
    h.player = id('elliot')
    expect(await takeBackFromCampaign({ slug, shareId: mine.id })).toEqual({ ok: true })
    expect((await shared('maker'))?.map((s) => s[0])).toEqual(['maker'])
  })

  it('keeps shares out of the campaign reads that are open to more people', async () => {
    const seen = JSON.stringify([await readNativeCampaign(db, slug, { council: false }), await readNativeCampaign(db, slug, { council: true }), await getMyContributions(slug, id('stranger'))])
    expect(seen).not.toContain('my task and yours')
  })

  it('refuses empty and overlong words, a signed-out reader, and a campaign that is not open', async () => {
    expect(await share('maker', '  ')).toHaveProperty('error')
    expect(await share('maker', 'x'.repeat(SHARE_MAX + 1))).toHaveProperty('error')
    h.player = ''
    expect(await shareWithCampaign({ slug, words: 'hi' })).toEqual({ error: 'Sign in first.' })
    await db.campaign.update({ where: { id: campaignId }, data: { status: 'DRAFT' } })
    expect(await readShared(db, id('maker'), slug)).toBeNull()
    await db.campaign.update({ where: { id: campaignId }, data: { status: 'LIVE' } })
  })
})
