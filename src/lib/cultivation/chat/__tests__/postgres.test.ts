import { sceneDriver } from '@/lib/homestead/__tests__/scene-play'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { playReadStored, playSayStored, recordPlayReading } from '../store'
import { awardCommonsSeed, readCommonsSeed, type CommonsSeedStore } from '@/lib/live/commons-first-adventure-seed'
import { newFarm } from '@/lib/between/farm'
import { agentChange, loadSeeds, loadWorld } from '@/lib/between/farm-world-store'
import { loadFarm, saveFarm } from '@/lib/between/farm-store'
import { acceptFarmFruit, resolveAcceptedFruit } from '@/lib/fruit/receipts'
import { CULTIVATION_SETTLEMENT_SOURCE, readNativeRound } from '../native-bar'

// Only the session boundary is substituted; the HTTP handlers use the migrated local database.
const session = vi.hoisted(() => ({ player: null as { id: string } | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))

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

  it('admits original story, quest, vibe, insight and charge BARs through physical placement without creating drafts, even at the Vault limit', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Local database required.')
    const { PrismaClient } = await import('@prisma/client')
    const a = new PrismaClient(), b = new PrismaClient()
    const id = randomUUID()
    const ids = [id + '-a', id + '-b']
    const homeId = id + '-home'
    const seeds = [0, 1, 2, 3, 4].map(() => 'c' + randomUUID().replace(/-/g, '').slice(0, 24))
    const attachments = JSON.stringify([{ type: 'text', label: 'Retained source attachment' }])
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    vi.stubEnv('VAULT_MAX_PRIVATE_DRAFTS', '1')
    try {
      await a.invite.create({ data: { id, token: id } })
      await a.player.createMany({ data: ids.map(playerId => ({
        id: playerId, name: 'Synthetic source custody', contactType: 'email',
        contactValue: playerId + '@example.invalid', inviteId: id,
      })) })
      await a.customBar.createMany({ data: seeds.map((seed, i) => ({
        id: seed, rootId: seed, creatorId: ids[0], title: 'Synthetic source ' + i,
        description: 'Retain this source', type: ['story','quest','vibe','insight','charge_capture'][i], status: 'active',
        visibility: i === 0 ? 'campaign' : 'private', inputs: i===4?JSON.stringify({emotion_channel:'sadness',intensity:2,satisfaction:null,context_note:'Retained private context',sceneType:'transcend',personal_move:'cleanUp'}):attachments,
        campaignRef: i === 0 ? 'seedcraft-campaign-001' : null,
      })) })
      // A campaign story and private quest do not count toward private-draft capacity.
      // Fill that independent inventory category before testing existing-source admission.
      const capFiller = 'c' + randomUUID().replace(/-/g, '').slice(0, 24)
      await a.customBar.create({ data: {
        id: capFiller, rootId: capFiller, creatorId: ids[0], title: 'Disposable capacity filler',
        description: 'Occupied private draft slot', type: 'insight', status: 'active', visibility: 'private',
      } })
      await a.betweenGarden.create({ data: { id: homeId, startedById: ids[0], inviteToken: id + '-home', data: { kind: 'home' } } })
      const now = new Date().toISOString()
      const { GET, POST } = await import('@/app/api/homestead/route')
      const routeUrl = 'https://example.test/api/homestead'
      const physical = sceneDriver(POST,routeUrl)
      const soil = newFarm()
      await saveFarm(a, homeId, ids[0], soil)
      const gift = await agentChange(a, homeId, ids[0], { kind: 'seed', captureId: seeds[0], text: 'Synthetic original expedition', lane: 'test' }, now)
      expect(gift.ok).toBe(true)
      const generic = await playReadStored(a, ids[0], 'new-draft')
      expect((await playSayStored(a, ids[0], 'new-draft', 'plant', generic.digest)).refused).toContain('Vault is full')
      for (const seed of seeds) {
        const game = 'bar-native-' + seed
        const original = await a.customBar.findUniqueOrThrow({ where: { id: seed } })
        let start = await playReadStored(a, ids[0], game)
        if (seed === seeds[0]) {
          expect(start.moves[0].id).toBe('open_parcel')
          expect((await playSayStored(a, ids[0], game, 'plant:3', start.digest)).refused).toBeTruthy()
          expect((await loadWorld(b, homeId, ids[0])).parcels[0].state).toBe('sealed')
          expect((await playSayStored(a, ids[0], game, '1', start.digest)).refused).toBeUndefined()
          expect((await loadSeeds(b, homeId, ids[0])).map(x => x.captureId)).toEqual([seed])
          start = await playReadStored(b, ids[0], game)
        }
        expect(start.barId).toBe(seed)
        // The player tills their selected plot through the same authenticated play receiver,
        // not through a pre-tilled fixture or a detached farm route.
        expect(start.moves.map(m => m.id)).toEqual(['till', 'inspect'])
        expect((await playReadStored(b, ids[1], game)).moves).toEqual([])
        expect((await playSayStored(b, ids[1], game, '1: 4', start.digest)).refused).toBeTruthy()
        expect((await playSayStored(a, ids[0], game, '1: 999', start.digest)).refused).toBeTruthy()
        const chosen = [4,8,12,18,22][seeds.indexOf(seed)]
        const beforeSoil = await loadFarm(a, homeId, ids[0])
        expect(start.moves[0].line).toContain('5 mana')
        const inspected = await playSayStored(b, ids[0], game, 'inspect', start.digest)
        expect(inspected.refused).toBeUndefined()
        expect(inspected.digest).toBe(start.digest)
        expect(inspected.text).toContain('Available soil mana: ' + beforeSoil.mana)
        expect(await loadFarm(b, homeId, ids[0])).toEqual(beforeSoil)
        session.player = { id: ids[0] }
        const routeOffer = await GET(new Request(routeUrl + '?barId=' + seed))
        expect(routeOffer.status).toBe(200)
        expect((await routeOffer.json()).play).toMatchObject({ barId: seed, digest: start.digest, moves: [{ id: 'inspect' }], placementCandidates:[{id:'till'}] })
        session.player = { id: ids[1] }
        expect((await POST(new Request(routeUrl, { method: 'POST', body: JSON.stringify({ action: 'say', barId: seed, digest: start.digest, say: 'till: ' + chosen }) }))).status).toBe(404)
        session.player = { id: ids[0] }
        // Legacy numeric HTTP placement is still a refusal. The real scene receiver
        // races the older native chat route using the same digest and exact source.
        const hiddenTill = await POST(new Request(routeUrl,{method:'POST',body:JSON.stringify({action:'say',barId:seed,digest:start.digest,say:'till: '+chosen})}))
        expect((await hiddenTill.json()).play.refused).toBeTruthy()
        const tills = await physical(seed,start.digest,'till',chosen-1,seed===seeds[0]?()=>playSayStored(b,ids[0],game,'1: '+chosen,start.digest):undefined) as Array<Awaited<ReturnType<typeof playSayStored>>>
        expect(tills.filter(t => !t.refused)).toHaveLength(1)
        const afterSoil = await loadFarm(b, homeId, ids[0])
        expect(afterSoil.slots[String(chosen - 1)]).toMatchObject({ state: 'tilled', plant: null })
        expect(afterSoil.mana).toBe(beforeSoil.mana - 5)
        expect((await playSayStored(a, ids[0], game, '1: ' + chosen, start.digest)).refused).toBeTruthy()
        expect((await a.customBar.findUniqueOrThrow({ where: { id: seed } })).gardenId).toBeNull()
        start = await playReadStored(b, ids[0], game)
        expect(start.moves.map(m => m.id)).toEqual(['plant:' + (chosen - 1), 'inspect'])
        expect((await playSayStored(a, ids[0], game, 'plant', start.digest)).refused).toContain('Choose a tilled plot')
        expect((await playSayStored(a, ids[0], game, 'plant:2', start.digest)).refused).toBeTruthy()
        expect((await playReadStored(b, ids[1], game)).moves).toEqual([])
        expect((await playSayStored(b, ids[1], game, 'plant', start.digest)).refused).toBeTruthy()
        expect((await playSayStored(a, ids[0], game, '1', start.digest, { campaignId: 'wrong' })).refused).toBeTruthy()
        const hiddenPlant=await POST(new Request(routeUrl,{method:'POST',body:JSON.stringify({action:'say',barId:seed,digest:start.digest,say:'1'})}))
        expect((await hiddenPlant.json()).play.refused).toBeTruthy()
        const plants=await physical(seed,start.digest,'plant',chosen-1) as Array<Awaited<ReturnType<typeof playSayStored>>>
        expect(plants.filter(p => !p.refused)).toHaveLength(1)
        if (seed === seeds[0]) expect(await loadSeeds(b, homeId, ids[0])).toEqual([])
        let read = await playReadStored(b, ids[0], game)
        const slot = read.recorded!.sourcePlot!.slot
        expect((await loadFarm(b, homeId, ids[0])).slots[String(slot)].plant?.barId).toBe(seed)
        expect((await loadFarm(b, homeId, ids[1])).slots[String(slot)]).toBeUndefined()
        for (const [i, say] of ['q1: test cultivation', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed', '1'].entries()) {
          const client = i % 2 ? a : b
          const seen = await playReadStored(client, ids[0], game)
          expect(seen.digest).toBe(read.digest)
          read = await playSayStored(client, ids[0], game, say, seen.digest)
          expect(read.refused).toBeUndefined()
          expect(read.barId).toBe(seed)
        }
        expect(read.phase).toBe('refined')
        expect((await playSayStored(a, ids[0], game, 'new_bar', read.digest)).refused).toBeTruthy()
        const row = await a.customBar.findUniqueOrThrow({ where: { id: seed } })
        expect(row).toMatchObject({ id: seed, rootId: original.rootId, title: original.title,
          description: original.description, type: original.type, creatorId: original.creatorId, visibility: original.visibility,
          campaignRef: original.campaignRef, gardenId: 'personal:' + ids[0] })
        if(seed===seeds[4])expect(JSON.parse(row.inputs)).toMatchObject(JSON.parse(original.inputs))
        else expect(JSON.parse(row.inputs)[0]).toEqual(JSON.parse(attachments)[0])
        expect(row.inputs).not.toContain('test cultivation')
      }
      // Exercise real authenticated Homestead HTTP actions, advancing only the disposable test clock.
      const startDay = now.slice(0, 10)
      session.player = { id: ids[0] }
      const getPlay = async (seed: string) => (await (await GET(new Request(routeUrl + '?barId=' + seed))).json()).play
      const say = async (seed: string, digest: string, move: string) => POST(new Request(routeUrl, { method: 'POST', body: JSON.stringify({ action: 'say', barId: seed, digest, say: move }) }))
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        for (let i = 0; i < 7; i++) {
          const day = new Date(Date.parse(startDay + 'T00:00:00Z') + i * 86400000 + 43200000)
          vi.setSystemTime(day)
          for (const seed of seeds) {
            const current = await getPlay(seed)
            expect(current.moves.map((m: { id: string }) => m.id)).toContain('water_plot')
            if (i === 0) {
              const early = await say(seed, current.digest, 'pick_fruit')
              expect((await early.json()).play.refused).toBeTruthy()
              session.player = { id: ids[1] }
              expect((await say(seed, current.digest, 'water_plot')).status).toBe(404)
              session.player = { id: ids[0] }
            }
            const watered = await say(seed, current.digest, 'water_plot')
            expect(watered.status).toBe(200)
            expect((await watered.json()).play.refused).toBeUndefined()
            expect((await (await say(seed, current.digest, 'water_plot')).json()).play.refused).toBeTruthy()
          }
        }
        for (const seed of seeds) {
          const ready = await getPlay(seed)
          expect(ready.moves.map((m: { id: string }) => m.id)).toEqual(['pick_fruit'])
          const results = await Promise.all([say(seed, ready.digest, 'pick_fruit'), say(seed, ready.digest, 'pick_fruit')])
          const replies = await Promise.all(results.map(r => r.json()))
          expect(replies.filter(r => r.ok && !r.play.refused)).toHaveLength(1)
          const farm = await loadFarm(b, homeId, ids[0])
          const harvests = farm.harvests.filter(h => h.fromBarId === seed)
          expect(harvests).toHaveLength(1)
          const harvestId = harvests[0].id!
          expect(harvests[0].sourcePlot?.slot).toBe([3,7,11,17,21][seeds.indexOf(seed)])
          expect((await getPlay(seed)).moves).toEqual([])
          expect((await acceptFarmFruit(b, { gardenId: homeId, playerId: ids[1], harvestId })).ok).toBe(false)
          const accepted = await acceptFarmFruit(b, { gardenId: homeId, playerId: ids[0], harvestId })
          if (seed === seeds[0]) {
            expect(accepted).toMatchObject({ ok: false, reason: 'Finish the campaign Show Up to receive this native fruit.' })
            continue
          }
          expect(accepted.ok).toBe(true)
          if (!accepted.ok) throw new Error(accepted.reason)
          expect(accepted.receipt.sourceBarId).toBe(seed)
          expect(await resolveAcceptedFruit(a, accepted.receipt.id, ids[0])).toMatchObject({ ok: true })
          expect(await acceptFarmFruit(a, { gardenId: homeId, playerId: ids[0], harvestId })).toMatchObject({ ok: true, replayed: true })
        }
      } finally { vi.useRealTimers() }
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originSource: 'farm' } })).toBe(seeds.length)
      expect(await a.fruitReceipt.count({ where: { ownerPlayerId: ids[0] } })).toBe(seeds.length-1)
      expect(await a.customBar.count({ where: { creatorId: ids[0] } })).toBe(seeds.length+1)
      expect(await a.vibulon.count({ where: { ownerId: ids[0], originSource: 'bar_mint' } })).toBe(0)
    } finally {
      await a.fruitReceipt.deleteMany({ where: { ownerPlayerId: { in: ids } } })
      await a.betweenGarden.deleteMany({ where: { id: homeId } })
      await a.vibulonMark.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulonEvent.deleteMany({ where: { playerId: { in: ids } } })
      await a.vibulon.deleteMany({ where: { ownerId: { in: ids } } })
      await a.customBar.deleteMany({ where: { creatorId: { in: ids } } })
      await a.player.deleteMany({ where: { id: { in: ids } } })
      await a.invite.deleteMany({ where: { id } })
      await Promise.all([a.$disconnect(), b.$disconnect()])
      vi.unstubAllEnvs()
    }
  }, 120_000)

})
