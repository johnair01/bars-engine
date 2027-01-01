import { sceneDriver } from '@/lib/homestead/__tests__/scene-play'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'
import { newFarm } from '@/lib/between/farm'
import { saveFarm, loadFarm } from '@/lib/between/farm-store'
import { acceptFarmFruit } from '@/lib/fruit/receipts'

const session = vi.hoisted(() => ({ playerId: null as string | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.playerId ? { id: session.playerId } : null }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (key: string) => key === 'bars_player_id' && session.playerId ? { value: session.playerId } : undefined }) }))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('Commons seed-to-pick-and-accept seam on disposable PostgreSQL', () => {
  it.each(['commons', 'homestead'] as const)('plays the real owned %s route, binds the existing campaign frame and accepts only the native picked witness', async (kind) => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    vi.stubEnv('MCP_PRIVATE_BAR_KEY', 'ab'.repeat(32))
    const { db } = await import('@/lib/db')
    const seedRoute = await import('@/app/api/creations/quest-seed/route')
    const playRoute = await import('@/app/api/creations/quest-seed/play/route')
    const homeRoute = await import('@/app/api/homestead/route')
    const { logMoveTool } = await import('@/lib/mcp/council-route-core-b')
    const fruitRoute = await import('@/app/api/between/fruit/route')
    const { NextRequest } = await import('next/server')
    const id = randomUUID(), player = id + '-a', other = id + '-b', campaign = id + '-campaign', ticket = id + '-t'
    const base = 'https://local.invalid/api/creations/quest-seed'
    const post = (path: string, body: unknown) => new Request(base + path, { method: 'POST', headers: { origin: 'https://local.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const log = async (args: Record<string, unknown>, actor = player) => {
      const r = await logMoveTool({ ticket, dry: false, ...args }, { via: 'oauth', playerId: actor, clientId: 'local-test', scope: 'council', access: 'admin' })
      const raw = (r.content[0] as { text: string }).text
      return { ok: !r.isError, raw, data: r.isError ? null : JSON.parse(raw) }
    }
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [player, other].map(p => ({ id: p, name: 'Local test principal', contactType: 'email', contactValue: p+'@example.invalid', inviteId: id })) })
      await db.instance.create({ data: { slug: campaign, name: 'Local campaign plot', domainType: 'campaign', campaignRef: campaign } })
      await db.campaign.create({ data: { id: campaign, slug: campaign, name: 'Local campaign plot', createdBy: { connect: { id: player } }, instance: { connect: { slug: campaign } } } })
      // Native campaign and quest fixture, not a move or a fruit witness.
      await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: campaign,
        data: { title: 'Local campaign plot', kind: 'research', barType: 'campaign', body: 'An existing test campaign plot' }, source: 'test-campaign' } })
      await db.workTicket.create({ data: { id: ticket, sourceKey: 'test:' + id, title: 'Local native quest', brief: 'Play actual carried seed',
        basis: { campaign: 'record:' + campaign }, lanes: ['chatgpt'], lane: 'chatgpt' } })
      session.playerId = player
      let seedId: string
      if (kind === 'commons') {
        const award = await seedRoute.POST(post('', { quest: 'commons-first-forging', intention: 'A life with poignance' }))
        expect(award.status).toBe(201)
        seedId = (await award.json()).seed.id
      } else {
        seedId = 'c' + randomUUID().replace(/-/g, '').slice(0, 24)
        await db.customBar.create({ data: { id: seedId, rootId: seedId, creatorId: player, title: 'Original development BAR', description: 'A test source', type: 'insight', status: 'active', visibility: 'campaign', campaignRef: campaign } })
        const home = id + '-home'
        await db.betweenGarden.create({ data: { id: home, startedById: player, inviteToken: home, data: { kind: 'home' } } })
        await saveFarm(db, home, player, newFarm())
      }
      const frame = 'bar:' + seedId
      const homeURL = 'https://local.invalid/api/homestead'
      const get = () => kind === 'commons' ? playRoute.GET(new Request(base + '/play?seedId=' + seedId)) : homeRoute.GET(new Request(homeURL + '?barId=' + seedId))
      const say = async (digest: string, pick: string, campaignId?: string) => {
        const req = kind === 'commons' ? post('/play', { seedId, action: 'say', say: pick, digest, campaignId }) : new Request(homeURL, { method: 'POST', body: JSON.stringify({ barId: seedId, action: 'say', say: pick, digest }) })
        return (await (await (kind === 'commons' ? playRoute.POST(req) : homeRoute.POST(req))).json()).play as PlayAnswer
      }
      const first = (await (await get()).json()).play
      const physical = sceneDriver(homeRoute.POST, homeURL)
      let play = kind === 'commons' ? await say(first.digest, 'plant', campaign) : (await physical(seedId, first.digest, 'till', 3))[0] as PlayAnswer
      if (kind === 'homestead') {
        expect(play.moves.map(m => m.id)).toEqual(['inspect'])
        expect((play as unknown as { placementCandidates: { id: string }[] }).placementCandidates.map(m => m.id)).toEqual(['plant:3'])
        play = (await physical(seedId, play.digest, 'plant', 3))[0] as PlayAnswer
      }
      expect(play.refused).toBeUndefined()
      const show = { move: 'showUp', result: 'Local route made and used the seed', bar: seedId, frame, builds: ['bar:' + seedId], shows: [kind === 'commons' ? base + '/play?seedId=' + seedId : homeURL + '?barId=' + seedId], reached: 'picked', skipped: [{ move: 'cleanUp', reason: 'No block in qualification fixture' }, { move: 'growUp', reason: 'No new capability required in qualification fixture' }] }
      expect((await log(show)).ok).toBe(false)
      expect(await db.fruitMoveWitness.count({ where: { sourceBarId: seedId } })).toBe(0)
      const wake = await log({ move: 'wakeUp', result: 'Read owned planted seed', frame, parentFrame: 'root', cites: ['bar:' + seedId, 'ticket:' + ticket] })
      expect(wake.ok, wake.raw).toBe(true)
      const open = await log({ move: 'openUp', result: 'Choose existing plot', frame, unpacking: {
        q1: { answer: 'A life with poignance', sources: ['ticket:' + ticket] }, q2: [{ feeling: 'Peace', origin: 'reported' }],
        q3: { answer: 'The seed needs tending', sources: ['ticket:' + ticket] }, q4: [{ feeling: 'Anxiety', origin: 'reported' }],
        q5: [{ feeling: 'Peace', logic: 'Tend it' }, { feeling: 'Anxiety', logic: 'A plot exists' }], q6: { answer: 'None' }
      }, plot: { domain: 'SKILLFUL_ORGANIZING', campaign: 'record:' + campaign }, options: [{ option: 'Use existing plot', state: 'offered', why: 'It carries this seed' }] })
      expect(open.ok, open.raw).toBe(true)
      const early = await log(show)
      expect(early.ok, early.raw).toBe(false)
      expect(early.raw).toContain('Complete the native cultivation')
      for (const pick of ['q1: A life with poignance', 'q2: poignance', 'q4: apathy', 'earth_water', '1: noticed progress', '1']) {
        const reload = (await (await get()).json()).play
        expect(reload.digest).toBe(play.digest)
        play = await say(reload.digest, pick)
        expect(play.refused).toBeUndefined()
      }
      expect(play.phase).toBe('refined')
      expect(await db.fruitMoveWitness.count({ where: { sourceBarId: seedId } })).toBe(0)
      if (kind === 'homestead') {
        const premature = await log(show)
        expect(premature.ok, premature.raw).toBe(false)
        expect(premature.raw).toContain('Pick the actual ripe plant')
        const start = new Date().toISOString().slice(0, 10)
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
          const day0 = Date.parse(start + 'T12:00:00Z')
          const day4 = day0 + 4 * 86400000
          vi.setSystemTime(new Date(day4))
          const blocked=(await (await get()).json())
          expect(blocked.repairAdventure).toMatchObject({mode:'blocked',reason:'incomplete_search'})
          const story=await db.twineStory.create({data:{title:'Fixture repair adventure',sourceText:'local fixture',isPublished:true,createdById:player,parsedJson:JSON.stringify({startPassage:'Start',passages:[{name:'Start',links:[{label:'Inspect the weed',target:'Clear'}]},{name:'Clear',links:[{label:'Witness the repair',target:'END_REPAIR'}]},{name:'END_REPAIR',links:[]}]})}})
          const child=await db.customBar.create({data:{creatorId:player,claimedById:player,title:'Existing repair child',description:'Fixture of owned previously authored quest',type:'vibe',visibility:'private',status:'active',parentId:seedId,rootId:seedId,sourceBarId:seedId,moveType:'cleanUp',campaignRef:campaign,twineStoryId:story.id,reward:0,completionEffects:JSON.stringify({questSource:'free_nested_move'}),inputs:'[]'}})
          await db.playerQuest.create({data:{playerId:player,questId:child.id,status:'assigned'}})
          const readOffer=async()=> (await (await get()).json()).repairAdventure
          const offer=await readOffer();expect(offer).toMatchObject({mode:'enter',childId:child.id})
          const select=async(action:string,digest:string)=>homeRoute.POST(new Request(homeURL,{method:'POST',body:JSON.stringify({barId:seedId,action,digest})}))
          expect((await select('enter_repair','f'.repeat(64))).status).toBe(409)
          session.playerId=other;expect((await select('enter_repair',offer.digest)).status).toBe(404);session.playerId=player
          const enter=await select('enter_repair',offer.digest);expect(enter.status,JSON.stringify(await enter.clone().json())).toBe(200)
          const entered=await enter.json();expect(entered).toMatchObject({mode:'entered'})
          expect((await select('enter_repair',offer.digest)).status).toBe(409)
          const paused=await readOffer();expect(paused).toMatchObject({mode:'resume',runId:entered.runId,complete:false})
          const resumed=await select('resume_repair',paused.digest);expect(resumed.status).toBe(200)
          expect(await resumed.json()).toMatchObject({mode:'resumed',runId:entered.runId,path:entered.path})
          const {repairReturnForRun}=await import('@/app/api/homestead/repair-adventure')
          const heldRun=await db.twineRun.findUniqueOrThrow({where:{id:entered.runId}})
          expect(repairReturnForRun(heldRun,player,story.id,child.id)).toBe('/board/homestead?barId='+seedId)
          expect(repairReturnForRun(heldRun,other,story.id,child.id)).toBeNull()
          const {advanceRun}=await import('@/actions/twine')
          expect(await advanceRun(story.id,'END_REPAIR',child.id)).toMatchObject({error:'Invalid link from current passage'})
          expect(await advanceRun(story.id,'Clear',child.id)).toMatchObject({success:true,questCompleted:false})
          expect(await advanceRun(story.id,'END_REPAIR',child.id)).toMatchObject({success:true,questCompleted:true})
          const prematureReturn=await readOffer();expect(prematureReturn).toMatchObject({mode:'resume',complete:true,cleared:false})
          expect((await select('return_repair',prematureReturn.digest)).status).toBe(422)
          expect(await db.twineRun.count({where:{playerId:player,questId:child.id}})).toBe(1)
          const material = async (action: string, line?: string) => {
            // A concurrent serializable writer can invalidate even a just-read offer.
            // Play its actual 409 recovery: re-read, require the same bound action
            // (its ID hashes target, material, and quantity), and use the fresh digest.
            // A changed/missing offer, any other refusal, or a third conflict still fails.
            let originalOfferId: string | undefined
            for (let attempt = 0; attempt < 3; attempt++) {
              const { soil } = await (await get()).json()
              const offer = soil.materialOffers.find((m: { action: string }) => m.action === action)
              expect(offer, action).toBeDefined()
              originalOfferId ??= offer.id
              expect(offer.id, 'Refreshed offer must retain the original action binding').toBe(originalOfferId)
              const response = await homeRoute.POST(new Request(homeURL, { method: 'POST', body: JSON.stringify({ action: 'material', digest: soil.materialDigest, offerId: offer.id, line }) }))
              const result = await response.json()
              if (attempt < 2 && response.status === 409 && result.error === 'Farm changed. Read your current material offers.') continue
              expect(response.status, JSON.stringify(result)).toBe(200)
              return result
            }
            throw new Error('Material offer recovery exhausted')
          }
          const weed = await material('harvest_weed', 'I cleared the plot to return to this BAR')
          expect(weed.materialReceipt.source).toMatchObject({ barId: seedId, slot: 3 })
          const returnedOffer=await readOffer();expect(returnedOffer).toMatchObject({mode:'return',complete:true,cleared:true})
          const back=await select('return_repair',returnedOffer.digest);expect(back.status,JSON.stringify(await back.clone().json())).toBe(200)
          expect(await back.json()).toMatchObject({mode:'returned',barId:seedId,slot:3})
          expect((await select('return_repair',returnedOffer.digest)).status).toBe(409)
          expect((await db.twineRun.findUnique({where:{id:entered.runId}}))?.cyoaState).toContain('\"returned\":true')
          expect(await db.fruitMoveWitness.count({where:{sourceBarId:seedId}})).toBe(0)
          await material('deposit_compost')
          vi.setSystemTime(new Date(day4 + 41000))
          const compost = await material('collect_compost')
          expect(compost.materialReceipt.quantity).toBe(3)
          const fertilizer = await material('fertilize')
          expect(fertilizer.materialReceipt.target).toMatchObject({ barId: seedId, slot: 3 })
          for (let i = 1; i < 7; i++) {
            vi.setSystemTime(new Date(day4 + 41000 + i * 86400000))
            const fresh = (await (await get()).json()).play
            expect(fresh.moves.map((m: { id: string }) => m.id)).toContain('water_plot')
            play = await say(fresh.digest, 'water_plot')
            expect(play.refused).toBeUndefined()
          }
          const ready = (await (await get()).json()).play
          expect(ready.moves.map((m: { id: string }) => m.id)).toEqual(['pick_fruit'])
          play = await say(ready.digest, 'pick_fruit')
          expect(play.refused).toBeUndefined()
          const farm = await loadFarm(db, id + '-home', player)
          expect(farm.harvests[0].fertilizer).toHaveLength(1)
          expect(await acceptFarmFruit(db, { playerId: player, gardenId: id + '-home', harvestId: farm.harvests[0].id! })).toMatchObject({ ok: false, reason: 'Finish the campaign Show Up to receive this native fruit.' })
        } finally { vi.useRealTimers() }
      }
      const foreign = await log(show, other)
      expect(foreign.ok, foreign.raw).toBe(false)
      // Refused for whose seed it is, not for a field the record left out.
      expect(foreign.raw).not.toContain('(builds)')
      const picked = await log(show)
      expect(picked.ok, picked.raw).toBe(true)
      expect(picked.data.fruitSource).toBe(picked.data.docId)
      const moveRecordId = picked.data.fruitSource
      expect(await db.fruitMoveWitness.findUnique({ where: { moveRecordId } })).toMatchObject({ ticketId: ticket, sourceBarId: seedId, ownerPlayerId: player })
      const fruitURL = 'https://local.invalid/api/between/fruit'
      const accept = () => fruitRoute.POST(new NextRequest(fruitURL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moveRecordId }) }))
      session.playerId = other
      expect((await accept()).status).toBe(422)
      session.playerId = player
      if (kind === 'homestead') {
        const offered = (await (await get()).json())
        expect(offered.nativeFruit).toMatchObject({ moveRecordId, receipt: null })
        const acceptHome = () => homeRoute.POST(new Request(homeURL, { method: 'POST', body: JSON.stringify({ barId: seedId, action: 'accept_fruit', digest: offered.play.digest, moveRecordId }) }))
        session.playerId = other
        expect((await acceptHome()).status).toBe(404)
        session.playerId = player
        const result = await acceptHome()
        expect(result.status).toBe(200)
        expect((await result.json()).nativeFruit.receipt).toMatchObject({ fruit: { type: 'development-fruit', appearance: 'generic-pod' } })
      }
      const firstFruit = await accept()
      expect(firstFruit.status).toBe(kind === 'homestead' ? 200 : 201)
      const accepted = await firstFruit.json()
      expect(accepted).toMatchObject({ replayed: kind === 'homestead', receipt: { sourceBarId: seedId, ownerPlayerId: player, fruit: { type: 'development-fruit', appearance: 'generic-pod' } } })
      const readFruit = () => fruitRoute.GET(new NextRequest(fruitURL + '?id=' + accepted.receipt.id))
      const stored = await readFruit()
      expect(stored.status).toBe(200)
      expect(await stored.json()).toMatchObject({ id: accepted.receipt.id, sourceBarId: seedId, ownerPlayerId: player, materialSha256: accepted.receipt.materialSha256, fruit: { type: 'development-fruit', appearance: 'generic-pod' } })
      session.playerId = other
      expect((await readFruit()).status).toBe(404)
      session.playerId = player
      const repeated = await accept()
      expect(repeated.status).toBe(200)
      expect(await repeated.json()).toMatchObject({ replayed: true, receipt: { id: accepted.receipt.id } })
      expect((await log(show)).data.fruitSource).toBe(moveRecordId)
      expect(await db.fruitReceipt.count({ where: { sourceBarId: seedId } })).toBe(1)
    } finally {
      await db.$disconnect()
      session.playerId = null
      vi.unstubAllEnvs()
    }
  }, 60_000)
})
