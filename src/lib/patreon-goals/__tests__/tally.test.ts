import { describe, expect, it } from 'vitest'
import { GOAL_BAR_SIZE, PATREON_GOALS, tally } from '../tally'

describe('patreon goal size', () => {
  it('sets every goal to five BARs', () => {
    expect(GOAL_BAR_SIZE).toBe(5)
    expect(PATREON_GOALS.map(g => g.target)).toEqual([5, 5, 5])
    expect(tally([]).map(g => g.target)).toEqual([5, 5, 5])
  })
})
