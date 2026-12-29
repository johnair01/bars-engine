import { describe, expect, it } from 'vitest'
import { vestVibeulons, vestOnCompletion } from '../vesting'

const AT = '2026-12-18T20:00:00.000Z'
const rec = () => ({ title: 'x', provenance: { vibeulons: [
  { id: 'a-v1', vested: false, bought: 'ticket:t1', holder: 'p1' },
  { id: 'a-v2', vested: false, bought: 'ticket:t2' },
  { id: 'a-v3', vested: true, bought: 'ticket:t1' },
  { id: 'a-v4', vested: false } ] } })

describe('vesting: the completion of the bought work vests the vibeulon', () => {
  it('vests only the unvested vibeulons that bought this work, and keeps the rest', () => {
    const r = vestVibeulons(rec(), 'ticket:t1', AT)!
    expect(r.ids).toEqual(['a-v1']); expect(r.already).toEqual(['a-v3'])
    const l = (r.data.provenance as any).vibeulons
    expect(l[0]).toMatchObject({ id: 'a-v1', vested: true, vestedAt: AT, vestedBy: 'ticket:t1', holder: 'p1' })
    expect(l[1].vested).toBe(false); expect(l[3].vested).toBe(false)
  })
  it('does nothing for work no vibeulon bought, or a record with no vibeulons', () => {
    expect(vestVibeulons(rec(), 'ticket:zz', AT)).toBeNull()
    expect(vestVibeulons({ title: 'x' }, 'ticket:t1', AT)).toBeNull()
  })
  it('saves the record again, checks it back, and reports a receipt', async () => {
    const saves: any[] = []
    const db: any = {
      boardEdge: { findMany: async (q: any) => q.where.kind === 'bought' ? [{ fromNode: 'vibeulon:a-v1' }] : [{ toNode: 'record:a' }] },
      boardSave: {
        findFirst: async () => saves.length ? { data: saves[saves.length - 1].data } : { data: rec() },
        create: async ({ data }: any) => { saves.push(data); return data },
      },
    }
    const r = await vestOnCompletion(db, 'ticket:t1', new Date(AT))
    expect(r.vested).toEqual([{ vibeulon: 'a-v1', record: 'a' }]); expect(r.problems).toEqual([])
    expect(saves[0].source).toBe('vesting:ticket:t1')
  })
  it('never throws into the ticket move', async () => {
    const db: any = { boardEdge: { findMany: async () => { throw new Error('db down') } } }
    const r = await vestOnCompletion(db, 'ticket:t1')
    expect(r.problems[0]).toMatch(/db down/)
  })
})
