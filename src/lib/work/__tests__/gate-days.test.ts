import { describe, expect, it } from 'vitest'
import { gateDays } from '../gate-days'

describe('misses by day', () => {
  it('adds the chats of a day together and divides by working turns', async () => {
    const data = [
      { date: '2026-12-26', working: 4, refused: 1, sentBack: 2, stoppedAnyway: 1, backOnPath: 1 },
      { date: '2026-12-26', working: 6, refused: 0, sentBack: 2, stoppedAnyway: 0, backOnPath: 1 },
      { date: '2026-12-25', working: 0, refused: 1 }, { nothing: true }, null,
    ]
    const db = { boardDocHead: { findMany: async () => data.map((_, i) => ({ saveId: String(i) })) }, boardSave: { findMany: async () => data.map(d => ({ data: d })) } } as never
    const r = await gateDays(db, 7, new Date('2026-12-26T20:00:00Z'))
    expect(r.days.map(d => [d.date, d.chats, d.missesPerWorkingTurn])).toEqual([['2026-12-25', 1, null], ['2026-12-26', 2, 0.5]])
    expect(r.days[1]).toMatchObject({ working: 10, refused: 1, sentBack: 4, stoppedAnyway: 1, backOnPath: 2 })
    expect(r.baseline.workingTurns).toBe(93)
  })
})
