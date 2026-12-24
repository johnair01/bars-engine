import { describe, expect, it } from 'vitest'
import { position, velocity } from '../loop-position'

const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 0, 0) + min * 60_000)
const move = (claimId: string, name: string, from: number, to: number | null, status = to === null ? 'open' : 'done') =>
  ({ claimId, move: name, status, openedAt: at(from), closedAt: to === null ? null : at(to) })

describe('where a chat is in its loop', () => {
  it('names the open stage, the stages done and skipped, and the minutes', () => {
    const p = position([move('c', 'wakeUp', 0, 2), move('c', 'openUp', 2, 3, 'skipped'), move('c', 'cleanUp', 3, null)], at(0), at(9), 'A ticket')
    expect(p).toMatchObject({ stage: 'cleanUp', minutesInStage: 6, minutesInLoop: 9 })
    expect(p.line).toBe('Loop on "A ticket": Wake Up ✓ · Open Up (skipped) · Clean Up (now) · Grow Up · Show Up. 6 min in this stage, 9 min in the loop.')
  })
})

describe('loop velocity', () => {
  it('times loops recorded as they ran and counts after-the-fact ones apart', async () => {
    const claim = (id: string, status: string, end: number | null, lease = 999) => ({ id, status, claimedAt: at(0), endedAt: end === null ? null : at(end), endReason: null, leaseUntil: at(lease) })
    const db = {
      workLoopClaim: { findMany: async () => [claim('ran', 'completed', 30), claim('after', 'completed', 1), claim('lapsed', 'active', null, 5), claim('open', 'active', null)] },
      workLoopMove: { findMany: async () => [
        move('ran', 'wakeUp', 0, 5), move('ran', 'openUp', 5, 25), move('ran', 'showUp', 25, 30),
        // Excused stages are passed through in seconds and do not make a loop look written down afterwards.
        { ...move('ran', 'cleanUp', 25, 25), exemption: null }, { ...move('ran', 'growUp', 25, 25), exemption: null },
        { ...move('ran', 'spare', 0, 0), exemption: [{ move: 'cleanUp' }, { move: 'growUp' }] },
        move('after', 'wakeUp', 0, 0.1), move('after', 'openUp', 0.1, 0.2), move('after', 'showUp', 0.2, 1),
      ] },
    } as never
    const v = await velocity(db, { days: 2, now: at(60) })
    expect(v).toMatchObject({ started: 4, finished: 2, finishedPerDay: 1, dropped: 1, open: 1, recordedAfterTheFact: 1 })
    expect(v.minutesClaimToClose).toEqual({ n: 1, median: 30, p90: 30 })
    expect(v.minutesByStage.openUp).toEqual({ n: 1, median: 20, p90: 20 })
  })
})
