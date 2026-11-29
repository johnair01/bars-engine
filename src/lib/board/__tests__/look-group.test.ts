import { describe, expect, it } from 'vitest'
import { groupedBasis, planLookSave, rehomedBasis } from '../look-group'

const members = [{ id: 'chh-places-look-1' }, { id: 'chh-places-look-2', group: 'chh-places-look-1' }, { id: 'chh-landing-look-1', group: 'chh-places-look-1' }]

describe('planLookSave', () => {
  it('carries a plain answer to the open looks in its group', () => {
    const p = planLookSave('chh-landing-look-1', { id: 'chh-landing-look-1', group: 'chh-places-look-1' }, { choice: 'A' }, members,
      new Set(['chh-places-look-2']))
    expect(p.carryTo).toEqual(['chh-places-look-2'])
    expect(p.skipTicket).toBe(false)
  })
  it('moves the tickets of a composted look to the open survivor and makes no compost ticket', () => {
    const p = planLookSave('chh-places-look-2', { id: 'chh-places-look-2', group: 'chh-places-look-1' },
      { choice: 'C', steer: 'Compost. Stalled: Superseded by another project.' }, members, new Set(['chh-places-look-1', 'chh-landing-look-1']))
    expect(p).toEqual({ carryTo: [], rehome: { from: ['chh-places-look-2'], to: 'chh-places-look-1' }, skipTicket: true })
  })
  it('composts a lone look as before', () => {
    const p = planLookSave('x-look-1', { id: 'x-look-1' }, { steer: 'Compost. Stalled: Lost charge.' }, [{ id: 'x-look-1' }], new Set())
    expect(p).toEqual({ carryTo: [], rehome: null, skipTicket: false })
  })
  it('hands the tickets of looks it supersedes to the answered look', () => {
    const p = planLookSave('a-look-2', { id: 'a-look-2', supersedes: ['a-look-1'] }, { choice: 'A' }, [{ id: 'a-look-2' }], new Set())
    expect(p.rehome).toEqual({ from: ['a-look-1'], to: 'a-look-2' })
  })
})

describe('basis', () => {
  it('keeps the old owner and records the move', () => {
    const b = rehomedBasis({ rows: ['a-look-1'] }, ['a-look-1'], 'a-look-2', '2026-11-29T00:00:00Z')
    expect(b.rows).toEqual(['a-look-1', 'a-look-2'])
    expect(b.moved).toEqual([{ from: ['a-look-1'], to: 'a-look-2', at: '2026-11-29T00:00:00Z' }])
  })
  it('lists every covered look on a group ticket once', () => {
    expect(groupedBasis({ rows: ['a'] }, ['a', 'b']).rows).toEqual(['a', 'b'])
  })
})
