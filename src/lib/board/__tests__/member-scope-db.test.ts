/** The member read rule on a real local database. Needs the whole schema: MEMBER_SCOPE_TEST_DATABASE_URL, from `scripts/local/dev.sh env`. */
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const PG = vi.hoisted(() => process.env.MEMBER_SCOPE_TEST_DATABASE_URL)
const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db', () => ({ db: new Proxy({}, { get: (_t, k) => (h.db as Record<PropertyKey, unknown>)[k] }) }))

import { resolveCouncilAccess } from '@/lib/council/access'
import { writeRowEdges } from '@/lib/board/edges-db'
import { listOpen } from '../mcp-reads'
import { memberRows } from '../member-scope'

describe.skipIf(!PG)('an invited member on a real local database', () => {
  const run = randomUUID().slice(0, 8)
  const slug = (n: string) => `${n}-${run}`
  let db: PrismaClient, instanceId: string
  const row = async (id: string, data: Record<string, unknown>) => {
    await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: slug(id), data: { kind: 'questions', q: id, ...data }, source: run } as never })
    expect(await writeRowEdges(db, slug(id), data, run)).toBeNull()
  }
  const scope = async (playerId: string) => {
    const a = await resolveCouncilAccess(playerId)
    if (a?.kind !== 'member') throw new Error('not a member')
    return a
  }

  beforeAll(async () => {
    if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG!)) throw new Error('this test writes board saves: a local database only')
    db = new PrismaClient({ datasources: { db: { url: PG } } }); h.db = db
    instanceId = (await db.instance.create({ data: { slug: slug('inst'), name: run, domainType: 'test' } as never })).id
    const by = 'test-admin'
    for (const [n, status] of [['live', 'LIVE'], ['draft', 'DRAFT'], ['other', 'LIVE']] as const)
      await db.campaign.create({ data: { slug: slug(n), name: n, status, instanceId, createdById: by } })
    const invite = await db.invite.create({ data: { token: slug('invite') } })
    for (const p of ['in', 'none', 'quiz']) {
      await db.player.create({ data: { id: slug(p), name: p, contactType: 'email', contactValue: `${slug(p)}@example.com`, inviteId: invite.id } })
      await db.councilMember.create({ data: { playerId: slug(p), role: 'contributor', lanes: ['claude'] } })
    }
    const join = async (p: string, c: string, joinedAt: Date | null = new Date()) => db.campaignMembership.create({
      data: { playerId: slug(p), role: 'MEMBER', joinedAt, campaignId: (await db.campaign.findUniqueOrThrow({ where: { slug: slug(c) } })).id } })
    await join('in', 'live'); await join('quiz', 'draft'); await join('quiz', 'live', null)
    await row('q-live', { goal: slug('live') })
    await row('q-other', { goal: slug('other') })
    await row('q-draft', { goal: slug('draft') })
    await row('q-none', {})
    // Taken out of the campaign: the newest document drops the link, the stored edge stays.
    await row('q-left', { goal: slug('live') })
    await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: slug('q-left'), data: { kind: 'questions', q: 'left' }, source: run } as never })
  })
  afterAll(async () => {
    await db.boardEdge.deleteMany({ where: { source: run } })
    await db.boardSave.deleteMany({ where: { source: run } })
    await db.councilMember.deleteMany({ where: { playerId: { endsWith: run } } })
    await db.instance.delete({ where: { id: instanceId } })
    await db.player.deleteMany({ where: { id: { endsWith: run } } })
    await db.invite.deleteMany({ where: { token: slug('invite') } })
    await db.$disconnect()
  })

  it('gives each member the open questions of their reviewed campaigns only', async () => {
    const ids = async (p: string) => (await listOpen(200, await scope(slug(p)))).questions.map((q) => q.id)
    expect(await ids('in')).toEqual([slug('q-live')])
    expect(await ids('none')).toEqual([])
    expect(await ids('quiz')).toEqual([])
    expect([...(await memberRows((await scope(slug('in'))).campaigns)).keys()]).toEqual([slug('q-live')])
    const all = (await listOpen(200)).questions.map((q) => q.id).filter((id) => id.endsWith(run)).sort()
    expect(all).toEqual(['q-draft', 'q-left', 'q-live', 'q-none', 'q-other'].map(slug))
  })
})
