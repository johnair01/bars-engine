import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => {
  const rows = new Map<string, any>()
  return { rows, player: 'p1', db: { customBar: { upsert: vi.fn(async ({where,create}: any) => {
    if (!rows.has(where.id)) rows.set(where.id,create)
    return rows.get(where.id)
  }) } } }
})
vi.mock('@/lib/db',()=>({db:h.db}))
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>h.player ? {value:h.player}:undefined})}))
vi.mock('next/cache',()=>({revalidatePath:vi.fn()}))
vi.mock('@/lib/hand-service',()=>({addBarToHandForPlayer:vi.fn()}))
vi.mock('@/lib/quests/mint',()=>({mintQuestFromText:vi.fn()}))
import { createBarForUpload } from '../bars'
const input = {content:'Qualifying evidence for parent quest',tags:'qualifying,wisdom',captureAttemptId:'12345678-1234-4234-8234-123456789abc'}
beforeEach(()=>{h.rows.clear();h.player='p1'})
describe('Qualifying text capture (database stub)',()=>{
  it('preserves private evidence and returns same BAR on repeat',async()=>{
    const a=await createBarForUpload(input)
    const b=await createBarForUpload(input)
    expect(a.barId).toBeTruthy()
    expect(b).toEqual(a)
    expect(h.rows.size).toBe(1)
    expect(h.rows.get(a.barId!)).toMatchObject({creatorId:'p1',description:input.content,visibility:'private',rootId:a.barId})
  })
  it('rejects changed evidence for same attempt',async()=>{
    await createBarForUpload(input)
    expect((await createBarForUpload({...input,content:'different'})).error).toBeTruthy()
    expect(h.rows.size).toBe(1)
  })
  it('isolates players',async()=>{
    const a=await createBarForUpload(input)
    h.player='p2'
    const b=await createBarForUpload(input)
    expect(a.barId).not.toBe(b.barId)
    expect(h.rows.size).toBe(2)
  })
})
