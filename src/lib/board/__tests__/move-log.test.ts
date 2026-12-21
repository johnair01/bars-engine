import { describe, expect, it } from 'vitest'
import { buildMoveLog, moveKey } from '../move-log'
import { recordErrors } from '../records'

const AT = '2026-12-18T18:00:00.000Z'
describe('log_move', () => {
  it('builds a valid record that cites the ticket', () => {
    const r = buildMoveLog({ ticket: 'cmx1', move: 'Wake Up', result: 'Read the brief.', at: AT })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(recordErrors(r.data)).toEqual([])
    expect(r.data.links).toEqual([{ to: 'ticket:cmx1', kind: 'cites' }])
    expect(r.docId).toMatch(/^move-cmx1-wakeup-2026-12-18-/)
  })
  it('same move same day is the same record', () => {
    const a = buildMoveLog({ ticket: 'cmx1', move: 'wakeUp', result: 'x', at: AT })
    const b = buildMoveLog({ ticket: 'cmx1', move: 'wake_up', result: 'x', at: '2026-12-18T23:00:00.000Z' })
    expect(a.ok && b.ok && a.docId === b.docId).toBe(true)
  })
  it('carries a pending award and says what is missing', () => {
    const r = buildMoveLog({ ticket: 'cmx1', move: 'showUp', result: 'x', pendingAward: { dissatisfaction: [7, 3], channel: 'fear' }, at: AT })
    expect(r.ok && (r.data.provenance as { pendingAward?: unknown }).pendingAward).toBeTruthy()
    const bad = buildMoveLog({ ticket: '', move: 'nap', result: ' ', at: AT })
    expect(bad.ok).toBe(false)
    expect(moveKey('nap')).toBeNull()
  })
})
