import { describe, it, expect } from 'vitest'
import { stowSeed, MAX_SEEDS, type Seed } from '../farm-world'
import { pouchWrite } from '../rules'

const t0 = '2026-12-30T18:00:00.000Z'

describe('a seed stowed straight in the satchel, with no parcel', () => {
  it('adds one seed that names its BAR and no parcel', () => {
    const r = stowSeed([], { captureId: 'cmyaf0a6009xz2jy89viqpkmu', label: 'GC-01 head beside her concept art' }, t0)
    expect(r).toMatchObject({ ok: true, changed: true })
    expect(r.seeds).toEqual([{ id: 'seed-cmyaf0a6009xz2jy89viqpkmu', parcelId: null, captureId: 'cmyaf0a6009xz2jy89viqpkmu', label: 'GC-01 head beside her concept art', at: t0 }])
  })
  it('a repeat for the same BAR changes nothing and answers the seed already there', () => {
    const a = stowSeed([], { captureId: 'bar-1', label: 'One' }, t0)
    const b = stowSeed(a.seeds, { captureId: 'bar-1', label: 'One again' }, '2026-12-31T00:00:00.000Z')
    expect(b).toMatchObject({ ok: true, changed: false })
    expect(b.seeds).toHaveLength(1)
    expect(b.seed).toEqual(a.seed)
  })
  it('refuses a seed with no BAR, no label, or a full satchel', () => {
    expect(stowSeed([], { label: 'x' }, t0).ok).toBe(false)
    expect(stowSeed([], { captureId: 'bar-1', label: '  ' }, t0).ok).toBe(false)
    const full = Array.from({ length: MAX_SEEDS }, (_, i): Seed => ({ id: `seed-b${i}`, parcelId: null, captureId: `b${i}`, label: 'x', at: t0 }))
    expect(stowSeed(full, { captureId: 'one-more', label: 'x' }, t0)).toMatchObject({ ok: false, changed: false })
  })
  it('the seed id fits the satchel ring, and a page write still cannot add or drop it', () => {
    const r = stowSeed([], { captureId: 'cmyaf0a6009xz2jy89viqpkmu', label: 'A seed' }, t0)
    expect(`seed:${r.seed!.id}`).toMatch(/^seed:[A-Za-z0-9_.:-]{1,80}$/)
    expect(pouchWrite({ seeds: r.seeds }, { seeds: r.seeds }).ok).toBe(true)
    expect(pouchWrite({ seeds: [] }, { seeds: r.seeds }).ok).toBe(false)
  })
})
