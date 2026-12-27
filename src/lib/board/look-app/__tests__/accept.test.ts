import { describe, expect, it } from 'vitest'
import { CARD_STACK_JS } from '../card-stack'

describe('accepting a card', () => {
  it('offers the answers before the moves, and Accept on the first card', () => {
    expect(CARD_STACK_JS).toContain("btn('data-accept', 'Accept', 'go')")
    expect(CARD_STACK_JS).toContain("begin('yes', {ways: [v.recommended]})")
    expect(CARD_STACK_JS.indexOf('recommendedFirst().map(way)')).toBeLessThan(CARD_STACK_JS.indexOf("pack('Play a move'"))
    expect(CARD_STACK_JS).toContain("v.cardKind === 'decide' || v.cardKind === 'judge'")
  })
})
