import { describe, expect, it } from 'vitest'
import { fileStall, pacificDay, stallBody, stallDocId, stallIds } from '../stall'

/**
 * The stalled row: the one board record a day for each way work stops without reaching a decision of his
 * (2026-12-02, docs/WORK_STOPS_WITHOUT_A_DECISION.md). Only the parts that need no store are tested here.
 */
describe('the stalled row', () => {
  it('files one row a stall shape a Pacific day', () => {
    const evening = new Date('2026-12-03T07:30:00Z') // 2026-12-02, 23:30 in Los Angeles
    expect(pacificDay(evening)).toBe('2026-12-02')
    expect(stallDocId('held', pacificDay(evening))).toBe('work-stall-2026-12-02-held')
  })

  it('reads the ids back off a body, so a second stall the same day adds to the row', () => {
    const body = stallBody('held', '2026-12-02', ['a', 'b'], { lanes: ['claude'], note: 'auto-held' })
    expect(stallIds(body)).toEqual(['a', 'b'])
    expect(stallIds('no ids here')).toEqual([])
    expect(stallIds('ids: not json')).toEqual([])
    expect(stallIds('ids: {"a":1}')).toEqual([])
  })

  it('says which stop it is, how many tickets it holds and where they are', () => {
    const body = stallBody('wants-workers', '2026-12-02', ['a', 'b', 'c'], { lanes: ['claude'], note: '4 wanted' })
    expect(body).toContain('the lane wanted workers and none started')
    expect(body).toContain('- tickets: 3')
    expect(body).toContain('- lanes: claude')
    expect(body).toContain('- last note: 4 wanted')
    expect(body).toContain('ids: ["a","b","c"]')
    expect(stallBody('failed', '2026-12-02', ['a'])).toContain('- lanes: unrecorded')
  })

  it('writes nothing when there is no store to write to, and never throws', async () => {
    expect(await fileStall({}, 'held', { ids: ['a'] })).toBeNull()
    expect(await fileStall(null, 'failed', { ids: ['a'] })).toBeNull()
    expect(await fileStall({ boardSave: {} }, 'held', { ids: ['a'] })).toBeNull()
    expect(await fileStall({ boardSave: { create: async () => ({}) } }, 'held', { ids: [] })).toBeNull()
    expect(await fileStall({ boardSave: { create: async () => ({}) } }, 'held', { ids: ['  '] })).toBeNull()
  })
})
