import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { enterScene, recoverSceneStep, sceneState, stepScene, STEP_MS } from '../scene-authority'
const mock = vi.hoisted(()=>({soil:vi.fn()}))
vi.mock('../../between/farm-store',()=>({readOwnedSavedSoil:mock.soil}))

// Synthetic CAS receiver. Deliberately compare full prior bytes as the real
// Prisma updateMany does; this is a regression fixture, not player evidence.
type Row = {data:Record<string,unknown>;updatedAt:Date}
function fixture(){
  let row:Row|null=null, clock=0, beforeCas:(()=>Promise<void>)|null=null
  mock.soil.mockImplementation(async (_db:unknown,owner:string)=>owner==='owner'?{homeId:'home'}:null)
  const db={
    betweenPrivate:{
      findUnique:async ()=>row?structuredClone(row):null,
      createMany:async ({data}: {data:Array<{data:Record<string,unknown>}>})=>{
        if(row)return {count:0}
        row={data:structuredClone(data[0].data),updatedAt:new Date(++clock)};return {count:1}
      },
      updateMany:async ({where,data}:{where:{updatedAt:Date;data:{equals:unknown}};data:{data:Record<string,unknown>}})=>{
        const hook=beforeCas;beforeCas=null;if(hook)await hook()
        if(!row||row.updatedAt.valueOf()!==where.updatedAt.valueOf()||
          JSON.stringify(row.data)!==JSON.stringify(where.data.equals))return {count:0}
        row={data:structuredClone(data.data),updatedAt:new Date(++clock)};return {count:1}
      },
    },
  } as unknown as Pick<PrismaClient,'betweenPrivate'|'betweenGarden'>
  return {db,read:()=>structuredClone(row!.data),race:(hook:()=>Promise<void>)=>{beforeCas=hook}}
}
const entered=async (db:ReturnType<typeof fixture>['db'])=>{
  const result=await enterScene(db,'owner')
  if(!result.ok)throw Error(result.error)
  return result.scene
}
beforeEach(()=>{vi.resetAllMocks()})
describe('owned scene uncertain movement recovery',()=>{
  it('reads a committed late step without moving or extending it',async ()=>{
    const f=fixture(),start=await entered(f.db)
    const moved=await stepScene(f.db,'owner',start.session,'N',start.tick)
    expect(moved.ok).toBe(true)
    if(!moved.ok)throw Error(moved.error)
    const stored=f.read()
    expect(moved.scene.tick).toBe(1)
    expect(moved.scene.pos).not.toEqual(start.pos)
    expect(await recoverSceneStep(f.db,'owner',start.session,start.tick)).toEqual({ok:true,scene:moved.scene,recovery:'observed'})
    expect(f.read()).toEqual(stored)
    expect((await stepScene(f.db,'owner',start.session,'N',start.tick)).ok).toBe(false)
  })
  it('fences an uncommitted packet and rejects its late CAS',async ()=>{
    const f=fixture(),start=await entered(f.db)
    let recovered:Awaited<ReturnType<typeof recoverSceneStep>>|null=null
    f.race(async()=>{recovered=await recoverSceneStep(f.db,'owner',start.session,start.tick)})
    const late=await stepScene(f.db,'owner',start.session,'N',start.tick)
    expect(late.ok).toBe(false)
    const expected={...start,tick:1}
    expect(recovered).toEqual({ok:true,scene:expected,recovery:'fenced'})
    expect(await sceneState(f.db,'owner',start.session)).toEqual(expected)
    expect(f.read().moved).toBe(0)
    expect((await stepScene(f.db,'owner',start.session,'N',start.tick)).ok).toBe(false)
    expect(await recoverSceneStep(f.db,'owner',start.session,start.tick)).toEqual({ok:true,scene:expected,recovery:'observed'})
    // A new, deliberate input at the recovered tick can move once.
    vi.useFakeTimers({toFake:['Date']})
    try{
      vi.setSystemTime(Date.now()+STEP_MS)
      expect((await stepScene(f.db,'owner',start.session,'N',1)).ok).toBe(true)
      expect((await sceneState(f.db,'owner',start.session))?.tick).toBe(2)
    }finally{vi.useRealTimers()}
  })
  it('observes the winning movement if a recovery CAS loses',async ()=>{
    const f=fixture(),start=await entered(f.db)
    f.race(async()=>{expect((await stepScene(f.db,'owner',start.session,'N',0)).ok).toBe(true)})
    const out=await recoverSceneStep(f.db,'owner',start.session,0)
    expect(out).toMatchObject({ok:true,recovery:'observed',scene:{tick:1}})
    expect(f.read().moved).toBeGreaterThan(0)
  })
  it('rejects wrong owner, replaced session, impossible tick and duplicate stale input',async ()=>{
    const f=fixture(),start=await entered(f.db)
    expect(await recoverSceneStep(f.db,'other',start.session,0)).toMatchObject({ok:false,code:'scene-session-missing'})
    expect((await recoverSceneStep(f.db,'owner',start.session,3)).ok).toBe(false)
    expect((await recoverSceneStep(f.db,'owner',start.session,'0')).ok).toBe(false)
    expect((await recoverSceneStep(f.db,'owner',start.session,-1)).ok).toBe(false)
    expect((await recoverSceneStep(f.db,'owner',start.session,Number.MAX_SAFE_INTEGER)).ok).toBe(false)
    const replacement=await entered(f.db)
    expect(replacement.session).not.toBe(start.session)
    expect(await recoverSceneStep(f.db,'owner',start.session,0)).toMatchObject({ok:false,code:'scene-session-missing'})
    expect(await sceneState(f.db,'owner',replacement.session)).toEqual(replacement)
  })
})
