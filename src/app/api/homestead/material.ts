/** Material picks share the existing authenticated Homestead soil store and exactly one farm write fence.
 * GET previews pure reducer actions; POST accepts only an offered action at the current owner-bound digest.
 * No caller clock, actor, target or material quantity is authoritative.
 */
import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { canonical } from '@/lib/cultivation/chat/play'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'
import { readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { readOwnedSavedSoil, saveOwnedSoilIfCurrent } from '@/lib/between/farm-store'
import * as F from '@/lib/between/farm'
import { proofFor } from '@/lib/homestead/marked-weeds'
import { markCoins, withCoinIds } from '@/lib/economy/coin-marks'

type Tx = Prisma.TransactionClient
type Db = PrismaClient
type Saved = NonNullable<Awaited<ReturnType<typeof readOwnedSavedSoil>>>
type Action = 'cut_weed' | 'harvest_weed' | 'deposit_compost' | 'collect_compost' | 'fertilize'
type Offer = { id: string; action: Action; slot?: number; weedId?: string; barId?: string; materialId?: string; batchId?: string; maturity?: F.CompostMaturity; quantity?: number; line: string; needs: 'text' | 'none' }
type Draft = Omit<Offer, 'id'>
const hash = (x: unknown) => createHash('sha256').update(canonical(x)).digest('hex')
const offered = (x: Draft): Offer => ({ ...x, id: 'material-' + hash(x) })
const gameFor = (id: string) => ordinarySourceId('bar-native-' + id) ? 'bar-native-' + id : null

function act(farm: F.Farm, o: Offer|Draft, line: string, now: Date): F.Result {
  const today = now.toISOString().slice(0, 10)
  const ms = now.getTime()
  switch (o.action) {
    case 'cut_weed': return F.cutMarkedWeed(farm, o.slot!, o.weedId!, line, today)
    case 'harvest_weed': return F.harvestWeed(farm, o.slot!, o.barId!, line, today)
    case 'deposit_compost': return F.depositCompost(farm, o.materialId!, ms)
    case 'collect_compost': return F.collectCompost(farm, o.batchId!, ms)
    case 'fertilize': return F.fertilize(farm, o.slot!, o.barId!, o.materialId!, ms)
  }
}

/** Bind plant targets to an authenticated native source, not merely a similar-looking crop or forged slot. */
async function state(db: Tx | Db, saved: Saved, now: Date) {
  const day = now.toISOString().slice(0, 10)
  const farm = F.settle(saved.farm, day)
  const materials = F.materialSatchelOf(farm)
  const compost = F.compostHeapOf(farm)
  const materialOffers: Offer[] = []
  const bindingRevisions: Record<string, string> = {}
  const add = (draft: Draft) => {
    // Pure preview only; the actual player wording is required at commit.
    const preview = act(farm, draft, 'Preview of an explicit harvest', now)
    if (!preview.ok) return
    // A collection quote changes whenever its yield/maturity changes, but not each clock tick.
    const receipt = preview.materialReceipt
    if (draft.action === 'collect_compost' && receipt?.stage === 'collect') {
      draft = {...draft, maturity:receipt.maturity, quantity:receipt.quantity,
        line:'Collect ' + receipt.quantity + ' fertilizer (' + receipt.maturity + ' compost)'}
    }
    materialOffers.push(offered(draft))
  }
  // A marked weed is offered to the sickle only once its owner's Clean Up has shown the cause is gone.
  for (const { slot, weed } of F.marked(farm)) if ((await proofFor(db, saved.playerId, weed)).ok)
    add({ action:'cut_weed', slot, weedId:weed.id, line:'Cut this weed: ' + weed.title + ' (' + F.RECLEAR_COST + ' mana)', needs:'text' })
  for (const [key, plot] of Object.entries(farm.slots)) {
    const slot = Number(key), plant = plot.plant
    if (!Number.isInteger(slot) || slot < 0 || slot >= F.SLOTS || !plant || plant.ripe) continue
    if (plot.state !== 'weeded' && !materials.some(m=>m.kind==='fertilizer')) continue
    const game = gameFor(plant.barId)
    if (!game) continue
    const round = await readNativeRound(db, saved.playerId, game, 1)
    const claimedPlot = round?.payload.sourcePlot
    if (!round || round.id !== plant.barId || round.payload.sourceSeedId !== plant.barId ||
        claimedPlot?.homeId !== saved.homeId || claimedPlot.slot !== slot || claimedPlot.plantedAt !== plant.plantedAt) continue
    bindingRevisions[key] = hash(round.revision)
    if (plot.state === 'weeded') add({ action:'harvest_weed', slot, barId:plant.barId, line:'Harvest this weed (' + F.RECLEAR_COST + ' mana)', needs:'text' })
    for (const m of materials) if (m.kind === 'fertilizer')
      add({action:'fertilize',slot,barId:plant.barId,materialId:m.id,line:'Apply this fertilizer to the BAR',needs:'none'})
  }
  for (const m of materials) if (m.kind === 'biomass') add({ action:'deposit_compost', materialId:m.id, line:'Deposit weed material in the heap', needs:'none' })
  for (const b of compost) add({ action:'collect_compost', batchId:b.id, line:'Collect fertilizer from the heap', needs:'none' })
  materialOffers.sort((a,b)=>a.id.localeCompare(b.id))
  const materialDigest = hash([saved.playerId,saved.homeId,saved.revision.toISOString(), saved.raw, day, bindingRevisions, materialOffers])
  const projection = {
    mana:farm.mana, plots:Object.fromEntries(Object.entries(farm.slots).map(([k,s]) => [k, {
      state:s.state, barId:s.plant?.barId ?? null, ripe:s.plant?.ripe ?? false, days:s.plant?.tendedDays ?? 0,
      fertilizerApplied:s.plant?.fertilizer?.length ?? 0,
      ...(s.weeds?.length ? { weeds: s.weeds.map(w => ({ id:w.id, title:w.title, times:w.times })) } : {}),
    }])),
    harvests:farm.harvests.map(h=>({id:h.id,fromBarId:h.fromBarId})),
    materials:materials.map(m=>({id:m.id,kind:m.kind,quantity:m.quantity})),
    compost:compost.map(b=>({id:b.id,biomass:b.biomass,maturity:F.compostMaturity(b,now.getTime())})),
    materialDigest, materialOffers,
  }
  return { farm, materialOffers, materialDigest, projection }
}

export async function materialSoilFor(db: Db, playerId: string, now = new Date()) {
  const saved = await readOwnedSavedSoil(db, playerId)
  return saved ? (await state(db,saved,now)).projection : null
}

class Changed extends Error {}
type Fail = { ok:false; error:string; status:400|409|422 }
type Picked = { ok:true; soil:Awaited<ReturnType<typeof materialSoilFor>>; materialReceipt:{
  stage: unknown; ownerId: string; homeId: string; savedBefore:string; savedAfter:string; mint:number; coinIds:string[];
  [key:string]:unknown
} }
const fail = (status:Fail['status'], error:string):Fail => ({ok:false,error,status})

export async function materialPick(db: Db, playerId: string, request: { digest:string; offerId:unknown; line?:unknown }):Promise<Fail|Picked> {
  if (typeof request.offerId !== 'string' || !/^material-[a-f0-9]{64}$/.test(request.offerId)) return fail(400,'Choose an offered material action.')
  try {
    return await db.$transaction(async tx=>{
      const observed = await readOwnedSavedSoil(tx,playerId)
      if (!observed) return fail(409,'Your saved soil is not available.')
      const now = new Date() // server, after holding this transaction; no caller-supplied date
      const current = await state(tx,observed,now)
      if (current.materialDigest !== request.digest) return fail(409,'Farm changed. Read your current material offers.')
      const offer = current.materialOffers.find(o=>o.id===request.offerId)
      if (!offer) return fail(422,'That material action is not offered here.')
      if (offer.needs==='text' && (typeof request.line!=='string' || !request.line.trim() || request.line.length>280)) return fail(400,offer.action==='cut_weed' ? 'Name what this weed blocked before you cut it.' : 'Name what kept you away before harvesting this weed.')
      const result = act(current.farm,offer,typeof request.line==='string'?request.line:'',now)
      if (!result.ok || !result.materialReceipt) return fail(422,result.why ?? 'That material action did not occur.')
      // Preserve existing farm return reward and budget, in the same transaction as its existing CAS.
      if (result.mint !== (offer.action==='harvest_weed' || offer.action==='cut_weed' ? 1 : 0)) throw new Error('Unexpected material mint')
      const today = now.toISOString().slice(0,10)
      const next = F.credit(result.farm,result.mint,today)
      if (!await saveOwnedSoilIfCurrent(tx,playerId,observed,next)) throw new Changed()
      const coins = withCoinIds(Array.from({length:result.mint},()=>({
        ownerId:playerId, originSource:'farm', originId:offer.action==='cut_weed' ? 'farm-weed-'+offer.weedId : 'farm-'+offer.slot+'-'+today, originTitle:'Farm return',
      })))
      if (coins.length) {
        await tx.vibulon.createMany({data:coins})
        await markCoins(tx,coins,'minted',{playerId,place:'farm'})
      }
      const saved = await readOwnedSavedSoil(tx,playerId)
      if (!saved) throw new Changed()
      const after = await state(tx,saved,now)
      return {ok:true,soil:after.projection,materialReceipt:{...result.materialReceipt,
        ownerId:playerId, homeId:saved.homeId, savedBefore:observed.revision.toISOString(),
        savedAfter:saved.revision.toISOString(), mint:result.mint, coinIds:coins.map(c=>c.id)},
      }
    },{isolationLevel:'Serializable'})
  } catch(err) {
    if (err instanceof Changed || (err as {code?:string}).code === 'P2034') return fail(409,'Farm changed. Read your current material offers.')
    throw err
  }
}
