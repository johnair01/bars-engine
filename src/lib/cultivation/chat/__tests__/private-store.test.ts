import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { playReadStored, playSayStored, recordPlayReading } from '../store'
import { decodeNativePayload, encodeNativePayload, nativeBarId, readNativeRound, tendNativeRound } from '../native-bar'
const born=vi.hoisted(()=>new Set<string>())
vi.mock('@/lib/vault-limits',()=>({assertCanCreatePrivateDraft:async()=>({ok:true})}))
vi.mock('@/lib/economy/bar-mint',()=>({mintBarVibulon:async(_:unknown,{barId}:{barId:string})=>{born.add(barId);return barId+'-coin'}}))
type Row={id:string;creatorId:string;rootId:string;type:string;visibility:string;inputs:string}
const rows=new Map<string,Row>()
const adapter={
 customBar:{
  async findUnique({where:{id}}:{where:{id:string}}){return rows.get(id)??null},
  async findMany({where}:{where:{creatorId:string;rootId:string;id:{startsWith:string}}}) {
   return [...rows.values()].filter(r=>r.creatorId===where.creatorId&&r.rootId===where.rootId&&r.id.startsWith(where.id.startsWith))
  },
  async createMany({data:[r]}:{data:Row[]}){if(rows.has(r.id))return {count:0};rows.set(r.id,{...r});return {count:1}},
  async updateMany({where,data}:{where:{id:string;creatorId:string;type:string;visibility:string;inputs:string};data:{inputs:string}}){
   const r=rows.get(where.id)
   if(!r||r.creatorId!==where.creatorId||r.type!==where.type||r.visibility!==where.visibility||r.inputs!==where.inputs)return {count:0}
   rows.set(r.id,{...r,...data});return {count:1}
  },
 },
 vibulonMark:{async findFirst({where}:{where:{originId:string}}){return born.has(where.originId)?{id:'mark'}:null}},
 async $transaction<T>(fn:(tx:unknown)=>Promise<T>){return fn(adapter)},
}
const db=adapter as unknown as Parameters<typeof playReadStored>[0]
describe('native private chat BAR persistence',()=>{
 beforeEach(()=>{rows.clear();born.clear();vi.stubEnv('MCP_PRIVATE_BAR_KEY','ab'.repeat(32))})
 afterEach(()=>vi.unstubAllEnvs())
 it('persists an actual native BAR and isolates same-name players',async()=>{
  const seed=await playReadStored(db,'a','same')
  const plant=await playSayStored(db,'a','same','plant',seed.digest)
  const next=await playSayStored(db,'a','same','q1: synthetic private desire',plant.digest)
  expect(next.refused).toBeUndefined()
  expect(next.barId).toBe(nativeBarId('a','same',1))
  expect((await playReadStored(db,'a','same')).digest).toBe(next.digest)
  expect((await playReadStored(db,'b','same')).digest).toBe(seed.digest)
  expect((await playSayStored(db,'b','same','q1: other',next.digest)).refused).toBeTruthy()
  expect(rows.size).toBe(1);expect(born.size).toBe(1)
  const row=rows.get(next.barId!)!
  expect(row.visibility).toBe('private')
  expect(row.inputs).not.toContain('synthetic private desire')
  expect(JSON.stringify(decodeNativePayload('a',row.id,row.inputs))).toContain('synthetic private desire')
  expect(()=>decodeNativePayload('b',row.id,row.inputs)).toThrow()
 })
 it('admits one initial plant and one mutation from each revision',async()=>{
  const seed=await playReadStored(db,'a','same')
  const plants=await Promise.all([1,2].map(()=>playSayStored(db,'a','same','plant',seed.digest)))
  expect(plants.filter(x=>!x.refused)).toHaveLength(1)
  expect(born.size).toBe(1)
  const current=await playReadStored(db,'a','same')
  const picks=await Promise.all(['first','second'].map(x=>playSayStored(db,'a','same','q1: '+x,current.digest)))
  expect(picks.filter(x=>!x.refused)).toHaveLength(1)
  expect((await readNativeRound(db,'a','same',1))?.payload.events).toHaveLength(2)
  expect((await playSayStored(db,'a','same','q1: replay',current.digest)).refused).toBeTruthy()
 })
 it('persists paired readings on the native BAR independently of settlement and refuses rewrite',async()=>{
  const seed=await playReadStored(db,'a','same')
  await playSayStored(db,'a','same','plant',seed.digest)
  const held=(await readNativeRound(db,'a','same',1))!
  const before={satisfied:{wood:1},dissatisfied:{wood:2}}
  expect(await tendNativeRound(db,'a','same',1,held.revision,{...held.payload,before})).toBe(true)
  const read=(await readNativeRound(db,'a','same',1))!
  expect(read.payload.before).toEqual(before)
  await expect(tendNativeRound(db,'a','same',1,read.revision,{...read.payload,before:{satisfied:{wood:3},dissatisfied:{wood:1}}})).rejects.toThrow('Confirmed reading')
  expect(born.size).toBe(1)
 })
 it('confirms complete readings on the same native BAR and preserves it in a new round',async()=>{
  let a=await playReadStored(db,'a','same')
  const say=async(s:string)=>{a=await playSayStored(db,'a','same',s,a.digest);expect(a.refused).toBeUndefined()}
  const ratings={wood:0,earth:1,fire:2,water:3,metal:4}
  const reading={satisfied:ratings,dissatisfied:ratings}
  await say('plant')
  const firstId=a.barId!
  const oldDigest=a.digest
  a=await recordPlayReading(db,'a','same',a.digest,'before',reading)
  expect(a.refused).toBeUndefined()
  expect(a.digest).not.toBe(oldDigest)
  expect((await playSayStored(db,'a','same','q1: stale',oldDigest)).refused).toBeTruthy()
  await say('q1: synthetic dinner')
  await say('q2: peace')
  await say('q4: frustrated')
  await say('fire_earth')
  await say('1: noticed progress')
  await say('1')
  expect(a.phase).toBe('refined')
  const after={satisfied:{...ratings,earth:2},dissatisfied:{...ratings,fire:1}}
  a=await recordPlayReading(db,'a','same',a.digest,'after',after)
  expect(a.recorded?.before).toEqual(reading)
  expect(a.recorded?.after).toEqual(after)
  expect(a.barId).toBe(firstId)
  expect(born.size).toBe(1)
  await say('new_bar')
  expect(a.round).toBe(2)
  expect(a.barId).not.toBe(firstId)
  expect(a.rounds).toEqual([firstId,a.barId])
  expect((await readNativeRound(db,'a','same',1))?.payload.after).toEqual(after)
  const historical=await playReadStored(db,'a','same',undefined,1)
  expect(historical.recorded?.after).toEqual(after)
  expect(historical.moves).toEqual([])
  expect(rows.size).toBe(2);expect(born.size).toBe(2)
 })
 it('fails closed for corrupt or copied ciphertext, missing key and publicized native BAR',async()=>{
  const seed=await playReadStored(db,'a','same')
  const plant=await playSayStored(db,'a','same','plant',seed.digest)
  const row=rows.get(plant.barId!)!
  const payload=decodeNativePayload('a',row.id,row.inputs)
  expect(()=>decodeNativePayload('a',nativeBarId('a','other',1),row.inputs)).toThrow()
  vi.stubEnv('MCP_PRIVATE_BAR_KEY','')
  expect(()=>encodeNativePayload('a',row.id,payload)).toThrow()
  vi.stubEnv('MCP_PRIVATE_BAR_KEY','ab'.repeat(32))
  rows.set(row.id,{...row,visibility:'public'})
  await expect(playReadStored(db,'a','same')).rejects.toThrow('access refused')
 })
})
