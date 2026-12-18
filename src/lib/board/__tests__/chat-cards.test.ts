import { describe, it, expect } from 'vitest'
import { buildChatCards, pictureOf, cardFrom } from '../chat-cards-pure'

const row = (extra = {}) => ({ kind: 'questions', options: [{ v: 'A', label: 'Keep it. Ship now.' }, { v: 'B', label: 'Redo it' }], rec: 'B', ...extra })
const src = (id: string, total: number, r: Record<string, unknown> | null = row()) => ({
  id, q: 'Which way should the look go? More words.', postedAt: '2026-12-10T00:00:00Z',
  stakes: { tickets: total, looks: 0, rows: 0, other: 0, total }, defaultOnTimeout: 'hold', defaultWhy: 'Money.', row: r })

describe('chat cards', () => {
  it('keeps list order, caps at three, drops rows with no options', () => {
    const { cards } = buildChatCards([src('a', 3), src('x', 2, null), src('b', 2), src('c', 1), src('d', 0)])
    expect(cards.map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })
  it('timeout dims and never acts', () => {
    const c = cardFrom(src('a', 1))
    expect(c.onTimeout).toMatchObject({ action: 'dim', neverActs: true, wouldHaveBeen: 'hold' })
  })
  it('answer goes through answer_row with the recommended option', () => {
    const c = cardFrom(src('a', 1))
    expect(c.answerWith).toEqual({ tool: 'answer_row', id: 'a', choice: 'B', via: 'chat' })
    expect(c.options.find((o) => o.recommended)?.v).toBe('B')
  })
  it('finds a picture and flags a look without one', () => {
    expect(pictureOf({ still: 'council/callsheets/stills/x/1.png' })).toBe('https://bars-engine.vercel.app/board/stills/x/1.png')
    expect(pictureOf({ examples: [{ src: 'https://e.com/a.jpg' }] })).toBe('https://e.com/a.jpg')
    expect(cardFrom(src('a', 1, row({ look: true }))).needsPicture).toBe(true)
  })
  it('why names what it frees', () => {
    expect(cardFrom(src('a', 2)).why).toContain('2 waiting items')
  })
})
