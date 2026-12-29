import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PlayAnswer } from '../play'

const session = vi.hoisted(() => ({ playerId: null as string | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.playerId ? { id: session.playerId } : null }))
vi.mock('server-only', () => ({}))

// Actual local DB writes through the signed-in route boundary. Only the session principal is injected.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('owned Commons route with local PostgreSQL', () => {
  it('awards, plants, reads, tends, settles the same row and denies stale, archived, cross-site and other-owner actions', async () => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const { PrismaClient } = await import('@prisma/client')
    const { db } = await import('@/lib/db')
    const seedRoute = await import('@/app/api/creations/quest-seed/route')
    const playRoute = await import('@/app/api/creations/quest-seed/play/route')
    const client = new PrismaClient()
    const id = randomUUID(), player = id + '-a', other = id + '-b', plot = id + '-plot'
    const base = 'https://local.invalid/api/creations/quest-seed'
    const post = (path: string, body: unknown, origin = 'https://local.invalid') =>
      new Request(base + path, { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    try {
      await client.invite.create({ data: { id, token: id } })
      await client.player.createMany({ data: [player, other].map(p => ({
        id: p, name: 'Local test principal', contactType: 'email', contactValue: p + '@example.invalid', inviteId: id,
      })) })
      await client.instance.create({ data: { slug: plot, name: 'Local campaign plot', domainType: 'campaign', campaignRef: plot } })
      session.playerId = player
      const award = await seedRoute.POST(post('', { quest: 'commons-first-forging', intention: 'A life with poignance' }))
      expect(award.status).toBe(201)
      const seedId: string = (await award.json()).seed.id
      const get = () => playRoute.GET(new Request(base + '/play?seedId=' + seedId))
      const say = (digest: string, pick: string, campaignId?: string) => playRoute.POST(post('/play', { seedId, action: 'say', say: pick, digest, campaignId }))
      const first = await get()
      expect(first.status).toBe(200)
      const start = await first.json()
      expect(start.campaigns).toContainEqual({ id: plot, label: 'Local campaign plot' })
      expect(start.play.moves).toContainEqual({ n: 1, id: 'plant', line: 'Plant this BAR', needs: 'none' })
      expect((await say(start.play.digest, 'plant', 'missing-plot')).status).toBe(422)
      session.playerId = other
      expect((await get()).status).toBe(404)
      expect((await say(start.play.digest, 'plant', plot)).status).toBe(404)
      session.playerId = null
      expect((await get()).status).toBe(401)
      session.playerId = player
      const planted = await (await say(start.play.digest, 'plant', plot)).json()
      expect(planted.seed).toMatchObject({ id: seedId, status: 'planted' })
      expect(planted.play).toMatchObject({ barId: seedId, recorded: { sourceSeedId: seedId, campaignId: plot } })
      expect(planted.play.recorded).not.toHaveProperty('events')
      expect((await (await say(start.play.digest, 'plant', plot)).json()).play.refused).toBeTruthy()
      const rating = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 }
      const read = async (digest: string, when: 'before' | 'after', reading: unknown) =>
        (await (await playRoute.POST(post('/play', { seedId, action: 'reading', digest, when, reading }))).json()).play as PlayAnswer
      let play = await read(planted.play.digest, 'before', { satisfied: { ...rating, water: 1 }, dissatisfied: { ...rating, earth: 3 } })
      expect(play.refused).toBeUndefined()
      for (const pick of ['q1: A life with poignance', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed progress', '1']) {
        const reload = (await (await get()).json()).play
        expect(reload.digest).toBe(play.digest)
        const next = await (await say(reload.digest, pick)).json()
        expect(next.play.refused).toBeUndefined()
        play = next.play
      }
      expect(play.phase).toBe('refined')
      play = await read(play.digest, 'after', { satisfied: { ...rating, water: 4 }, dissatisfied: { ...rating, earth: 1 } })
      expect(play.refused).toBeUndefined()
      const recovered = await (await get()).json()
      expect(recovered.play).toMatchObject({ barId: seedId, phase: 'refined', recorded: { sourceSeedId: seedId, campaignId: plot, beforeConfirmed: true, afterConfirmed: true, settlementStatus: 'settled' } })
      expect(await client.customBar.count({ where: { creatorId: player } })).toBe(1)
      expect(await client.vibulon.count({ where: { ownerId: player, originId: seedId, originSource: 'bar_mint' } })).toBe(1)
      expect(await client.vibulon.count({ where: { ownerId: player, originId: seedId, originSource: 'cultivation_settlement' } })).toBe(1)
      expect((await playRoute.POST(post('/play', { seedId, action: 'say', say: 'plant', digest: play.digest }, 'https://other.invalid'))).status).toBe(403)
      await client.customBar.update({ where: { id: seedId }, data: { archivedAt: new Date() } })
      expect((await get()).status).toBe(404)
      expect((await seedRoute.GET()).status).toBe(404)
      expect((await say(play.digest, 'new_bar')).status).toBe(404)
    } finally {
      await client.vibulonMark.deleteMany({ where: { playerId: { in: [player, other] } } })
      await client.vibulonEvent.deleteMany({ where: { playerId: { in: [player, other] } } })
      await client.vibulon.deleteMany({ where: { ownerId: { in: [player, other] } } })
      await client.customBar.deleteMany({ where: { creatorId: { in: [player, other] } } })
      await client.player.deleteMany({ where: { id: { in: [player, other] } } })
      await client.instance.deleteMany({ where: { slug: plot } })
      await client.invite.deleteMany({ where: { id } })
      await Promise.all([client.$disconnect(), db.$disconnect()])
      session.playerId = null
      vi.unstubAllEnvs()
    }
  }, 30_000)
})
