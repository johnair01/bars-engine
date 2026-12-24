import { describe, expect, it } from 'vitest'
import { ORIENTATION_STEPS, type BasicMove } from '../steps'
import { FIRST_HOUR_NODES } from '../../wa/first-hour'

const BASIC_MOVES: BasicMove[] = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp']

describe('ORIENTATION_STEPS', () => {
  it('plays each of the five basic moves exactly once', () => {
    for (const move of BASIC_MOVES) {
      expect(ORIENTATION_STEPS.filter((s) => s.move === move)).toHaveLength(1)
    }
  })

  it('covers the five moves, a first BAR, a quest, a campaign and a walk, and nothing else', () => {
    expect(ORIENTATION_STEPS).toHaveLength(9)
    expect(ORIENTATION_STEPS.filter((s) => s.move === null).map((s) => s.id)).toEqual([
      'first-bar',
      'own-quest',
      'own-campaign',
      'walk-the-game',
    ])
  })

  it('keeps ids and checks unique', () => {
    expect(new Set(ORIENTATION_STEPS.map((s) => s.id)).size).toBe(ORIENTATION_STEPS.length)
    expect(new Set(ORIENTATION_STEPS.map((s) => s.check)).size).toBe(ORIENTATION_STEPS.length)
  })

  it('names a check for every step', () => {
    for (const step of ORIENTATION_STEPS) expect(step.check.trim()).not.toBe('')
  })
})

describe('FIRST_HOUR_NODES orientation steps', () => {
  it('names only steps that exist in ORIENTATION_STEPS', () => {
    const ids = new Set(ORIENTATION_STEPS.map((s) => s.id))
    for (const node of FIRST_HOUR_NODES) {
      if (node.orientationStep) expect(ids.has(node.orientationStep)).toBe(true)
    }
  })

  it('teaches the first-hour moves at the stops that already practice them', () => {
    const taught = FIRST_HOUR_NODES.filter((n) => n.orientationStep).map((n) => [n.id, n.orientationStep])
    expect(taught).toEqual([
      ['yun', 'wake-up'],
      ['elder', 'clean-up'],
      ['plant', 'grow-up'],
      ['board', 'show-up'],
    ])
  })
})
