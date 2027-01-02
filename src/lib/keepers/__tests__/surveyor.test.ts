import { describe, expect, it } from 'vitest'
import { surveyPlot } from '../surveyor'
import { MOVE_RULES_VERSION } from '../../board/move-rules'

const ticket = { id: 'specimen', title: 'Plot', state: 'claimed', doneAt: null }
const record = (move: string, day: number, extra = {}) => ({
  provenance: { ticket: ticket.id, at: `2026-12-${day}T12:00:00Z`, rules: MOVE_RULES_VERSION, record: { move, frame: 'root', ...extra } },
})
const base = { wake: record('wakeUp', 20), open: record('openUp', 21), clean: record('cleanUp', 22), grow: record('growUp', 23) }
const draw = (records: Record<string, unknown>, t = ticket, incomplete: string[] = []) =>
  surveyPlot(t, { records, incomplete }, '2026-12-24')

describe('read-only Surveyor projection', () => {
  it('reuses root replay and the canonical next move', () => {
    const result = draw(base)
    expect(result.replay?.ending).toBe('growing')
    expect(result.frames[0].next).toBe('showUp')
  })
  it('keeps a shown but not closed root ripe', () => {
    expect(draw({ ...base, show: record('showUp', 24, { reached: 'ripened' }) }).replay?.ending).toBe('ripe')
  })
  it('does not ripen a partial Show Up', () => {
    expect(draw({ ...base, show: record('showUp', 24, { reached: 'watered' }) }).replay?.ending).toBe('growing')
  })
  it('does not treat a closed ticket without Show Up as picked', () => {
    const result = surveyPlot({ ...ticket, state: 'done', doneAt: '2026-12-24T13:00:00Z' }, { records: base, incomplete: [] }, '2026-12-24')
    expect(result.replay?.ending).not.toBe('picked')
    expect(result.replay?.matches).toBe(false)
  })
  it('withholds state and next move when a receipt is missing', () => {
    const result = draw(base, ticket, ['missing receipt'])
    expect(result.replay).toBeNull()
    expect(result.frames).toEqual([])
  })
  it('withholds state when record provenance does not match', () => {
    const result = draw({ wake: { ...base.wake, provenance: { ...base.wake.provenance, ticket: 'other' } } })
    expect(result.replay).toBeNull()
  })
  it('shows a known empty root as never planted rather than unknown', () => {
    const result = draw({})
    expect(result.replay?.ending).toBe('never planted')
    expect(result.frames[0].next).toBe('wakeUp')
  })
})
