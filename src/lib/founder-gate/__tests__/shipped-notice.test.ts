import { describe, it, expect } from 'vitest'
import { newFarm, plantByMark, markShipped, ripenByMark, type Farm } from '@/lib/between/farm'
import { shippedNotice, SHIPPED_LINE } from '../shipped-notice'

const today = '2026-12-01'
const planted = () => plantByMark(newFarm(), { ref: 'g1', barId: 'gift-g1', line: 'fern-07', now: 'n', today }).farm

describe('the shipped notice', () => {
  it('says nothing on a farm with no shipped mark', () => {
    expect(shippedNotice(newFarm())).toBeNull()
    expect(shippedNotice(planted())).toBeNull()
    expect(shippedNotice(ripenByMark(planted(), { barId: 'gift-g1', ref: 'r1', today }).farm)).toBeNull()
  })
  it('says one plain line once the crop carries the shipped mark', () => {
    const r = markShipped(planted(), { barId: 'gift-g1', ref: 's1', today })
    expect(shippedNotice(r.farm)).toBe(SHIPPED_LINE)
  })
  it('still says it after the crop is picked', () => {
    const r = markShipped(planted(), { barId: 'gift-g1', ref: 's1', today })
    const key = Object.keys(r.farm.slots).find(k => r.farm.slots[k].plant)!
    const plant = r.farm.slots[key].plant!
    const f: Farm = { ...r.farm, slots: { ...r.farm.slots, [key]: { ...r.farm.slots[key], plant: null } }, harvests: [{ fromBarId: plant.barId, line: plant.line, notes: [], pickedOn: today, vibeulon: 1, quests: [], marks: plant.marks }] }
    expect(shippedNotice(f)).toBe(SHIPPED_LINE)
  })
  it('names no one and promises no message', () => {
    expect(SHIPPED_LINE).not.toMatch(/email|push|@|fern|g1/i)
  })
  it('tolerates a missing farm', () => { expect(shippedNotice(null)).toBeNull() })
})
