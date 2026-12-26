import { describe, expect, it } from 'vitest'
import { closingRow } from '../../closing-read'
import { rowErrors } from '../../rows'
import { answerBody, lookView } from '../view'
import { CARD_STACK_JS } from '../card-stack'

describe('the charge card', () => {
  const row = closingRow('t1', 'Count vibeulons', 'Built the count.', { feeling: 'Triumph', strength: 4 })
  const view = lookView('closing-read-t1-1', row as never, null)

  it('is its own contract: ten feelings, the agent read as words, a board row the rules accept', () => {
    expect(view.charge?.feelings).toHaveLength(10)
    expect(view.charge?.mine).toBe('My read: Triumph 4 of 5')
    expect(rowErrors(row as unknown as Record<string, unknown>)).toEqual([])
    expect(lookView('q1', { ...row, closingRead: undefined, cardKind: 'charge' } as never, null).charge).toBeDefined()
    expect(lookView('q2', { kind: 'questions', q: 'A or B?' } as never, null).charge).toBeUndefined()
  })

  it('saves several charges at once, in words the record reads back', () => {
    const made = answerBody(view, { play: { move: 'charge', charges: [{ feeling: 'Triumph', strength: 4 }, { feeling: 'Frustration', strength: 2 }], own_words: 'Peace 5 is what I wanted' } }, 'test')
    expect('body' in made && made.body.steer).toBe('Triumph 4, Frustration 2. In his own words: Peace 5 is what I wanted')
    const none = answerBody(view, { play: { move: 'charge', charges: [] } }, 'test')
    expect('body' in none && none.body.steer).toBe('Nothing moved.')
  })

  it('refuses what is not a feeling, a strength or a charge', () => {
    for (const play of [{ move: 'yes' }, { charges: [{ feeling: 'Joy', strength: 3 }] }, { charges: [{ feeling: 'Bliss', strength: 6 }] },
      { charges: [{ feeling: 'Bliss', strength: 1 }, { feeling: 'Bliss', strength: 2 }] }])
      expect('error' in answerBody(view, { play }, 'test')).toBe(true)
  })

  it('ships a script both card pages can run', () => {
    expect(() => new Function(CARD_STACK_JS)).not.toThrow()
  })
})
