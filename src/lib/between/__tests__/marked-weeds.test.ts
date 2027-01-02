import { describe, expect, it } from 'vitest'
import { collectCompost, cutMarkedWeed, depositCompost, growMarkedWeed, harvestWeed, marked, newFarm, settle, SLOTS, tillAndPlant, water, type Farm } from '../farm'

const now = '2027-01-02T18:00:00.000Z', today = '2027-01-02'
const planted = (): Farm => tillAndPlant(newFarm(), 12, 'hand', 'Hands that open', now, today).farm
const weed = (farm: Farm, id: string, more: { barId?: string; again?: string } = {}) => growMarkedWeed(farm, { id, title: 'Knobby knuckles', now, today, ...more })

describe('a marked weed', () => {
  it('covers the bed whose work it blocks, and that bed stops', () => {
    const r = weed(planted(), 'w1', { barId: 'hand' })
    expect(r).toMatchObject({ ok: true, slot: 12 })
    expect(r.farm.slots['12']).toMatchObject({ state: 'weeded', plant: { barId: 'hand' } })
    expect(water(r.farm, 12, 'mana', today)).toMatchObject({ ok: false, why: 'Clear the weeds first' })
  })
  it('grows once for one mark, and never again once it is cut', () => {
    const once = weed(planted(), 'w1', { barId: 'hand' }).farm
    expect(weed(once, 'w1', { barId: 'hand' }).farm).toBe(once)
    const cut = cutMarkedWeed(once, 12, 'w1', 'the knuckles', today).farm
    expect(weed(cut, 'w1', { barId: 'hand' }).farm).toBe(cut)
  })
  it('lands on the same free bed every time when it blocks nothing, and that bed takes no seed', () => {
    const r = weed(planted(), 'loose'), again = weed(planted(), 'loose')
    expect(r.slot).toBe(again.slot)
    expect(r.slot).not.toBe(12)
    expect(tillAndPlant(r.farm, r.slot!, 'next', 'A seed', now, today).ok).toBe(false)
  })
  it('refuses work that is not planted here, and a farm with no free bed', () => {
    expect(weed(newFarm(), 'w', { barId: 'hand' }).ok).toBe(false)
    const full = newFarm()
    for (let i = 0; i < SLOTS; i++) full.slots[i] = { state: 'weeded', clearedAt: now, plant: null }
    expect(weed(full, 'w')).toMatchObject({ ok: false, why: 'No free bed for it' })
  })
  it('opens the bed only when the last one is cut, and leaves material the heap takes', () => {
    let f = weed(weed(planted(), 'w1', { barId: 'hand' }).farm, 'w2', { barId: 'hand' }).farm
    expect(harvestWeed(f, 12, 'hand', 'away', today).ok).toBe(false)
    const first = cutMarkedWeed(f, 12, 'w1', 'the knuckles', today)
    expect(first).toMatchObject({ ok: true, mint: 1 })
    expect(first.farm.slots['12'].state).toBe('weeded')
    f = cutMarkedWeed(first.farm, 12, 'w2', 'the little finger', today).farm
    expect(f.slots['12']).toMatchObject({ state: 'planted', plant: { tendedDays: 1, lastTendedOn: today } })
    expect(f.slots['12'].weeds).toBeUndefined()
    const heap = depositCompost(f, first.materialReceipt!.materialId, 1000)
    expect(heap.ok).toBe(true)
    expect(collectCompost(heap.farm, (heap.materialReceipt as { batchId: string }).batchId, 60_000).ok).toBe(true)
  })
  it('grows back bigger when the same cause returns', () => {
    const cut = cutMarkedWeed(weed(planted(), 'w1', { barId: 'hand' }).farm, 12, 'w1', 'the knuckles', today).farm
    expect(marked(weed(cut, 'w3', { barId: 'hand', again: 'w1' }).farm)[0].weed.times).toBe(2)
  })
  it('leaves the neglect underneath: a bed already overgrown stays overgrown', () => {
    const late = '2027-01-06', f = weed(settle(planted(), late), 'w1', { barId: 'hand' }).farm
    const after = cutMarkedWeed(f, 12, 'w1', 'the knuckles', late).farm
    expect(after.slots['12'].state).toBe('weeded')
    expect(harvestWeed(after, 12, 'hand', 'away', late).ok).toBe(true)
  })
})
