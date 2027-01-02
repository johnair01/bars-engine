import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { grantSeed } from '@/lib/between/homestead-satchel'
import { loadSeeds, saveSeeds } from '@/lib/between/farm-world-store'
import { initializeOwnerHomestead, readOwnedSavedSoil } from '@/lib/between/farm-store'
import { readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { walkAndPlant } from '../walk-and-plant'

const session = vi.hoisted(() => ({ player: null as { id: string } | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))

// Local disposable database only, like the other private play tests.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('a character is sent a seed and plants it', () => {
  it('lands in the Homestead satchel, is planted by walking, and reads back as that player\'s own bed', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Requires a local disposable PostgreSQL database.')
    const { PrismaClient } = await import('@prisma/client')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const db = new PrismaClient(), { GET } = await import('@/app/api/homestead/route')
    const id = randomUUID(), owner = id + '-owner', character = id + '-tiller'
    const txn = <T>(fn: (tx: never) => Promise<T>) => db.$transaction(tx => fn(tx as never))
    const list = async (who: string) => { session.player = { id: who }; return (await (await GET(new Request('http://localhost/api/homestead'))).json()) as { bars: { id: string; title: string }[]; soil: { plots: Record<string, { barId?: string }> } } }
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [owner, character].map(p => ({ id: p, name: p, creatorType: 'agent', contactType: 'agent', contactValue: p, inviteId: id })) })
      const source = await db.customBar.create({ data: { creatorId: owner, title: 'Private words', description: 'Nobody else reads this', type: 'insight', visibility: 'private' } })
      const home = await initializeOwnerHomestead(db, character)
      if (home.status !== 'ready') throw new Error('no home')
      const t = '2027-01-02T18:00:00.000Z', send = () => grantSeed(txn as never, home.homeId, character, { captureId: source.id, label: 'A world that shows its owner her own work' }, t)
      await saveSeeds(db, home.homeId, character, [{ id: 'seed-' + source.id, parcelId: null, captureId: source.id, label: 'old', at: t }])

      const sent = await send()
      expect(sent).toMatchObject({ ok: true, changed: true, where: 'satchel' })
      expect(await send()).toMatchObject({ ok: true, changed: false })
      expect(await loadSeeds(db, home.homeId, character)).toEqual([])
      const seed = (sent as { seed: { id: string } }).seed.id
      expect((await list(character)).bars).toEqual([{ id: seed, title: 'A world that shows its owner her own work' }])
      const row = await db.customBar.findUniqueOrThrow({ where: { id: seed } })
      expect(row).toMatchObject({ creatorId: character, parentId: source.id, visibility: 'private' })
      expect(JSON.stringify(row)).not.toContain('Nobody else reads this')
      // The giver keeps their own BAR, and it is its own seed in their hands.
      expect((await list(owner)).bars.map(b => b.id)).toEqual([source.id])

      // Nobody plants what is in someone else's satchel.
      expect(await walkAndPlant(db, owner, seed)).toMatchObject({ ok: false })

      vi.useFakeTimers({ toFake: ['Date'] })
      const planted = await walkAndPlant(db, character, seed, 7, async ms => { vi.setSystemTime(Date.now() + ms) })
      vi.useRealTimers()
      expect(planted).toMatchObject({ ok: true, changed: true, slot: 7 })
      expect((planted as { steps: number }).steps).toBeGreaterThan(50)
      expect((await readOwnedSavedSoil(db, character))!.farm.slots['7'].plant!.barId).toBe(seed)
      expect((await readNativeRound(db, character, 'bar-native-' + seed, 1))!.payload.sourcePlot).toMatchObject({ homeId: home.homeId, slot: 7 })
      const after = await list(character)
      expect(after.soil.plots['7'].barId).toBe(seed)
      expect(after.bars.map(b => b.id)).toEqual([seed])
      expect(await walkAndPlant(db, character, seed)).toMatchObject({ ok: true, changed: false, slot: 7 })
      expect(await send()).toMatchObject({ ok: true, changed: false, where: 'plot', slot: 7 })
    } finally {
      vi.useRealTimers(); vi.unstubAllEnvs()
      const ids = [owner, character]
      await db.customBar.deleteMany({ where: { creatorId: { in: ids } } })
      await db.betweenPrivate.deleteMany({ where: { playerId: { in: ids } } })
      await db.betweenMember.deleteMany({ where: { playerId: { in: ids } } })
      await db.betweenGarden.deleteMany({ where: { startedById: { in: ids } } })
      await db.$disconnect()
    }
  }, 60_000)
})
