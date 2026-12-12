import { describe, expect, it } from 'vitest'
import { heroBlockFollowup } from '../hero-block'
describe('Hero Block follow-up', () => {
  it('offers support without claiming recipient acceptance', () => {
    expect(heroBlockFollowup('quest-1', 'claude', 'freebuff')).toMatchObject({
      practice: 'hero-block-practice-001', parentTicketId: 'quest-1',
      recipientLane: 'freebuff', handoffState: 'offered', optional: true,
      choices: ['contribute-support', 'make-deliberate-space'],
    })
  })
  it('does not offer on hold or same lane', () => {
    expect(heroBlockFollowup('quest-1', 'claude', 'hold')).toBeNull()
    expect(heroBlockFollowup('quest-1', 'claude', 'claude')).toBeNull()
  })
  it('requires a named ticket and both lanes', () => {
    expect(heroBlockFollowup('', 'claude', 'freebuff')).toBeNull()
    expect(heroBlockFollowup('quest-1', '', 'freebuff')).toBeNull()
  })
})
