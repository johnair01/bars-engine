import { describe, it, expect } from 'vitest'
import { cards, cardStatus, lintCard, type CalrunianCard } from '../translate'

describe('Calrunian translation grammar', () => {
  it('is marked agent-draft in data', () => expect(cardStatus).toBe('agent-draft'))
  for (const [id, card] of Object.entries(cards)) {
    it(`${id} passes the lint`, () => expect(lintCard(id, card)).toEqual([]))
  }
  it('holds the eight quests the Elder and the givers can offer', () => expect(Object.keys(cards)).toHaveLength(8))
  it('the lint catches book voice, face names and a card that points to its book', () => {
    const base = cards['embodiment-exercise']
    const bad: CalrunianCard = {
      ...base,
      sign: 'Shaman Journal',
      moves: {
        ...base.moves,
        wakeUp: ['The book says to reflect on your journey.', 'Read chapter two first.'],
        showUp: ['Reflect on your journey and identify insights about yourself over the next several weeks of your whole living.'],
      },
    }
    const found = lintCard('bad', bad).join('\n')
    expect(found).toMatch(/clunky word "shaman"/)
    expect(found).toMatch(/word "reflect"/)
    expect(found).toMatch(/word "book"/)
    expect(found).toMatch(/word "chapter"/)
    expect(found).toMatch(/over 16 words/)
    expect(found).toMatch(/names nothing/)
    expect(found).toMatch(/You chose to learn/)
  })
  it('every card runs the five moves, and the Elders advise inside Grow Up', () => {
    for (const c of Object.values(cards)) {
      expect(Object.keys(c.moves)).toEqual(['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'])
      expect(c.moves.growUp[1]).toMatch(/^Elders say:/)
    }
  })
})
