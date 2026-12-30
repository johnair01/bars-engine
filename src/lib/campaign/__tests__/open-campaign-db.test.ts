/** open_campaign over the MCP route, on a real local database. Needs OPEN_CAMPAIGN_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { createHmac, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.OPEN_CAMPAIGN_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { POST } from '@/app/api/mcp/route'
import { signJwt } from '@/lib/wa/jwt'
import { playerCampaignRefs } from '../player-campaigns'

const ORIGIN = 'https://bars-engine.vercel.app'
describe.skipIf(!PG)('open_campaign on a real local database', () => {
  const run = randomUUID().slice(0, 8)
  const id = (n: string) => `${n}-${run}`
  const slug = id('courage')
  let db: PrismaClient, instanceId: string
  const token = (sub: string, scope = 'council') => {
    const key = createHmac('sha256', process.env.MCP_OAUTH_SECRET!).update('bars-engine mcp-oauth v1').digest('base64url')
    const iat = Math.floor(Date.now() / 1000)
    return signJwt({ typ: 'at', sub, cid: 'c', scope, iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat, exp: iat + 3600 }, key)
  }
  const call = async (bearer: string, args: Record<string, unknown>) => {
    const res = await POST({
      nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: `Bearer ${bearer}` }),
      json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'open_campaign', arguments: args } }),
    } as never)
    const body = await res.json()
    const raw = String(body.result?.content?.[0]?.text ?? body.error)
    return { status: res.status, isError: !!body.result?.isError, raw, data: raw.startsWith('{') ? JSON.parse(raw) : null }
  }
  const make = { slug, instance: id('inst'), name: 'The Courage to Be Disliked' }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes campaigns: a local database only')
    process.env.MCP_OAUTH_SECRET = 'test-oauth-secret-16-chars'; process.env.COUNCIL_MENU_TOKEN = 'menu'; process.env.BARS_PUBLIC_URL = ORIGIN
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    const invite = await db.invite.create({ data: { token: id('account'), maxUses: 9 } })
    for (const p of ['boss', 'helper']) await db.player.create({ data: { id: id(p), name: p, contactType: 'email', contactValue: `${id(p)}@example.com`, inviteId: invite.id } })
    const role = await db.role.findUniqueOrThrow({ where: { key: 'admin' } })
    await db.playerRole.create({ data: { playerId: id('boss'), roleId: role.id, grantedByAdminId: 'test-admin' } })
    await db.councilMember.create({ data: { playerId: id('helper'), role: 'contributor', status: 'active', lanes: ['claude'], permissions: [], invitedByPlayerId: id('boss'), acceptedAt: new Date() } })
    instanceId = (await db.instance.create({ data: { slug: id('inst'), name: run, domainType: 'test' } as never })).id
  })
  afterAll(async () => {
    await db.councilMember.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.invite.deleteMany({ where: { instanceId } })
    await db.instance.delete({ where: { id: instanceId } })
    await db.playerRole.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.player.deleteMany({ where: { id: { endsWith: run } } })
    await db.invite.deleteMany({ where: { token: { endsWith: run } } })
    await db.$disconnect()
  })

  it('writes nothing for a shared key, a read-only sign-in or an invited member', async () => {
    for (const t of ['menu', token(id('boss'), 'council:read'), token(id('helper'))]) {
      const r = await call(t, { ...make, dry: false })
      expect(r.isError || r.status >= 400, r.raw).toBe(true)
    }
    expect(await db.campaign.count({ where: { instanceId } })).toBe(0)
  })

  it('is dry until told otherwise, and refuses a half-described campaign', async () => {
    expect((await call(token(id('boss')), { ...make, status: 'LIVE' })).data).toMatchObject({ dry: true, creates: true, steps: ['PENDING_REVIEW', 'APPROVED', 'LIVE'], status: 'LIVE' })
    for (const bad of [{ slug }, { slug, instance: id('inst') }, { ...make, instance: 'nowhere' }, { ...make, slug: 'Bad Slug' }, { ...make, status: 'ARCHIVED' }, { ...make, inviteLink: true }])
      expect((await call(token(id('boss')), { ...bad, dry: false })).isError, JSON.stringify(bad)).toBe(true)
    expect(await db.campaign.count({ where: { instanceId } })).toBe(0)
  })

  it('creates a draft, then takes the same campaign live with a link, as the signed-in person', async () => {
    expect((await call(token(id('boss')), { ...make, dry: false })).data).toMatchObject({ creates: true, campaign: { slug, status: 'DRAFT' } })
    const live = (await call(token(id('boss')), { slug, status: 'LIVE', inviteLink: true, dry: false })).data
    expect(live).toMatchObject({ creates: false, campaign: { status: 'LIVE' }, home: `/campaign/${slug}/home` })
    const invite = await db.invite.findUnique({ where: { token: new URL(live.inviteUrl, ORIGIN).searchParams.get('invite')! } })
    expect(invite).toMatchObject({ forgerId: id('boss'), maxUses: 0, status: 'active' })
    expect(await db.campaign.findMany({ where: { instanceId } })).toMatchObject([{ createdById: id('boss'), reviewedById: id('boss'), shareUrl: expect.stringContaining(slug) }])
    expect(await playerCampaignRefs(id('boss'))).toContain(slug)
    // Said again, it changes nothing.
    expect((await call(token(id('boss')), { slug, status: 'LIVE', dry: false })).data).toMatchObject({ creates: false, steps: [] })
  })

  it('makes a helper link for a Council manager only, dry first', async () => {
    const ask = { slug, status: 'LIVE', helper: { name: `Dana ${run}`, role: 'contributor' } }
    const refused = await call(token(id('boss')), { ...ask, dry: false })
    expect(refused.isError, refused.raw).toBe(true)
    process.env.BOARD_OWNER_PLAYER_ID = id('boss')
    expect((await call(token(id('boss')), ask)).data).toMatchObject({ dry: true, invite: true, helper: { role: 'contributor' } })
    expect(await db.councilInvite.count({ where: { invitedByPlayerId: id('boss') } })).toBe(0)
    expect((await call(token(id('boss')), { ...ask, inviteLink: true, dry: false })).isError).toBe(true)
    const made = (await call(token(id('boss')), { ...ask, dry: false })).data
    expect(made).toMatchObject({ dry: false, expiresAt: expect.any(String) })
    const invite = await db.invite.findUnique({ where: { token: new URL(made.inviteUrl, ORIGIN).searchParams.get('invite')! } })
    expect(invite).toMatchObject({ maxUses: 1, invitationTargetType: 'council_invite' })
    delete process.env.BOARD_OWNER_PLAYER_ID
    await db.councilInvite.deleteMany({ where: { invitedByPlayerId: id('boss') } })
  })
})
