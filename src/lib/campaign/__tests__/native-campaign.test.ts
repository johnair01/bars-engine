import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
// Needs the whole schema (scripts/local/dev.sh up), unlike the suites that build their own tables, so it has its own name.
const PG = vi.hoisted(() => process.env.NATIVE_CAMPAIGN_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ player: null as string | null, db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (h.player ? { value: h.player } : undefined) }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { createCampaign, listStewardInstances } from '@/actions/campaign-crud'
import { linkQuestToCampaign } from '@/actions/campaign-link'
import { ADMISSION_PATH, readNativeCampaign } from '../native-campaign'

describe('native campaign readback', () => {
  const none = { campaign: { findFirst: vi.fn().mockResolvedValue(null) }, playerRole: { findFirst: vi.fn() }, instance: { findMany: vi.fn() } }
  it('tells a member only that it is missing, and never reads instances for them', async () => {
    expect(await readNativeCampaign(none as never, 'atlas-campaign-001', { council: false, playerId: 'm' })).toEqual({ status: 'missing' })
    expect(none.campaign.findFirst.mock.calls[0][0].where.status).toBe('LIVE')
    expect(none.instance.findMany).not.toHaveBeenCalled()
  })
  it('offers nothing to a council caller with no person behind it', async () => {
    const r = await readNativeCampaign(none as never, 'atlas-campaign-001', { council: true })
    expect(r).toMatchObject({ status: 'missing', admission: { authority: 'none', instances: [], at: ADMISSION_PATH, slug: 'atlas-campaign-001' } })
  })
})

describe.skipIf(!PG)('the existing admission path on real PostgreSQL', () => {
  const run = randomUUID().slice(0, 8), slug = `atlas-${run}-campaign-001`
  const id = (n: string) => `${n}-${run}`
  let db: PrismaClient
  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: id('invite') } })
    for (const p of ['steward', 'stranger']) await db.player.create({ data: { id: id(p), name: p, contactType: 'test', contactValue: id(p), inviteId: invite.id } })
    for (const i of ['home', 'elsewhere']) await db.instance.create({ data: { id: id(i), slug: id(i), name: i, domainType: 'test' } })
    await db.instanceMembership.create({ data: { instanceId: id('home'), playerId: id('steward'), roleKey: 'steward' } })
  })
  afterAll(async () => {
    await db.customBar.deleteMany({ where: { creatorId: { in: [id('steward'), id('stranger')] } } })
    await db.instance.deleteMany({ where: { id: { in: [id('home'), id('elsewhere')] } } })
    await db.player.deleteMany({ where: { id: { in: [id('steward'), id('stranger')] } } })
    await db.invite.deleteMany({ where: { token: id('invite') } })
    await db.$disconnect()
  })
  const council = () => readNativeCampaign(db, slug, { council: true, playerId: id('steward') })
  const input = () => ({ instanceId: id('home'), name: 'The Living Atlas', slug })

  it('before: missing, with only the instances this person stewards, the same list the wizard shows', async () => {
    const r = await council()
    if (r.status !== 'missing' || !('admission' in r) || !r.admission) throw new Error('expected an offer')
    expect(r.admission.authority).toBe('steward')
    expect(r.admission.instances.map(i => i.id)).toEqual([id('home')])
    h.player = id('steward')
    expect((await listStewardInstances()).map(i => i.id)).toEqual([id('home')])
  })
  it('refuses no sign-in, a stranger, and a steward of another instance; nothing is written', async () => {
    h.player = null; expect(await createCampaign(input())).toEqual({ error: 'Not authenticated' })
    h.player = id('stranger'); expect(await createCampaign(input())).toMatchObject({ error: expect.stringContaining('Not authorized') })
    h.player = id('steward'); expect(await createCampaign({ ...input(), instanceId: id('elsewhere') })).toMatchObject({ error: expect.stringContaining('Not authorized') })
    expect(await db.campaign.count({ where: { slug } })).toBe(0)
  })
  it('admits once; a repeat is refused and the owner stays; the draft is hidden from members', async () => {
    h.player = id('steward')
    expect(await createCampaign(input())).toMatchObject({ success: true, slug })
    expect(await createCampaign(input())).toMatchObject({ error: expect.stringContaining('already exists') })
    const r = await council()
    expect(r).toEqual(await council())
    expect(r).toMatchObject({ status: 'resolved', createdById: id('steward'), campaign: { slug, status: 'DRAFT' }, quests: [], milestones: [] })
    expect(await db.campaign.count({ where: { slug } })).toBe(1)
    expect(await readNativeCampaign(db, slug, { council: false })).toEqual({ status: 'missing' })
  })
  it('lists a linked quest but never a private one, and says where milestones are refused', async () => {
    for (const [n, visibility] of [['open', 'public'], ['closed', 'private']])
      await db.customBar.create({ data: { id: id(n), creatorId: id('steward'), title: n, description: n, type: 'quest', reward: 0, visibility, status: 'active', inputs: '[]', rootId: id(n) } })
    h.player = id('stranger'); expect(await linkQuestToCampaign(id('open'), slug, 'g', null)).toMatchObject({ error: expect.stringContaining('you created') })
    h.player = id('steward')
    for (const n of ['open', 'closed']) expect(await linkQuestToCampaign(id(n), slug, 'g', null)).toEqual({ success: true })
    const r = await council()
    expect(r).toMatchObject({ quests: [{ id: id('open') }], milestoneAuthoring: expect.stringContaining('refused') })
    expect((await db.customBar.findUnique({ where: { id: id('open') } }))?.creatorId).toBe(id('steward'))
  })
})
