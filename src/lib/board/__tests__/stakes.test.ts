import { describe, expect, it } from 'vitest'
import { rankByStakes, defaultFor, stakesOf } from '../stakes'

describe('stakes', () => {
  it('counts blocked nodes by type', () => {
    expect(stakesOf(['ticket:a', 'ticket:b', 'row:x', 'pr:o/r#1']).total).toBe(4)
    expect(stakesOf(['ticket:a']).tickets).toBe(1)
  })
  it('never lets silence approve money, posts, invites or permissions', () => {
    const none = stakesOf([])
    for (const q of ['Pay for the Tripo credits?', 'Publish the Patreon post?', 'Invite the sect to the village?', 'Grant the box access?'])
      expect(defaultFor(q, none).defaultOnTimeout).toBe('hold')
  })
  it('keeps current when tickets wait, else takes the recommended', () => {
    expect(defaultFor('Which hair?', stakesOf(['ticket:a'])).defaultOnTimeout).toBe('keep-current')
    expect(defaultFor('Which hair?', stakesOf([])).defaultOnTimeout).toBe('take-recommended')
  })
  it('ranks by what each row blocks', () => {
    const r = rankByStakes(
      [{ id: 'a', q: 'A?', postedAt: '2026-12-01' }, { id: 'b', q: 'B?', postedAt: '2026-12-02' }],
      [{ fromNode: 'row:b', toNode: 'ticket:t1' }, { fromNode: 'row:b', toNode: 'ticket:t2' }])
    expect(r.map((x) => x.id)).toEqual(['b', 'a'])
    expect(r[0].stakes.tickets).toBe(2)
  })
})
