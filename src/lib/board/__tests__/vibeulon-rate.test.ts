import { describe, expect, it } from 'vitest'
import { awardRow, dayRate, rateLine } from '../vibeulon-rate'

const award = (at: string, n: number, kind = 'player') => ({ provenance: { charge: { at, reporter: { kind } }, vibeulons: Array(n).fill({}) } })

describe('vibeulon rate', () => {
  it('counts one day of his reports over that day of moves', () => {
    const rows = [award('2026-12-24T01:00:00Z', 5), award('2026-12-24T02:00:00Z', 0), award('2026-12-23T02:00:00Z', 3)]
      .map(awardRow).flatMap(r => r ? [r] : [])
    const moves = ['move-abc-wakeup-2026-12-24-ff', 'move-abc-showup-2026-12-24-aa', 'move-abc-openup-2026-12-23-bb', 'award-x']
    expect(dayRate('2026-12-24', moves, rows)).toEqual({ day: '2026-12-24', moves: 2, reports: 2, vibeulons: 5, perMove: 2.5 })
  })

  it('leaves out a charge no player reported', () => {
    expect(awardRow(award('2026-12-24T01:00:00Z', 2, 'agent'))).toBeNull()
  })

  it('says so when no move was logged', () => {
    expect(rateLine(dayRate('2026-12-25', [], []))).toContain('no move was logged')
  })
})
