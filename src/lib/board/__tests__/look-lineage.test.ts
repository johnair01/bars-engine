import { describe, expect, it } from 'vitest'
import { carryForwardNote, impliedPredecessors, lookStrand, normaliseSupersedes } from '../look-lineage'

describe('normaliseSupersedes', () => {
  it('turns `replaces` into `supersedes`, the field the board folds on', () => {
    const r = normaliseSupersedes('a-look-4', { look: true, replaces: ['a-look-1', 'a-look-2'] })
    expect(r.data.supersedes).toEqual(['a-look-1', 'a-look-2'])
    expect('replaces' in r.data).toBe(false)
    expect(r.changed).toBe(true)
  })
  it('wraps a bare string and drops a self link', () => {
    expect(normaliseSupersedes('a-look-2', { supersedes: 'a-look-1' }).data.supersedes).toEqual(['a-look-1'])
    expect(normaliseSupersedes('a-look-2', { supersedes: ['a-look-2', 'a-look-1'] }).data.supersedes).toEqual(['a-look-1'])
  })
  it('merges both fields and leaves a clean row untouched', () => {
    expect(normaliseSupersedes('x', { supersedes: ['a'], replaces: ['b', 'a'] }).data.supersedes).toEqual(['a', 'b'])
    const clean = { supersedes: ['a'] }
    expect(normaliseSupersedes('x', clean)).toEqual({ data: clean, changed: false, from: [] })
    const none = { look: true }
    expect(normaliseSupersedes('x', none).data).toBe(none)
  })
  it('keeps an explicit empty list, the parallel look', () => {
    expect(normaliseSupersedes('x', { supersedes: [] }).data.supersedes).toEqual([])
  })
})

describe('impliedPredecessors', () => {
  const siblings = ['m-look-1', 'm-look-2', 'm-look-3', 'm-other-look-1', 'mm-look-1']
  it('replaces the older open looks of the same strand', () => {
    expect(impliedPredecessors('m-look-3', { look: true }, siblings, new Set(['m-look-1', 'm-look-2', 'mm-look-1']))).toEqual(['m-look-1', 'm-look-2'])
  })
  it('skips answered looks, newer looks, other strands and non-looks', () => {
    expect(impliedPredecessors('m-look-2', { look: true }, siblings, new Set(['m-look-3']))).toEqual([])
    expect(impliedPredecessors('m-look-3', { q: 'x' }, siblings, new Set(['m-look-1']))).toEqual([])
  })
  it('respects an explicit supersedes, even empty', () => {
    expect(impliedPredecessors('m-look-3', { look: true, supersedes: [] }, siblings, new Set(['m-look-1']))).toEqual([])
  })
  it('reads the strand', () => { expect(lookStrand('pd-skip-tap-look-12')).toEqual({ stem: 'pd-skip-tap', n: 12 }); expect(lookStrand('gc-week')).toBeNull() })
})

describe('carryForwardNote', () => {
  it('names answers and notes, and stays silent when there is nothing to carry', () => {
    expect(carryForwardNote([{ id: 'a-look-1', state: 'open' }])).toBeNull()
    expect(carryForwardNote([{ id: 'a-look-1', state: 'answered', choice: 'B', steer: 'keep the sash' }])).toContain('keep the sash')
  })
})
