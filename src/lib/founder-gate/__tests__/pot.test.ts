import { describe, it, expect } from 'vitest'
import { newFarm, plantByMark, ripenByMark } from '@/lib/between/farm'
import { newQuest, offer, hold } from '../quest-state'
import { carry, giftSlot, asPotItem, viewPot } from '../pot'

const today = '2026-11-29'
const crop = { family: 'joy', form: 'Gather Resource' } as const
function ripeFarm() {
  const p = plantByMark(newFarm(), { ref: 'g1', barId: 'gift-g1', line: 'fern-07', crop, now: 'n', today })
  return ripenByMark(p.farm, { barId: 'gift-g1', ref: 'ripe-g1', today }).farm
}
const held = () => hold(offer(newQuest(), { giftRef: 'g1', on: today }).record, { on: today }).record

describe('the common pot', () => {
  it('carries the ripe gift crop into the pot and meets the quest', () => {
    const r = carry(ripeFarm(), held(), today)
    expect(r.ok).toBe(true)
    expect(r.quest.state).toBe('met')
    expect(r.item).toEqual({ crop, on: today })
    expect(giftSlot(r.farm, 'g1')).toBe(-1)
    expect(r.farm.harvests).toHaveLength(1)
  })
  it('keeps nothing that names the player', () => {
    const json = JSON.stringify(carry(ripeFarm(), held(), today).item)
    expect(json).not.toContain('fern-07')
    expect(json).not.toContain('g1')
  })
  it('refuses a quest that is not held, and changes nothing', () => {
    const offered = offer(newQuest(), { giftRef: 'g1', on: today }).record
    const f = ripeFarm()
    const r = carry(f, offered, today)
    expect(r.ok).toBe(false)
    expect(r.farm).toBe(f)
    expect(r.quest).toBe(offered)
  })
  it('refuses when the crop is not ripe on the farm', () => {
    const planted = plantByMark(newFarm(), { ref: 'g1', barId: 'gift-g1', line: 'w', crop, now: 'n', today }).farm
    expect(carry(planted, held(), today).ok).toBe(false)
  })
  it('reads a malformed row as no item and counts the pot by family', () => {
    expect(asPotItem(null)).toBeNull()
    expect(asPotItem({ on: 3 })).toBeNull()
    expect(asPotItem({ on: today, crop: { family: 'bogus', form: 'x' } })).toEqual({ crop: null, on: today })
    const v = viewPot([{ crop, on: today }, { crop, on: '2026-11-30' }, { crop: null, on: today }])
    expect(v.total).toBe(3)
    expect(v.byFamily['Sun pea']).toBe(2)
  })
})
