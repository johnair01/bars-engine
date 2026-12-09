import { describe, expect, it } from 'vitest'
import {
  formatCents,
  parseDollarsToCents,
  parseGiftInput,
  readGiftMetadata,
  GIFT_MIN_CENTS,
} from '../gift-card'

describe('coaching gift card', () => {
  it('reads dollar amounts as cents', () => {
    expect(parseDollarsToCents('75')).toBe(7500)
    expect(parseDollarsToCents('$75.5')).toBe(7550)
    expect(parseDollarsToCents('1,000')).toBe(100000)
    expect(parseDollarsToCents('seventy')).toBeNull()
    expect(parseDollarsToCents('-5')).toBeNull()
  })

  it('formats whole and part dollars', () => {
    expect(formatCents(7500)).toBe('$75')
    expect(formatCents(7550)).toBe('$75.50')
  })

  it('refuses a gift below the minimum or without a name', () => {
    expect(parseGiftInput({ amount: String(GIFT_MIN_CENTS / 100 - 1), toName: 'Ari', note: '' }).ok).toBe(false)
    expect(parseGiftInput({ amount: '75', toName: '  ', note: '' }).ok).toBe(false)
  })

  it('accepts a pay-what-feels-right gift and trims it', () => {
    expect(parseGiftInput({ amount: '40', toName: ' Ari ', note: ' for you ' })).toEqual({
      ok: true,
      amountCents: 4000,
      toName: 'Ari',
      note: 'for you',
    })
  })

  it('reads only coaching gift metadata back', () => {
    const raw = JSON.stringify({ kind: 'coaching-gift', amountCents: 7500, fromPlayerId: 'p1', fromName: 'A', toName: 'B', note: 'hi' })
    expect(readGiftMetadata(raw)?.amountCents).toBe(7500)
    expect(readGiftMetadata('{"kind":"other"}')).toBeNull()
    expect(readGiftMetadata('not json')).toBeNull()
    expect(readGiftMetadata(null)).toBeNull()
  })
})
