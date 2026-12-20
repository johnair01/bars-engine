import { describe, expect, it } from 'vitest'
import { SIGN_IN_GOAL, SIGN_IN_GUIDE, SIGN_IN_LANES, SIGN_IN_RECEIPT, ticketFromLaneSignIn } from '../lane-sign-in'
import { ticketKind } from '../lanes'

describe('ticketFromLaneSignIn', () => {
  it('names the goal, the shared access receipt and the exact sign-in command for one lane', () => {
    const t = ticketFromLaneSignIn('freebuff', new Date('2026-12-19T18:00:00Z'))
    expect(t.sourceKey).toBe('council/lane-access-card/freebuff@sign-in')
    expect(t.title).toBe('Freebuff: sign in through the board as test-admin')
    expect(t.lanes).toEqual(['freebuff'])
    expect(t.basis.goal).toBe(SIGN_IN_GOAL)
    expect(t.basis.files).toEqual([SIGN_IN_RECEIPT, SIGN_IN_GUIDE])
    expect(t.basis.receipt).toBe('living-engine-kaggle-shared-access-receipt-001')
    expect(t.brief).toContain('scripts/board/board_oauth.py signin --lane freebuff')
    expect(t.brief).toContain(SIGN_IN_RECEIPT)
  })
  it('gives every sign-in lane its own key, the same on a second press', () => {
    const keys = SIGN_IN_LANES.map(l => ticketFromLaneSignIn(l).sourceKey)
    expect(new Set(keys).size).toBe(SIGN_IN_LANES.length)
    expect(ticketFromLaneSignIn('zo', new Date(1)).sourceKey).toBe(ticketFromLaneSignIn('zo', new Date(2)).sourceKey)
  })
  it('reads as a plain build ticket, so DeepAI keeps its lane', () => {
    const t = ticketFromLaneSignIn('deepai')
    expect(ticketKind(t.title, t.brief, t.basis.rows)).toBe('build')
  })
})
