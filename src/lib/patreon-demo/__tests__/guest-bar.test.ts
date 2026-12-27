import { describe, expect, it } from 'vitest'
import { BAR_ID_RE, cleanGuestBar } from '../guest-bar'

describe('guest BAR sheet', () => {
  it('keeps the known fields and drops the rest', () => {
    const s = cleanGuestBar({ title: ' Rain bell ', text: 'ring it', tags: ['wake', '', 'grow'], goal: 3, evil: 'x', canon: true })
    expect(s).toEqual({ title: 'Rain bell', text: 'ring it', tags: ['wake', 'grow'], goal: 3 })
  })
  it('refuses a BAR with no campaign goal, or an empty one', () => {
    expect(cleanGuestBar({ title: 'A', text: 'b' })).toBeNull()
    expect(cleanGuestBar({ title: 'A', goal: 0 })).toBeNull()
    expect(cleanGuestBar({ title: 'A', goal: 21 })).toBeNull()
    expect(cleanGuestBar({ goal: 2 })).toBeNull()
    expect(cleanGuestBar(null)).toBeNull()
    expect(cleanGuestBar([])).toBeNull()
  })
  it('keeps only plain extra fields', () => {
    const s = cleanGuestBar({ title: 'A', goal: 1, extra: { mood: 'calm', n: 2, ok: true, 'bad key': 'x', o: { a: 1 } } })
    expect(s!.extra).toEqual({ mood: 'calm', n: 2, ok: true })
  })
  it('never lets the client set canon', () => {
    expect(cleanGuestBar({ title: 'A', goal: 1, canon: true })).not.toHaveProperty('canon')
  })
  it('checks BAR ids', () => {
    expect(BAR_ID_RE.test('bar-1_a')).toBe(true)
    expect(BAR_ID_RE.test('../x')).toBe(false)
  })
})
