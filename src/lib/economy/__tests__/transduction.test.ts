import { describe, it, expect } from 'vitest'
import { newState, refine, grantSeat, DAILY_PAYING_EVENT_LIMIT } from '../transduction'

const ev = (key: string, day = 'd1') => ({
  key, day, initialCharge: 3, satisfiedIntensity: 3, feltShift: true, capacity: 3,
})

describe('Transduction Foundry 001 first-build rules', () => {
  it('a seat cannot be gifted: only play and access-pass paths work', () => {
    const s = newState()
    refine(s, ev('a'))
    for (const path of ['gift', 'gifted', 'transfer', '']) {
      expect(grantSeat(s, 'oak', path).ok).toBe(false)
    }
    expect(s.seats.oak).toBeUndefined()
    expect(s.coins.filter((c) => c.spent).length).toBe(0)
    expect(grantSeat(s, 'oak', 'play').ok).toBe(true)
    expect(grantSeat(s, 'ash', 'access-pass').ok).toBe(true)
  })

  it('the fourth paying event in a day pays nothing, and a new day pays again', () => {
    const s = newState()
    const paid = [1, 2, 3, 4].map((i) => refine(s, ev('k' + i)).coins)
    expect(DAILY_PAYING_EVENT_LIMIT).toBe(3)
    expect(paid).toEqual([2, 2, 2, 0])
    expect(refine(s, ev('k5', 'd2')).coins).toBe(2)
  })

  it('a skipped dial still pays the one-coin baseline (tf001-skipped-dial-1 A)', () => {
    const s = newState()
    const r = refine(s, { key: 'x', day: 'd1', initialCharge: null, satisfiedIntensity: null, feltShift: true, capacity: 2 })
    expect(r.coins).toBe(1)
  })
})
