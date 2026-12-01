import { describe, it, expect } from 'vitest'
import { newQuest, asQuest, offer, hold, meet } from '../quest-state'

const on = '2026-11-29'
describe('first quest state', () => {
  it('walks none, offered, held, met and keeps the history', () => {
    const o = offer(newQuest(), { giftRef: 'g1', on })
    const h = hold(o.record, { on })
    const m = meet(h.record, { on })
    expect([o.ok, h.ok, m.ok]).toEqual([true, true, true])
    expect(m.record.state).toBe('met')
    expect(m.record.history.map(s => s.state)).toEqual(['offered', 'held', 'met'])
    expect(m.record.giftRef).toBe('g1')
  })
  it('holds the Diplomat Elder as a field that another Elder can fill', () => {
    expect(newQuest().offerer).toBe('diplomat')
    expect(offer(newQuest(), { giftRef: 'g', on, offerer: 'shaman' }).record.offerer).toBe('shaman')
  })
  it('refuses a skipped or repeated step and leaves the record alone', () => {
    const q = newQuest()
    expect(hold(q, { on }).ok).toBe(false)
    expect(meet(q, { on }).ok).toBe(false)
    const o = offer(q, { giftRef: 'g', on }).record
    const again = offer(o, { giftRef: 'g2', on })
    expect(again.ok).toBe(false)
    expect(again.record).toBe(o)
    expect(meet(o, { on }).ok).toBe(false)
  })
  it('needs a gift to open', () => {
    expect(offer(newQuest(), { giftRef: '', on }).ok).toBe(false)
  })
  it('reads a malformed row as a fresh quest', () => {
    expect(asQuest(null)).toEqual(newQuest())
    expect(asQuest({ state: 'bogus', history: 'x' }).state).toBe('none')
  })
})

describe('the Elder offer line', () => {
  it('holds the line Wendell picked on ffl-elder-words-2', async () => {
    const { ELDER_OFFER_LINE } = await import('../quest-state')
    expect(ELDER_OFFER_LINE).toBe('Come in off the path. Your crop came up, so set this basket by the door and fill it from your bed. The pot in the hall is empty until you bring something.')
  })
})
