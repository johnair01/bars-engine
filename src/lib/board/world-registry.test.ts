import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { changeWorldRegistry, readWorldRegistry } from './world-registry'

const who = {via:'oauth', playerId:'fixture-admin',scope:'council'} as const
const place = {id:'commons-village',is:'Shared Commons',family:'relational',code:'bars-engine /live/commons-shared-foundation-001/index.html',shared:'yes'}
function fixture(admin=true) {
  const rows: any[]=[]
  const tx = {
    $executeRaw:vi.fn(async()=>1),
    playerRole:{findFirst:vi.fn(async()=>admin?{id:'role'}:null)},
    boardSave:{
      findFirst:vi.fn(async({where}:any)=>where.id?rows.find(r=>r.id===where.id)??null:rows.at(-1)??null),
      create:vi.fn(async({data}:any)=>{const r={...data,id:'revision-'+(rows.length+1)};rows.push(r);return r})
    }
  }
  const db={...tx,$transaction:vi.fn(async(fn:any)=>fn(tx))} as unknown as PrismaClient
  return {db,tx,rows}
}
describe('world registry (isolated database adapter)',()=>{
  it('reads all six baseline places, adds Commons, edits and restores without losing history',async()=>{
    const {db,rows}=fixture()
    const base=await readWorldRegistry(db)
    expect(base.places).toHaveLength(6)
    const a=await changeWorldRegistry(db,who,{operation:'upsert',expectedRevision:base.revision,place,reason:'register'})
    expect(a.places).toHaveLength(7)
    expect((await readWorldRegistry(db)).revision).toBe(a.revision)
    const b=await changeWorldRegistry(db,who,{operation:'upsert',expectedRevision:a.revision,place:{...place,is:'Updated Commons'},reason:'edit'})
    expect(b.places.find(p=>p.id===place.id)?.is).toBe('Updated Commons')
    const c=await changeWorldRegistry(db,who,{operation:'restore',expectedRevision:b.revision,revision:a.revision,reason:'restore'})
    expect(c.places.find(p=>p.id===place.id)?.is).toBe(place.is)
    expect(rows).toHaveLength(3)
    expect(rows[2].data.actor).toBe(who.playerId)
  })
  it('refuses stale revision, non-admin, read-only and council-token mutations',async()=>{
    const {db,rows}=fixture(false)
    const base=await readWorldRegistry(db)
    const input={operation:'upsert',expectedRevision:base.revision,place,reason:'register'}
    await expect(changeWorldRegistry(db,who,input)).rejects.toThrow('administrator')
    await expect(changeWorldRegistry(db,{via:'council-token'},input)).rejects.toThrow('administrator')
    await expect(changeWorldRegistry(db,{...who,scope:'council:read'},input)).rejects.toThrow('administrator')
    expect(rows).toHaveLength(0)
    const yes=fixture()
    await expect(changeWorldRegistry(yes.db,who,{...input,expectedRevision:'stale'})).rejects.toThrow('revision changed')
    expect(yes.rows).toHaveLength(0)
  })
  it('dry runs and rejects arbitrary ontology keys',async()=>{
    const {db,rows}=fixture()
    const base=await readWorldRegistry(db)
    const input={operation:'upsert',expectedRevision:base.revision,place,reason:'register'}
    expect((await changeWorldRegistry(db,who,{...input,dry:true})).places).toHaveLength(7)
    expect(rows).toHaveLength(0)
    await expect(changeWorldRegistry(db,who,{...input,passport:{}})).rejects.toThrow()
    expect(rows).toHaveLength(0)
  })
})
