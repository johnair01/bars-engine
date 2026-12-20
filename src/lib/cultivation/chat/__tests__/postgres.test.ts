import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { playReadStored, playSayStored, recordPlayReading } from '../store'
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
      const picks = await Promise.all([a, b].map((db, i) => playSayStored(db, ids[0], game, 'q1: synthetic ' + i, current.digest)))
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
      await a.player.deleteMany({ where: { id: { in: ids } } })
      await a.invite.deleteMany({ where: { id } })
      await Promise.all([a.$disconnect(), b.$disconnect()])
      vi.unstubAllEnvs()
    }
  }, 30_000)
})
