import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { answerFrom } from '../mcp-reads'

/** What an agent reads for a settled card, now that no page shows one (Quest 1, "the Council Board page is a blank template"). */
describe('answerFrom: the decision that holds', () => {
  const stamp = { decision: 'logged', recorded: '2026-11-11' }
  it('reads the original decision where a bulk Logged stamp covers it', () => {
    expect(answerFrom('a', null, null, stamp, { decision: 'stands', recorded: '2026-10-04' })).toMatchObject({ state: 'answered', choice: 'stands' })
  })
  it('reads the newest answer otherwise', () => {
    const original = { decision: 'left', recorded: '2026-10-04' }
    expect(answerFrom('a', null, null, { decision: 'right', recorded: '2026-10-09' }, original)).toMatchObject({ choice: 'right' })
    expect(answerFrom('a', { choice: 'up', savedAt: '2026-12-01T00:00:00Z' } as never, null, null, original)).toMatchObject({ choice: 'up' })
  })
  it('says unsettled, with both, when two answers tie', () => {
    const got = answerFrom('a', null, null, { decision: 'right', recorded: '2026-10-04' }, { decision: 'left', recorded: '2026-10-04' })
    expect(got.state).toBe('unsettled')
    expect(got.between).toHaveLength(2)
  })
  it('a card nobody answered is open, and an id nobody wrote is unknown', () => {
    expect(answerFrom('a', null, { q: 'x' } as never, null).state).toBe('open')
    expect(answerFrom('a', null, null, null).state).toBe('unknown id')
  })
})
