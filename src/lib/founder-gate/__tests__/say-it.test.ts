import { describe, it, expect } from 'vitest'
import { newFarm, STARTING_MANA, TILL_COST } from '@/lib/between/farm'
import { sayIt, actBarId } from '../say-it'

const base = { domain: 'Raise Awareness', family: 'joy', line: 'told my sister', playerId: 'p1', now: 'n', today: '2026-12-14' }

describe('saying the act is done', () => {
  it('plants a second crop of the seed kind on the player farm, for their own mana', () => {
    const r = sayIt(newFarm(), base)
    expect(r.ok).toBe(true)
    expect(r.crop).toEqual({ family: 'joy', form: 'Raise Awareness' })
    expect(Object.values(r.farm.slots)[0].plant?.crop).toEqual(r.crop)
    expect(r.farm.mana).toBe(STARTING_MANA - TILL_COST)
  })
  it('plants once when said twice', () => {
    const once = sayIt(newFarm(), base)
    const twice = sayIt(once.farm, { ...base, line: 'again' })
    expect(twice.ok).toBe(true)
    expect(twice.again).toBe(true)
    expect(Object.keys(twice.farm.slots)).toHaveLength(1)
  })
  it('refuses an unknown seed, an unknown feeling and an empty line, and changes nothing', () => {
    const f = newFarm()
    for (const bad of [{ domain: 'Nope' }, { family: 'bogus' }, { line: '   ' }]) {
      const r = sayIt(f, { ...base, ...bad })
      expect(r.ok).toBe(false)
      expect(r.farm).toBe(f)
    }
  })
  it('refuses when the player cannot pay the till, and leaves mana alone', () => {
    const f = { ...newFarm(), mana: 0 }
    const r = sayIt(f, base)
    expect(r.ok).toBe(false)
    expect(r.farm.mana).toBe(0)
  })
  it('names the crop by player and seed so a second seed is a second crop', () => {
    expect(actBarId('p1', 'Raise Awareness')).not.toBe(actBarId('p1', 'Direct Action'))
  })
})
