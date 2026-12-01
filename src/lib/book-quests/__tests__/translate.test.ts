import { describe, it, expect } from 'vitest'
import { cards, cardStatus, lintCard, type CalrunianCard } from '../translate'

describe('Calrunian translation grammar', () => {
  it('is marked agent-draft in data', () => expect(cardStatus).toBe('agent-draft'))
  for (const [id, card] of Object.entries(cards)) {
    it(`${id} passes the lint`, () => expect(lintCard(id, card)).toEqual([]))
  }
  it('holds the eight quests the Elder and the givers can offer', () => expect(Object.keys(cards)).toHaveLength(8))
  it('the lint catches book voice', () => {
    const bad: CalrunianCard = {
      ...cards['embodiment-exercise'],
      sign: 'Shaman Journal',
      act: 'Reflect on your journey and identify insights about yourself over the next several weeks of your whole living.',
    }
    const found = lintCard('bad', bad).join('\n')
    expect(found).toMatch(/face word "shaman"/)
    expect(found).toMatch(/"reflect"/)
    expect(found).toMatch(/over 16 words/)
    expect(found).toMatch(/names nothing/)
  })
})
