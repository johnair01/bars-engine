import { describe, expect, it } from 'vitest'
import { ticketFromAnswer, ticketFromStep } from '../ticket'
import { cleanLanes, firstLitLane } from '../lanes'

const row = {
  q: 'Does this look like the work queues you want?',
  options: [{ v: 'A', label: 'A. Yes, build it this way (recommended)' }, { v: 'C', label: 'C. Redraw', then: 'Run round 3.' }],
}

describe('ticketFromAnswer', () => {
  it('sends his answer with the gate line when the option names no brief', () => {
    const t = ticketFromAnswer('council', 'questions', 'wq-look-3', { choice: 'A', steer: '', savedAt: '2026-10-31T02:02:43Z' }, row)!
    expect(t.sourceKey).toBe('council/questions/wq-look-3@A')
    expect(t.lanes).toEqual(['claude'])
    expect(t.basis).toMatchObject({ rows: ['wq-look-3'], answer: 'A', label: 'Yes, build it this way' })
    expect(t.brief).toContain('Wendell answered wq-look-3 on the Council Board: Yes, build it this way.')
    expect(t.brief).toContain('python3 board/gates.py wq-look-3 --line --live')
    expect(t.brief).toContain('this ticket is the gate\'s claim')
    expect(t.brief).not.toContain('--push')
    expect(t.title).toBe('Carry out "Yes, build it this way" from wq-look-3')
    expect(t.basis.contract).toMatchObject({ repo: 'wendell-britt/six-faces-council' })
    expect(t.basis.contract?.done).toContain('wq-look-3')
  })
  it("uses the chosen option's then, and keys a steer apart from the bare answer", () => {
    const t = ticketFromAnswer('council', 'questions', 'wq-look-3', { choice: 'C', steer: 'bigger worlds' }, row)!
    expect(t.brief).toContain('Run round 3.')
    expect(t.brief).toContain('"bigger worlds"')
    expect(t.sourceKey).toMatch(/^council\/questions\/wq-look-3@C\+[0-9a-f]{8}$/)
  })
  it('sends nothing for a save with no answer and no steer, and works without a row', () => {
    expect(ticketFromAnswer('council', 'questions', 'x', { choice: '', steer: ' ' }, null)).toBeNull()
    expect(ticketFromAnswer('council', 'questions', 'x', { steer: 'hold this' }, null)!.title).toBe('Act on his steer on x')
  })
  it("honours a row's own lanes, known lanes only", () => {
    expect(ticketFromAnswer('council', 'questions', 'x', { choice: 'A' }, { lanes: ['freebuff', 'nonesuch'] })!.lanes).toEqual(['freebuff'])
  })
})

describe('answer tickets carry work (R14)', () => {
  const look = { q: 'Do the poses read right?', look: true, goal: 'career-q1',
    options: [{ v: 'A', label: 'A. Poses read right (recommended)' },
              { v: 'B', label: 'B. Close, with a note' },
              { v: 'C', label: 'C. Redraw', c: 'Claude redraws the four poses from the sheet. Then a new look posts.' }] }
  it('makes no ticket for a plain yes on a look, a compost, or an option that moves nothing', () => {
    expect(ticketFromAnswer('council', 'questions', 'lk', { choice: 'A' }, look)).toBeNull()
    expect(ticketFromAnswer('council', 'questions', 'lk', { steer: 'Compost: Missing context.' }, look)).toBeNull()
    const quiet = { q: 'Card reads right?', options: [{ v: 'A', label: 'A. Card reads right', c: 'Nothing moves. The text stays as drafted.' }] }
    expect(ticketFromAnswer('council', 'questions', 'm', { choice: 'A' }, quiet)).toBeNull()
    expect(ticketFromAnswer('council', 'questions', 'x', { choice: 'A' }, { options: [{ v: 'A', label: 'A. Yes', nowork: true }] })).toBeNull()
  })
  it('keeps work: a note on a look, and an option that names work, titled by the work with repo, done and goal', () => {
    const note = ticketFromAnswer('council', 'questions', 'lk', { choice: 'B', steer: 'bigger hands' }, look)!
    expect(note.title).toBe('Carry out "Close, with a note" from lk')
    const redraw = ticketFromAnswer('council', 'questions', 'lk', { choice: 'C' }, look)!
    expect(redraw.title).toBe('Claude redraws the four poses from the sheet')
    expect(redraw.basis.contract).toMatchObject({ repo: 'wendell-britt/six-faces-council', goal: 'career-q1' })
    expect(redraw.title).not.toBe(look.q)
  })
  it('lets a row contract win over the defaults', () => {
    const t = ticketFromAnswer('council', 'questions', 'x', { choice: 'A' }, { options: [{ v: 'A', label: 'A. Build it', contract: { repo: 'johnair01/bars-engine', done: 'It ships.' } }] })!
    expect(t.basis.contract).toMatchObject({ repo: 'johnair01/bars-engine', done: 'It ships.' })
  })
})

describe('lanes', () => {
  it('cleans a lane list and never leaves it empty', () => {
    expect(cleanLanes(['claude', 'claude', 'nope'])).toEqual(['claude'])
    // Freebuff left the default order on 2026-12-02: it takes work only by a steer, never by a save in another lane.
    expect(cleanLanes(undefined)).toEqual(['claude'])
  })
  it('takes the first lit lane, and answers no lane when every lamp is out', () => {
    expect(firstLitLane(['claude', 'freebuff'], new Set(['claude']))).toBe('freebuff')
    // The old answer was the last lane whatever its lamp; that is how an exhausted lane received work
    // (dispatch-admission-root-cause-001). No lit lane now reads undefined, and pushTicket holds the ticket instead.
    expect(firstLitLane(['claude', 'freebuff'], new Set(['claude', 'freebuff']))).toBeUndefined()
  })
})

describe('pull now', () => {
  it('makes one claude-lane ticket per minute with the pull:now row', async () => {
    const { ticketFromPullNow } = await import('../harbour-send')
    const a = ticketFromPullNow(new Date('2026-11-02T22:30:05Z'))
    const b = ticketFromPullNow(new Date('2026-11-02T22:30:50Z'))
    expect(a.sourceKey).toBe(b.sourceKey)
    expect(a.basis.rows).toEqual(['pull:now'])
    expect(a.lanes).toEqual(['claude'])
  })
})

describe('ticketFromStep', () => {
  const card = { title: 'Spec out a way to translate Self-Help and Therapy books into game content and quests' }
  it('makes a Claude-lane Shaman intake ticket carrying the step id and his note', () => {
    const t = ticketFromStep('council', 'steps', 'st-21', { ...card, grow: { kind: 'grow', face: 'Shaman', text: 'start with CBT', at: '2026-11-03T19:00:00Z' } })!
    expect(t.title).toBe(('Shaman intake: ' + card.title).slice(0, 89) + '…')
    expect(t.lanes).toEqual(['claude'])
    expect(t.sourceKey).toBe('council/steps/st-21@grow:2026-11-03T19:00:00Z')
    expect(t.brief).toContain('steps/st-21')
    expect(t.brief).toContain('"start with CBT"')
  })
  it('names the card by the words Your steps saves under do, never by its id', () => {
    const t = ticketFromStep('council', 'steps', 'ttv-cmvykjlie000fxpmg793m9w6r', { do: 'Spec out a way to translate books', grow: { face: 'Shaman', at: 'a' } })!
    expect(t.title).toBe('Shaman intake: Spec out a way to translate books')
    expect(t.brief).toContain('"Spec out a way to translate books"')
  })
  it('titles a fit read by face and a council read plainly', () => {
    expect(ticketFromStep('council', 'steps', 's', { title: 'X', grow: { kind: 'fit', face: 'Architect', at: 'a' } })!.title).toBe('Architect read: X')
    expect(ticketFromStep('council', 'steps', 's', { title: 'X', grow: { kind: 'council', at: 'a' } })!.title).toBe('Council read: X')
  })
  it('makes nothing once a reading at or after grow.at exists, or without grow, or on another board', () => {
    const grow = { face: 'Shaman', at: '2026-11-03T19:00:00Z' }
    expect(ticketFromStep('council', 'steps', 's', { ...card, grow, grown: [{ at: '2026-11-03T19:05:00Z' }] })).toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...card, grow, grown: [{ at: '2026-11-02T10:00:00Z' }] })).not.toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...card, grow: null })).toBeNull()
    expect(ticketFromStep('nonprofit', 'steps', 's', { ...card, grow })).toBeNull()
  })
  it('keys a resave to the same ticket and a second hand-off to a new one', () => {
    const k = (at: string) => ticketFromStep('council', 'steps', 's', { ...card, grow: { face: 'Shaman', at } })!.sourceKey
    expect(k('t1')).toBe(k('t1'))
    expect(k('t1')).not.toBe(k('t2'))
  })
})

import { ticketFromLever } from '../ticket'

describe('ticketFromLever', () => {
  const row = { q: 'x', card: { project: 'Harbour', front: { next_step: 'Draw the tide.' } } }
  const pull = { move: 'claude_takes_it', savedAt: '2026-11-04T01:00:00Z' }
  it('makes a ready claude ticket that names the receipt first', () => {
    const t = ticketFromLever('council', 'positions', 'c1', pull, row)!
    expect(t.sourceKey).toBe('council/positions/c1@lever:2026-11-04T01:00:00Z')
    expect(t.lanes).toEqual(['claude'])
    expect(t.basis).toMatchObject({ rows: ['c1'] })
    expect(t.brief).toContain('python3 board/receipt.py write c1')
    expect(t.title).toBe('Draw the tide.')
    expect(t.state).toBeUndefined()
  })
  it('holds when the save or the card carries a hold', () => {
    expect(ticketFromLever('council', 'positions', 'c1', { ...pull, hold: { text: 'wait', at: 'z' } }, row)!.state).toBe('held')
    const held = { ...row, card: { ...row.card, hold: { text: 'money gate', at: 'z' } } }
    const t = ticketFromLever('council', 'positions', 'c1', pull, held)!
    expect(t.state).toBe('held')
    expect(t.brief).toContain('money gate')
  })
  it('ignores other moves and collections', () => {
    expect(ticketFromLever('council', 'positions', 'c1', { move: 'steer' }, row)).toBeNull()
    expect(ticketFromLever('council', 'questions', 'c1', pull, row)).toBeNull()
  })
  it('names the wildcard branch and says it never gates the main card', () => {
    const w = { ...row, card: { ...row.card, wildcard: { branch: 'wildcard/hum' } } }
    const t = ticketFromLever('council', 'positions', 'wild-c1-hum', pull, w)!
    expect(t.brief).toContain('wildcard/hum')
    expect(t.brief).toContain("never gates the main card's merge")
  })
})

describe('ticketFromNotYet (a not yet on a look)', () => {
  const now = new Date('2026-11-25T02:00:00Z')
  const look = { do: 'Look at the seven givers', look: true, list: 'heaven-sect-givers', charge: 'fire',
    note: 'We built these off the deprecated dusk figure', noteAt: '2026-11-25T01:00:00Z', done: true }
  it('makes a Claude ticket that carries his note unaltered and the move his tap names', () => {
    const t = ticketFromStep('council', 'steps', 'hsg-look-1', look, now)!
    expect(t.lanes).toEqual(['claude'])
    expect(t.sourceKey).toBe('council/steps/hsg-look-1@notyet:2026-11-25T01:00:00Z')
    expect(t.brief).toContain('"We built these off the deprecated dusk figure"')
    expect(t.brief).toContain('move is proof')
    expect(t.brief).toContain('--strand heaven-sect-givers')
    expect(t.basis).toMatchObject({ rows: ['hsg-look-1'], answer: 'notyet:fire' })
  })
  it('makes nothing for a stale note, a sealed yes, an earth tap, a step that is not a look, or no tap', () => {
    expect(ticketFromStep('council', 'steps', 's', { ...look, noteAt: '2026-11-13T19:24:40Z' }, now)).toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...look, sealed: '2026-11-25T01:00:00Z' }, now)).toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...look, charge: 'earth' }, now)).toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...look, look: false }, now)).toBeNull()
    expect(ticketFromStep('council', 'steps', 's', { ...look, charge: undefined }, now)).toBeNull()
  })
  it('still sends a card handed to a face as a grow ticket', () => {
    const t = ticketFromStep('council', 'steps', 's', { ...look, grow: { face: 'Shaman', at: 'a' } }, now)!
    expect(t.sourceKey).toBe('council/steps/s@grow:a')
  })
})
