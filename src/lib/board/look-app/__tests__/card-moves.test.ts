import { describe, expect, it } from 'vitest'
import { ticketFromAnswer } from '@/lib/work/ticket'
import { CARD_KINDS, CARD_MOVES, EXITS, FRONT, UNMATCHED, type CardKind } from '../card-moves'
import { CARD_STACK_CSS, CARD_STACK_JS } from '../card-stack'
import { answerBody, lookView, savedLine } from '../view'

const row = (cardKind?: string, extra = {}) => ({
  kind: 'questions', q: 'Which way?', faces: ['regent'], recommended: 'A', ...(cardKind ? { cardKind } : {}),
  options: [{ v: 'A', label: 'A. This way (recommended)' }, { v: 'B', label: 'B. That way' }], ...extra,
})
const now = new Date('2026-12-23T19:00:00Z')
const panel = () => {
  const w = {} as { cardMoves: { body: (v: unknown, a: unknown) => Record<string, unknown>; split: (t: string, fits: (t: string, n: number) => boolean) => string[] } }
  new Function('window', CARD_STACK_JS)(w)
  return w.cardMoves
}

describe('the card stack', () => {
  it('holds one playing-card size: 5:7, clipped, never grown', () => {
    expect(CARD_STACK_CSS).toMatch(/\.cs-pile\{[^}]*width:var\(--w\);height:calc\(var\(--w\)\*1\.4\)/)
    expect(CARD_STACK_CSS).not.toMatch(/overflow(-y)?:(auto|scroll)/)
  })

  it('deals long text onto more cards, after a sentence, and loses no word', () => {
    const { split } = panel()
    const text = 'One two three. Four five six seven. Eight nine. ' + 'word '.repeat(30) + 'end.'
    const cards = split(text, (t) => t.length <= 40)
    expect(cards.join(' ')).toBe(text.trim())
    expect(cards.every((c) => c.length <= 40)).toBe(true)
    expect(cards[0]).toBe('One two three. Four five six seven.')
    expect(split('', () => true)).toEqual([])
    // A first card already full of picture and title passes the whole text on.
    expect(split('A sentence.', (_t, n) => n > 0)).toEqual(['', 'A sentence.'])
    // A word longer than a card still lands on one, so the deal ends.
    expect(split('abc', () => false).slice(0, 2)).toEqual(['', 'abc'])
  })
})

describe('the card moves', () => {
  it('every front button is on the list, and ids are unique', () => {
    const ids = CARD_MOVES.map((m) => m.id)
    expect(new Set([...ids, ...EXITS.map((m) => m.id)]).size).toBe(ids.length + EXITS.length)
    for (const kind of CARD_KINDS) for (const id of FRONT[kind]) expect(ids).toContain(id)
  })

  it('each kind shows its own front, and every other move sits behind it', () => {
    for (const kind of CARD_KINDS) {
      const v = lookView('x-q-1', row(kind), null)
      expect(v.front.map((m) => m.id)).toEqual(FRONT[kind as CardKind])
      expect(v.front.length + v.more.length).toBe(CARD_MOVES.length)
    }
  })

  it('a row that names no kind is judged when it is a look and decided otherwise', () => {
    expect(lookView('x-look-1', row(), null).cardKind).toBe('judge')
    expect(lookView('x-q-1', row(), null).cardKind).toBe('decide')
    expect(lookView('x-q-1', row('banana'), null).cardKind).toBe('decide')
  })

  it('the phone page saves the same document as the card in Claude, for every move', () => {
    const v = lookView('x-q-1', row('decide'), null)
    const { body } = panel()
    for (const id of [...CARD_MOVES.map((m) => m.id), ...EXITS.map((m) => m.id), UNMATCHED])
      for (const note of ['the left  arm', '']) {
        const takesWay = CARD_MOVES.find((m) => m.id === id)?.takesWay
        const work = !EXITS.some((m) => m.id === id)
        const a = { move: id, note, ...(takesWay ? { choice: 'B' } : {}), ...(work ? { lane: 'zo', campaign: ' Living  Binding ' } : {}),
          ...(id === 'compost' ? { stall: 'too_big', keep: ['idea'] } : {}) }
        const made = answerBody(v, a, 'x', now)
        if ('error' in made) { expect(note).toBe(''); continue }
        expect({ ...body(v, a), savedAt: now.toISOString(), via: 'x' }).toEqual(made.body)
      }
  })

  it('refuses a button with nothing to work, an unknown lane and an answer the card does not hold', () => {
    const v = lookView('x-look-1', row(), null)
    expect(answerBody(v, { move: 'fix' }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'fix', note: 'arm', lane: 'nonesuch' }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'yes' }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'yes', choice: 'Z' }, 'x', now)).toHaveProperty('error')
  })

  const press = (input: Record<string, unknown>, r: Record<string, unknown> = row()) => {
    const v = lookView('x-look-1', r, null)
    const made = answerBody(v, input, 'x', now)
    if ('error' in made) throw new Error(made.error)
    return { line: savedLine(v, made.body), ticket: ticketFromAnswer('council', 'questions', 'x-look-1', made.body, r as never) }
  }

  it('sends the work to the lane and campaign he named, with his words unaltered', () => {
    const { ticket, line } = press({ move: 'fix', note: 'Her left arm is wrong', lane: 'zo', campaign: 'Living Binding' })
    expect(ticket).toMatchObject({ lanes: ['zo'], explicitLanes: true, title: 'Fix this: Her left arm is wrong',
      basis: { cardMove: 'fix', campaign: 'Living Binding' } })
    expect(ticket!.brief).toContain('with the note: "Her left arm is wrong"')
    expect(line).toContain('sent to Zo, in the campaign Living Binding')
  })

  it('a card he sends nowhere keeps the usual lanes and carries no campaign', () => {
    const { ticket } = press({ move: 'explain' })
    expect(ticket!.lanes).toEqual(['claude'])
    expect(ticket!.explicitLanes).toBeUndefined()
    expect(ticket!.basis.campaign).toBeUndefined()
  })

  it('compost and not now make no ticket, and a parked card can still be answered', () => {
    expect(press({ move: 'compost', stall: 'too_big' }).ticket).toBeNull()
    expect(press({ move: 'not-now', note: 'after the launch' }).ticket).toBeNull()
    const parked = lookView('x-look-1', row(), { choice: '', label: 'Later', deferred: true })
    expect(parked).toMatchObject({ answered: null, parked: true })
  })

  it('a plain yes on a look makes no ticket unless he names a lane', () => {
    const look = row(undefined, { look: true, options: [{ v: 'A', label: 'A. Yes, keep it' }] })
    expect(press({ move: 'yes', choice: 'A' }, look).ticket).toBeNull()
    expect(press({ move: 'yes', choice: 'A', lane: 'zo' }, look).ticket!.lanes).toEqual(['zo'])
  })
})
