import { allAlchemyStates } from '@/lib/alchemy/alchemy-graph'
import { planPracticeRoutes } from '@/lib/alchemy/move-planner'
import { describe, expect, it } from 'vitest'
import { ticketFromAnswer } from '@/lib/work/ticket'
import { LANES } from '@/lib/work/lanes'
import { CARD_KINDS, CARD_MOVES, EXITS, FRONT, type CardKind } from '../card-moves'
import { LANE_CHOICES, PLAY_IDS, PLAY_QUESTIONS, type Play } from '../card-play'
import { CARD_STACK_CSS, CARD_STACK_JS } from '../card-stack'
import { answerBody, lookView, savedLine } from '../view'

const row = (cardKind?: string, extra = {}) => ({
  kind: 'questions', q: 'Which way?', faces: ['regent'], recommended: 'A', ...(cardKind ? { cardKind } : {}),
  options: [{ v: 'A', label: 'A. This way (recommended)' }, { v: 'B', label: 'B. That way' }], ...extra,
})
const now = new Date('2026-12-23T19:00:00Z')
const panel = () => {
  const w = {} as { cardMoves: { split: (t: string, fits: (t: string, n: number) => boolean) => string[] } }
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

  /** The first choice of every question the card asks, as he would play it with no words at all. */
  const firstPlay = (v: ReturnType<typeof lookView>, id: string): Play => {
    const play: Play = { move: id }
    for (const q of PLAY_QUESTIONS[id]) {
      if (q.when && !Object.entries(q.when).every(([k, x]) => play[k] === x)) continue
      const from = (q.source ? v.held[q.source] : q.choices)
        .filter((c) => Object.entries(q.legal ?? {}).every(([k, map]) => map[play[k] as string].includes(c.v)))
      if (q.kind === 'day') play[q.name] = '2027-01-02'
      else if (from.length) play[q.name] = q.kind === 'many' ? [from[0].v] : from[0].v
    }
    return play
  }

  it('the typed models and the button list name the same moves, and the same lanes as the work queue', () => {
    expect([...PLAY_IDS].sort()).toEqual([...CARD_MOVES, ...EXITS].map((m) => m.id).sort())
    expect(LANE_CHOICES.map((l) => l.v)).toEqual([...LANES])
  })

  it('every move plays by its choices alone, and none of them needs his own words', () => {
    const v = lookView('x-q-1', row('decide'), null)
    for (const id of PLAY_IDS) {
      const made = answerBody(v, { play: firstPlay(v, id) }, 'x', now)
      expect(made, id).toHaveProperty('body')
      expect(PLAY_QUESTIONS[id].some((q) => q.name === 'own_words'), id).toBe(false)
    }
  })

  it('offers the fifteen feeling-states of the alchemy graph, and only the pairs its growth planner can route', () => {
    const [from, to] = PLAY_QUESTIONS['other-ways']
    const states = allAlchemyStates()
    for (const q of [from, to]) {
      expect(q.choices.map((c) => c.v).sort()).toEqual(states.map((s) => s.key).sort())
      for (const s of states) expect(q.choices.find((c) => c.v === s.key)!.label.toLowerCase()).toBe(s.label.toLowerCase())
    }
    for (const a of states) for (const b of states) {
      const routed = a.key !== b.key && planPracticeRoutes(a, b, { maxPaths: 1 }).length > 0
      expect(to.legal!.from_state[a.key].includes(b.key), `${a.key} -> ${b.key}`).toBe(routed)
    }
  })

  it('refuses a save that does not validate', () => {
    const v = lookView('x-look-1', row(undefined, { still: 'https://x/y.jpg' }), null, ['Living Binding'])
    const bad: Record<string, unknown>[] = [
      { move: 'other-ways' },                                               // nothing picked
      { move: 'other-ways', own_words: 'make it feel nice' },               // words in place of a choice
      { move: 'other-ways', from_state: 'anger:dissatisfied' },             // nowhere to go
      { move: 'other-ways', to_state: 'anger:satisfied' },                  // no start
      { move: 'other-ways', from_state: 'nice', to_state: 'anger:satisfied' },
      { move: 'other-ways', from_state: 'anger:satisfied', to_state: 'anger:satisfied' },  // the same state is no move
      { move: 'other-ways', from_state: 'joy:satisfied', to_state: 'fear:dissatisfied' },  // the planner never steps down
      { move: 'other-ways', from_state: 'anger:dissatisfied', to_state: 'anger:satisfied', note: 'x' },  // a field the model does not know
      { move: 'unmatched', own_words: 'x' },                                // a note with no move
      { move: 'fix', where: 'her left arm', defect: 'missing' },            // a part this card does not hold
      { move: 'fix', where: 'picture', defect: 'missing', lane: 'nonesuch' },
      { move: 'fix', where: 'picture', defect: 'missing', campaign: 'Nobody made this' },
      { move: 'yes' }, { move: 'yes', ways: [] }, { move: 'yes', ways: ['Z'] }, { move: 'yes', ways: ['A', 'B'] },
      { move: 'done', happened: 'did-it' },                                 // this card holds answers, so one is needed
      { move: 'faces', faces: ['sage', 'sage'], bring: 'research' },
      { move: 'when', limit: 'one-day' }, { move: 'when', limit: 'january', on: '2027-01-02' },
      { move: 'when', limit: 'one-day', on: 'soon' },
      { move: 'compost', stall: 'too_big', lane: 'zo' },
    ]
    for (const play of bad) expect(answerBody(v, { play }, 'x', now), JSON.stringify(play)).toHaveProperty('error')
    for (const play of [null, 'fix', [], {}]) expect(answerBody(v, { play }, 'x', now)).toHaveProperty('error')
    expect(answerBody(v, { move: 'fix', note: 'arm' }, 'x', now)).toHaveProperty('error') // the open note this replaces
  })

  it('a card with no answers offers no Yes, and still takes Done', () => {
    const v = lookView('x-q-1', row('tell', { options: [] }), null)
    expect([...v.front, ...v.more].map((m) => m.id)).not.toContain('yes')
    expect(answerBody(v, { play: { move: 'done', happened: 'sent' } }, 'x', now)).toHaveProperty('body')
  })

  it('a row can name finer parts of its picture, and a fix points at one', () => {
    const r = row(undefined, { parts: [{ v: 'left-arm', label: 'Her left arm' }] })
    expect(press({ move: 'fix', where: 'left-arm', defect: 'passes-through' }, r).body.said).toBe('Her left arm; It passes through something')
  })

  const press = (play: Record<string, unknown>, r: Record<string, unknown> = row()) => {
    const v = lookView('x-look-1', r, null, ['Living Binding'])
    const made = answerBody(v, { play }, 'x', now)
    if ('error' in made) throw new Error(made.error)
    return { body: made.body, line: savedLine(v, made.body), ticket: ticketFromAnswer('council', 'questions', 'x-look-1', made.body, r as never) }
  }

  it('sends the typed work to the lane and campaign he named, with his own words unaltered beside it', () => {
    const play = { move: 'other-ways', from_state: 'anger:dissatisfied', to_state: 'anger:satisfied', like: 'cards', lane: 'zo', campaign: 'Living Binding', own_words: 'like the harbour  at night' }
    const { ticket, line } = press(play)
    expect(ticket).toMatchObject({ lanes: ['zo'], explicitLanes: true, title: 'Show me other ways: From frustration to triumph; Cards in the hand',
      basis: { cardMove: 'other-ways', campaign: 'Living Binding', play } })
    expect(ticket!.brief).toContain('choosing: From frustration to triumph; Cards in the hand, and in his own words: "like the harbour  at night"')
    expect(line).toContain('sent to Zo, in the campaign Living Binding')
  })

  it('a design truth and a rule read back as sentences', () => {
    expect(press({ move: 'add-design', subject: 'spirit', does: 'vouches-for', object: 'player' }).body.said).toBe('A spirit vouches for the player')
    expect(press({ move: 'make-rule', force: 'never', what: 'words-on-screen', reach: 'this-kind' }).body.said).toBe('Never: words on the screen: this kind of work')
  })

  it('a card he sends nowhere keeps the usual lanes and carries no campaign', () => {
    const { ticket } = press({ move: 'cant-see', got: 'nothing' })
    expect(ticket!.lanes).toEqual(['claude'])
    expect(ticket!.explicitLanes).toBeUndefined()
    expect(ticket!.basis.campaign).toBeUndefined()
  })

  it('compost and not now make no ticket, and a parked card can still be answered', () => {
    expect(press({ move: 'compost', stall: 'too_big', keep: ['idea'] }).ticket).toBeNull()
    expect(press({ move: 'not-now' }).ticket).toBeNull()
    expect(press({ move: 'not-now', back: 'a-month' }).line).toContain('parked x-look-1 for now: In a month')
    const parked = lookView('x-look-1', row(), { choice: '', label: 'Later', deferred: true })
    expect(parked).toMatchObject({ answered: null, parked: true })
  })

  it('a plain yes on a look makes no ticket unless he names a lane', () => {
    const look = row(undefined, { look: true, options: [{ v: 'A', label: 'A. Yes, keep it' }] })
    expect(press({ move: 'yes', ways: ['A'] }, look).ticket).toBeNull()
    expect(press({ move: 'yes', ways: ['A'], lane: 'zo' }, look).ticket!.lanes).toEqual(['zo'])
  })
})
