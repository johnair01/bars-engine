import { describe, it, expect } from 'vitest'
import { stowSeed, MAX_SEEDS, type Seed } from '../farm-world'
import { loadSeeds, plantSatchelSeed, stowSeedAct } from '../farm-world-store'
import { pouchWrite } from '../rules'

const t0 = '2026-12-30T18:00:00.000Z'
const day = '2026-12-30'

/** A db with one BetweenPrivate table in memory, keyed the way the real one is. */
function fakeDb() {
  const rows = new Map<string, { data: unknown }>()
  const key = (w: { gardenId_playerId_key: { gardenId: string; playerId: string; key: string } }) => JSON.stringify(w.gardenId_playerId_key)
  const db = {
    betweenPrivate: {
      findUnique: async ({ where }: any) => rows.get(key(where)) ?? null,
      upsert: async ({ where, create, update }: any) => { rows.set(key(where), { data: rows.has(key(where)) ? update.data : create.data }) },
    },
  } as any
  const txn = <T>(fn: (tx: any) => Promise<T>) => fn(db)
  return { db, rows, txn }
}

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

describe('the satchel store: stow, then plant', () => {
  it('stows once, keeps embers and keepsakes, and reads back from the pouch', async () => {
    const { db, rows, txn } = fakeDb()
    rows.set(JSON.stringify({ gardenId: 'g1', playerId: 'p1', key: 'pouch' }), { data: { embers: [{ id: 'e1' }], seeds: [] } })
    const a = await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)
    expect(a).toMatchObject({ ok: true, changed: true, where: 'satchel' })
    const b = await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)
    expect(b).toMatchObject({ ok: true, changed: false, where: 'satchel' })
    expect(await loadSeeds(db, 'g1', 'p1')).toHaveLength(1)
    expect((rows.get(JSON.stringify({ gardenId: 'g1', playerId: 'p1', key: 'pouch' }))!.data as any).embers).toEqual([{ id: 'e1' }])
    expect(await loadSeeds(db, 'g1', 'p2')).toHaveLength(0)
  })
  it('plants the stowed seed on bare earth: the seed leaves the satchel and the plot names the BAR', async () => {
    const { db, txn } = fakeDb()
    const s = await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)
    if (!s.ok || !s.seed) throw new Error('not stowed')
    const p = await plantSatchelSeed(txn, 'g1', 'p1', s.seed.id, 7, t0, day)
    expect(p).toMatchObject({ ok: true, slot: 7, barId: 'bar-1', plantedAt: t0 })
    expect(await loadSeeds(db, 'g1', 'p1')).toHaveLength(0)
  })
  it('a planted BAR gets no second seed, and a second plant of the same seed is refused', async () => {
    const { db, txn } = fakeDb()
    const s = await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)
    if (!s.ok || !s.seed) throw new Error('not stowed')
    await plantSatchelSeed(txn, 'g1', 'p1', s.seed.id, 7, t0, day)
    expect(await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)).toMatchObject({ ok: true, changed: false, where: 'plot', slot: 7 })
    expect(await loadSeeds(db, 'g1', 'p1')).toHaveLength(0)
    expect(await plantSatchelSeed(txn, 'g1', 'p1', s.seed.id, 8, t0, day)).toMatchObject({ ok: false, why: 'That seed is not in your satchel' })
  })
  it('a refused plant leaves the seed in the satchel', async () => {
    const { db, txn } = fakeDb()
    const s = await stowSeedAct(txn, 'g1', 'p1', { captureId: 'bar-1', label: 'First' }, t0)
    if (!s.ok || !s.seed) throw new Error('not stowed')
    expect((await plantSatchelSeed(txn, 'g1', 'p1', s.seed.id, 9999, t0, day)).ok).toBe(false)
    expect(await loadSeeds(db, 'g1', 'p1')).toHaveLength(1)
  })
})
