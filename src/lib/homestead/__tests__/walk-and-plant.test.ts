import { describe, expect, it } from 'vitest'
import { directionStep, placementStance } from '../scene-authority'
import { ENTRY } from '../scene-map'
import { walkTo } from '../walk-and-plant'
import { ownSeedId, seedBarIds } from '@/lib/between/homestead-satchel'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'

describe('the walk to a bed', () => {
  it('starts at the gate, takes only legal steps, and ends where the bed can be hoed and planted', () => {
    for (const slot of [0, 77, 153]) {
      const walk = walkTo(ENTRY, [slot])!
      expect(walk.slot).toBe(slot)
      let p = ENTRY
      for (const dir of walk.path) { const next = directionStep(p, dir); expect(next).not.toBe(p); p = next }
      expect(placementStance(p, slot, 'till')).toBeTruthy()
      expect(placementStance(p, slot, 'plant')).toBeTruthy()
    }
  })
  it('has nowhere to go when no bed is free', () => { expect(walkTo(ENTRY, [])).toBeNull() })
})

describe('the id of a seed', () => {
  it('is one id per player and BAR, and one the Homestead can read', () => {
    const id = ownSeedId('p1', 'cmydv5jlq09b534gpma2l61h3')
    expect(ordinarySourceId('bar-native-' + id)).toBe(id)
    expect(ownSeedId('p1', 'cmydv5jlq09b534gpma2l61h3')).toBe(id)
    expect(ownSeedId('p2', 'cmydv5jlq09b534gpma2l61h3')).not.toBe(id)
  })
  it('still answers to the name a seed had in the old pouch', () => {
    expect(seedBarIds('p1', 'seed-bar1')).toEqual(['bar1', ownSeedId('p1', 'bar1')])
  })
})
