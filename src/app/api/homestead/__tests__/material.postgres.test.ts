import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
const auth = vi.hoisted(()=>({ current: null as {id:string}|null }))
vi.mock('@/lib/auth',()=>({getCurrentPlayer:vi.fn(async()=>auth.current)}))
vi.mock('@/lib/db',async()=>{const {PrismaClient}=await import('@prisma/client');return {db:new PrismaClient()}})
import { db } from '@/lib/db'
import { GET,POST } from '../route'
import * as F from '@/lib/between/farm'
import { loadFarm,saveFarm } from '@/lib/between/farm-store'
import { readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { sceneDriver } from '@/lib/homestead/__tests__/scene-play'
const url='https://example.test/api/homestead'
const get=async(barId?:string)=>{const r=await GET(new Request(url+(barId?'?barId='+barId:'')));return {status:r.status,body:await r.json()}}
const post=async(body:unknown,origin='https://example.test')=>{const r=await POST(new Request(url,{method:'POST',headers:{origin},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}}
const material=(digest:string,offerId:string,extra={})=>({action:'material',digest,offerId,...extra})
const day0=Date.parse('2026-12-20T12:00:00Z')
const day=86400000
describe.skipIf(process.env.BARS_HOMESTEAD_MATERIAL_DB_TEST !== '1')('authenticated Homestead material route on disposable PostgreSQL',()=>{
 it('plants exact original, quest BAR, then harvests, deposits, matures, collects and applies with one owner and original source',async()=>{
   const u=new URL(process.env.DATABASE_URL??'');if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname))throw Error('local db only')
   const run=randomUUID(), owner=run+'-owner', foreign=run+'-foreign', home=run+'-home', other=run+'-other'
   const seed='c'+run.replace(/-/g,'').slice(0,24)
   vi.stubEnv('MCP_PRIVATE_BAR_KEY','ab'.repeat(32));vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(day0)
   try {
     await db.invite.create({data:{id:run,token:run}})
     await db.player.createMany({data:[owner,foreign].map(id=>({id,name:'Synthetic material witness',contactType:'email',contactValue:id+'@example.invalid',inviteId:run}))})
     await db.customBar.create({data:{id:seed,rootId:seed,creatorId:owner,title:'Synthetic original BAR',description:'Retained source',type:'quest',status:'active',visibility:'private',inputs:JSON.stringify([{type:'text',label:'Keep this attachment'}])}})
     await db.betweenGarden.createMany({data:[[home,owner],[other,foreign]].map(([id,startedById])=>({id,startedById,inviteToken:id,data:{kind:'home'}}))})
     const soil=F.till(F.newFarm(),3,new Date().toISOString()).farm
     await saveFarm(db,home,owner,soil);await saveFarm(db,other,foreign,soil)
     auth.current=null;expect((await get()).status).toBe(401)
     auth.current={id:owner};const initial=await get(seed);expect(initial.status).toBe(200)
     const unlanded=await post({action:'say',barId:seed,digest:initial.body.play.digest,say:'plant:3'})
     expect(unlanded.status).toBe(200);expect(unlanded.body.play.refused).toContain('approach and seed landing')
     expect((await loadFarm(db,home,owner)).slots['3'].plant).toBeNull()
     const seen=await get(seed)
     const [plant]=await sceneDriver(POST,url)(seed,seen.body.play.digest,'plant',3)
     expect(plant.refused).toBeUndefined()
     expect(plant.barId).toBe(seed);expect(plant.plot).toBe(3)
     vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(day0+4*day)
     const before=await get()
     expect(before.status,JSON.stringify(before.body)).toBe(200)
     expect(before.body.soil.plots['3'].state).toBe('weeded')
     const d=before.body.soil.materialDigest, h=before.body.soil.materialOffers.find((o:any)=>o.action==='harvest_weed')
     expect(h).toMatchObject({slot:3,barId:seed})
     expect((await post(material(d,h.id,{line:'test'}),'https://else.test')).status).toBe(403)
     auth.current={id:foreign};expect((await get(seed)).status).toBe(404)
     expect((await post(material(d,h.id,{playerId:owner,line:'stolen'}))).status).toBe(409)
     auth.current={id:owner};expect((await post(material(d,'material-'+'f'.repeat(64),{line:'forged'}))).status).toBe(422)
     expect((await post(material(d,h.id))).status).toBe(400)
     const concurrent=await Promise.all([post(material(d,h.id,{line:'I returned',playerId:foreign})),post(material(d,h.id,{line:'duplicate'}))])
     expect(concurrent.map(x=>x.status).sort()).toEqual([200,409])
     const harvested=concurrent.find(x=>x.status===200)!.body
     expect(harvested.materialReceipt).toMatchObject({ownerId:owner,homeId:home,stage:'harvest',source:{barId:seed,slot:3},mint:1,quantity:1})
     expect(harvested.materialReceipt.coinIds).toHaveLength(1)
     expect(harvested.materialReceipt.savedBefore).not.toBe(harvested.materialReceipt.savedAfter)
     expect(harvested.soil.materials).toEqual([{id:harvested.materialReceipt.materialId,kind:'biomass',quantity:1}])
     expect((await get()).body.soil.materialDigest).toBe(harvested.soil.materialDigest)
     expect((await post(material(harvested.soil.materialDigest,h.id,{line:'fresh duplicate'}))).status).toBe(422)
     let s=(await get()).body.soil
     const deposit=s.materialOffers.find((o:any)=>o.action==='deposit_compost')
     const deposited=await post(material(s.materialDigest,deposit.id,{nowMs:day0+100*day}))
     expect(deposited.status,JSON.stringify(deposited.body)).toBe(200)
     expect(deposited.body.materialReceipt).toMatchObject({stage:'deposit',source:{barId:seed,slot:3},ownerId:owner,mint:0})
     expect(deposited.body.soil.materials).toEqual([])
     expect(deposited.body.soil.compost[0].maturity).toBe('fresh')
     expect(deposited.body.soil.materialOffers.some((o:any)=>o.action==='collect_compost')).toBe(false)
     expect((await post(material(deposited.body.soil.materialDigest,'material-'+'a'.repeat(64),{nowMs:day0+100*day}))).status).toBe(422)
     vi.setSystemTime(day0+4*day+11000)
     const early=(await get()).body.soil
     const earlyOffer=early.materialOffers.find((o:any)=>o.action==='collect_compost')
     expect(earlyOffer).toMatchObject({maturity:'early',quantity:1})
     vi.setSystemTime(day0+4*day+26000)
     const active=(await get()).body.soil
     const activeOffer=active.materialOffers.find((o:any)=>o.action==='collect_compost')
     expect(activeOffer).toMatchObject({maturity:'active',quantity:2})
     expect(activeOffer.id).not.toBe(earlyOffer.id)
     expect((await post(material(early.materialDigest,earlyOffer.id))).status).toBe(409)
     vi.setSystemTime(day0+4*day+41000)
     s=(await get()).body.soil
     expect(s.compost[0].maturity).toBe('fertile')
     expect(s.materialDigest).not.toBe(deposited.body.soil.materialDigest)
     const collect=s.materialOffers.find((o:any)=>o.action==='collect_compost')
     expect(collect).toMatchObject({maturity:'fertile',quantity:3})
     expect(collect.id).not.toBe(activeOffer.id)
     expect((await post(material(active.materialDigest,activeOffer.id))).status).toBe(409)
     expect((await post(material(deposited.body.soil.materialDigest,collect.id))).status).toBe(409)
     const collected=await post(material(s.materialDigest,collect.id))
     expect(collected.status,JSON.stringify(collected.body)).toBe(200)
     expect(collected.body.materialReceipt).toMatchObject({stage:'collect',source:{barId:seed,slot:3},quantity:3,maturity:'fertile',ownerId:owner,mint:0})
     expect(collected.body.soil.materials).toHaveLength(3);expect(collected.body.soil.compost).toEqual([])
     expect((await post(material(collected.body.soil.materialDigest,collect.id))).status).toBe(422)
     s=(await get()).body.soil
     const fert=s.materialOffers.find((o:any)=>o.action==='fertilize')
     expect(fert).toMatchObject({slot:3,barId:seed})
     const applied=await post(material(s.materialDigest,fert.id,{slot:99,barId:'not-the-source'}))
     expect(applied.status,JSON.stringify(applied.body)).toBe(200)
     expect(applied.body.materialReceipt).toMatchObject({stage:'apply',ownerId:owner,source:{barId:seed,slot:3},target:{barId:seed,slot:3},mint:0,remainingQuantity:0})
     expect(applied.body.soil.materials).toHaveLength(2)
     expect(applied.body.soil.plots['3']).toMatchObject({barId:seed,fertilizerApplied:1})
     expect((await get(seed)).body.soil.plots['3']).toMatchObject({barId:seed,fertilizerApplied:1})
     expect((await get()).body.soil.plots['3']).toMatchObject({barId:seed,fertilizerApplied:1})
     expect((await post(material(applied.body.soil.materialDigest,fert.id))).status).toBe(422)
     const persisted=await loadFarm(db,home,owner)
     expect(persisted.slots['3'].plant?.barId).toBe(seed);expect(persisted.slots['3'].plant?.fertilizer).toHaveLength(1)
     expect(F.materialSatchelOf(persisted)).toHaveLength(2)
     expect((await readNativeRound(db,owner,'bar-native-'+seed,1))?.payload.sourcePlot?.slot).toBe(3)
     expect((await readNativeRound(db,owner,'bar-native-'+seed,1))?.payload.sourceSeedId).toBe(seed)
     expect(await db.customBar.count({where:{creatorId:owner}})).toBe(1)
     expect(await db.customBar.findUnique({where:{id:seed}})).toMatchObject({id:seed,rootId:seed,creatorId:owner,type:'quest',visibility:'private',title:'Synthetic original BAR',description:'Retained source'})
     expect(await db.vibulon.count({where:{ownerId:owner,originSource:'farm'}})).toBe(1)
     expect(await db.vibulonMark.count({where:{playerId:owner,originSource:'farm',act:'minted'}})).toBe(1)
     expect((await loadFarm(db,other,foreign)).slots['3'].plant).toBe(null)
     const witness={ source:seed, qualification:'local fixture; mock authenticated session; server date controlled; real PostgreSQL route and native planting', stages:[harvested.materialReceipt,deposited.body.materialReceipt,collected.body.materialReceipt,applied.body.materialReceipt], remaining:F.materialSatchelOf(persisted), persistedFertilizer:persisted.slots['3'].plant?.fertilizer, duplicate:true, foreignDenied:true, markCount:1 }
     if(process.env.BARS_MATERIAL_WITNESS_OUT)writeFileSync(process.env.BARS_MATERIAL_WITNESS_OUT,JSON.stringify(witness,null,2))
   } finally {
     auth.current=null;vi.useRealTimers();vi.unstubAllEnvs()
     await db.vibulonMark.deleteMany({where:{playerId:{in:[owner,foreign]}}})
     await db.vibulonEvent.deleteMany({where:{playerId:{in:[owner,foreign]}}})
     await db.vibulon.deleteMany({where:{ownerId:{in:[owner,foreign]}}})
     await db.customBar.deleteMany({where:{creatorId:{in:[owner,foreign]}}})
     await db.betweenPrivate.deleteMany({where:{playerId:{in:[owner,foreign]}}})
     await db.betweenGarden.deleteMany({where:{id:{in:[home,other]}}})
     await db.player.deleteMany({where:{id:{in:[owner,foreign]}}})
     await db.invite.deleteMany({where:{id:run}})
     await db.$disconnect()
   }
 },30000)
})
