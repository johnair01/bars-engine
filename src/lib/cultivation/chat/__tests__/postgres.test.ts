import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { playReadStored, playSayStored, recordPlayReading } from '../store'
import { awardCommonsSeed, readCommonsSeed, type CommonsSeedStore } from '@/lib/live/commons-first-adventure-seed'
import { CULTIVATION_SETTLEMENT_SOURCE, readNativeRound } from '../native-bar'

// Explicit local-only qualification. Never connect this test to production or to a pooled remote URL.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('private play with migrated PostgreSQL', () => {
  it('enforces unique initial writes, atomic updates and one settlement across independent DB clients', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      throw new Error('Requires an explicitly local disposable PostgreSQL database.')
    }
    const { PrismaClient } = await import('@prisma/client')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const a = new PrismaClient(), b = new PrismaClient()
    const id = randomUUID()
    const ids = [id + '-a', id + '-b']
    try {
      await a.invite.create({ data: { id, token: id } })
      await a.player.createMany({ data: ids.map(playerId => ({
        id: playerId, name: 'Synthetic private chat test', contactType: 'email',
        contactValue: playerId + '@example.invalid', inviteId: id,
      })) })
      const game = 'synthetic'
      const seed = await playReadStored(a, ids[0], game)
      const plants = await Promise.all([a, b].map(db => playSayStored(db, ids[0], game, 'plant', seed.digest)))
      expect(plants.filter(p => !p.refused)).toHaveLength(1)
      const current = await playReadStored(b, ids[0], game)
      const picks = await Promise.all([a, b].map((db, i) => playSayStored(db, ids[0], game, 'q3: synthetic ' + i, current.digest)))
      expect(picks.filter(p => !p.refused)).toHaveLength(1)
      const row = await readNativeRound(a, ids[0], game, 1)
      expect(row?.payload.events).toHaveLength(2)
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originId: row!.id, originSource: 'bar_mint' } })).toBe(1)
      expect((await playReadStored(b, ids[1], game)).digest).toBe(seed.digest)
      expect(await a.customBar.count({ where: { creatorId: { in: ids } } })).toBe(1)

      // Switch clients after every move. No transcript is supplied to the successor.
      const ratings = { wood: 0, earth: 0, fire: 0, metal: 0, water: 0 }
      const before = { satisfied: { ...ratings, water: 1 }, dissatisfied: { ...ratings, wood: 1, fire: 1, earth: 3, metal: 1 } }
      let answer = await playReadStored(a, ids[0], game)
      answer = await recordPlayReading(b, ids[0], game, answer.digest, 'before', before)
      expect(answer.refused).toBeUndefined()
      for (const [i, say] of ['q1: a life with poignance', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed progress', '1'].entries()) {
        const client = i % 2 === 0 ? a : b
        const recovered = await playReadStored(client, ids[0], game)
        expect(recovered.digest).toBe(answer.digest)
        answer = await playSayStored(client, ids[0], game, say, recovered.digest)
        expect(answer.refused).toBeUndefined()
      }
      expect(answer.phase).toBe('refined')
      const after = { satisfied: { ...ratings, water: 4 }, dissatisfied: { ...ratings, earth: 1 } }
      answer = await recordPlayReading(a, ids[0], game, answer.digest, 'after', after)
      expect(answer.refused).toBeUndefined()
      expect(answer.recorded?.settlement?.status).toBe('settled')
      expect(answer.recorded?.settlement?.coins).toBe(1)
      const again = await recordPlayReading(b, ids[0], game, answer.digest, 'after', after)
      expect(again.recorded?.settlement?.status).toBe('settled')
      const completed = await playReadStored(b, ids[0], game)
      expect(completed.digest).toBe(answer.digest)
      expect(completed.recorded?.before).toEqual(before)
      expect(completed.recorded?.after).toEqual(after)
      expect(completed.barId).toBe(row!.id)
      expect((await playReadStored(b, ids[1], game)).recorded).toBeUndefined()
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originSource: 'bar_mint' } })).toBe(1)
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originSource: CULTIVATION_SETTLEMENT_SOURCE } })).toBe(1)
      const raw = await a.customBar.findUniqueOrThrow({ where: { id: row!.id } })
      expect(raw.visibility).toBe('private')
      expect(raw.inputs).not.toContain('noticed progress')
      expect(raw.inputs).not.toContain('synthetic')
      expect(await a.vibulonMark.count({ where: { playerId: ids[0], originId: row!.id, originSource: 'bar_mint', act: 'minted' } })).toBe(1)
      expect(await a.vibulonMark.count({ where: { playerId: ids[0], originId: row!.id, originSource: CULTIVATION_SETTLEMENT_SOURCE, act: 'minted' } })).toBe(1)
      expect(await a.vibulonEvent.count({ where: { playerId: ids[0], source: 'bar_mint' } })).toBe(1)
      expect(await a.vibulonEvent.count({ where: { playerId: ids[0], source: CULTIVATION_SETTLEMENT_SOURCE } })).toBe(1)
    } finally {
      await a.vibulonMark.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulonEvent.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulon.deleteMany({ where: { ownerId: { in: ids } } })
      await a.customBar.deleteMany({ where: { creatorId: { in: ids } } })
      await a.betweenGarden.deleteMany({ where: { startedById: { in: ids } } })
      await a.player.deleteMany({ where: { id: { in: ids } } })
      await a.invite.deleteMany({ where: { id } })
      await Promise.all([a.$disconnect(), b.$disconnect()])
      vi.unstubAllEnvs()
    }
  }, 30_000)
  it('carries the NPC seed itself into exactly one chosen native plot and resumes the same BAR', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local database required.')
    const { PrismaClient } = await import('@prisma/client')
    const a = new PrismaClient(), b = new PrismaClient()
    const id = randomUUID()
    const ids = [id + '-a', id + '-b']
    const plots = [id + '-plot-a', id + '-plot-b']
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    try {
      await a.invite.create({ data: { id, token: id } })
      await a.player.createMany({ data: ids.map(playerId => ({
        id: playerId, name: 'Synthetic seed custody', contactType: 'email',
        contactValue: playerId + '@example.invalid', inviteId: id,
      })) })
      await a.instance.createMany({ data: plots.map(slug => ({ slug, name: slug, domainType: 'campaign', campaignRef: slug })) })
      const store = a as unknown as CommonsSeedStore
      const carried = await awardCommonsSeed(store, ids[0], 'A life with poignance.')
      const other = await awardCommonsSeed(store, ids[1], 'A friendly garden.')
      if (!carried.ok || !other.ok) throw new Error('Failed to award synthetic NPC seed')
      const seedId = carried.seed.id
      const beforeRow = await a.customBar.findUniqueOrThrow({ where: { id: seedId } })
      const start = await playReadStored(a, ids[0], seedId)
      expect(start.phase).toBe('seed')
      expect((await playSayStored(b, ids[1], seedId, 'plant', start.digest, { campaignId: plots[1] })).refused).toBeTruthy()
      expect((await playSayStored(a, ids[0], seedId, 'plant', start.digest)).refused).toContain('Choose an existing')
      const planted = await Promise.all([a, b].map((client, i) => playSayStored(client, ids[0], seedId, 'plant', start.digest, { sourceSeedId: seedId, campaignId: plots[i] })))
      expect(planted.filter(p => !p.refused)).toHaveLength(1)
      let read = await playReadStored(b, ids[0], seedId)
      const plot = read.recorded!.campaignId!
      expect(read.barId).toBe(seedId)
      expect(read.recorded?.sourceSeedId).toBe(seedId)
      expect(plots).toContain(plot)
      const row = await a.customBar.findUniqueOrThrow({ where: { id: seedId } })
      expect(row).toMatchObject({ id: seedId, type: 'bar', status: 'active', title: beforeRow.title,
        description: beforeRow.description, questSource: beforeRow.questSource, agentMetadata: beforeRow.agentMetadata,
        gardenId: 'personal:' + ids[0], campaignRef: plot })
      expect(await a.customBar.count({ where: { creatorId: ids[0] } })).toBe(1)
      expect((await readCommonsSeed(store, ids[0]))).toMatchObject({ ok: true, seed: { id: seedId, status: 'planted' } })
      expect((await playSayStored(a, ids[0], seedId, 'q1: wrong plot', read.digest, { campaignId: plots.find(p => p !== plot) })).refused).toContain('already bound')
      for (const [i, say] of ['q1: A life with poignance.', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed progress', '1'].entries()) {
        const client = i % 2 ? a : b
        const current = await playReadStored(client, ids[0], seedId)
        expect(current.digest).toBe(read.digest)
        read = await playSayStored(client, ids[0], seedId, say, current.digest)
        expect(read.refused).toBeUndefined()
      }
      expect(read.phase).toBe('refined')
      expect(read.barId).toBe(seedId)
      expect(read.recorded?.sourceSeedId).toBe(seedId)
      expect((await readNativeRound(b, ids[0], seedId, 1))?.payload.campaignId).toBe(plot)
      expect((await playSayStored(a, ids[0], seedId, 'new_bar', read.digest)).refused).toBeTruthy()
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originId: seedId, originSource: 'bar_mint' } })).toBe(1)
      const otherStart = await playReadStored(b, ids[1], other.seed.id)
      const otherPlant = await playSayStored(b, ids[1], other.seed.id, 'plant', otherStart.digest, { campaignId: plots.find(p => p !== plot) })
      expect(otherPlant.refused).toBeUndefined()
      expect(otherPlant.barId).toBe(other.seed.id)
      expect(otherPlant.recorded?.campaignId).not.toBe(plot)

      // Current main had owner-private chat rows. A native cutover must neither hide them as blank
      // games nor silently create a second BAR before an explicit legacy migration.
      const garden = await a.betweenGarden.create({ data: { startedById: ids[0], inviteToken: id + '-legacy', data: {} } })
      const old = { v: 'chat-play-v2', game: 'legacy', events: [{ id: 'e1', type: 'plant', barId: 'legacy' }], by: ['owner'] }
      await a.betweenPrivate.create({ data: { gardenId: garden.id, playerId: ids[0], key: 'play-legacy', data: old } })
      const retained = await playReadStored(b, ids[0], 'legacy')
      expect(retained.phase).toBe('planted')
      expect(retained.refused).toContain('Native migration is required')
      expect(retained.moves).toEqual([])
      expect((await playSayStored(a, ids[0], 'legacy', 'q1: new answer', retained.digest)).refused).toBeTruthy()
      expect((await a.betweenPrivate.findUnique({ where: { gardenId_playerId_key: { gardenId: garden.id, playerId: ids[0], key: 'play-legacy' } } }))?.data).toEqual(old)
      expect(await a.customBar.count({ where: { creatorId: ids[0] } })).toBe(1)
      expect((await playReadStored(b, ids[1], 'legacy')).phase).toBe('seed')
    } finally {
      await a.vibulonMark.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulonEvent.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulon.deleteMany({ where: { ownerId: { in: ids } } })
      await a.customBar.deleteMany({ where: { creatorId: { in: ids } } })
      await a.betweenGarden.deleteMany({ where: { startedById: { in: ids } } })
      await a.player.deleteMany({ where: { id: { in: ids } } })
      await a.instance.deleteMany({ where: { slug: { in: plots } } })
      await a.invite.deleteMany({ where: { id } })
      await Promise.all([a.$disconnect(), b.$disconnect()])
      vi.unstubAllEnvs()
    }
  }, 30_000)

})
