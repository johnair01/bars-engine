import { describe, expect, it } from 'vitest'
import { applicableMoves } from '../../contract'
import { offersFor } from '../offers'
import { ASKS_NEXT, digestOf, feelingsIn, gateRefusal, heardLine, newPlay, parsePick, playRead, playSay, reservationsIn, sessionOf, type PlayRecord } from '../play'
import { UNPACKING_QUESTIONS } from '@/lib/quest-grammar/unpacking-constants'

/** Pick through the loop the way a chat client does: each pick carries the digest it saw. */
function pick(r: PlayRecord, say: string) {
  const out = playSay(r, say, digestOf(r), 'test')
  if (!out.next) throw new Error(out.answer.text)
  return out
}

describe('the chat-played core loop', () => {
  it('offers plant first, then the six canonical questions verbatim', () => {
    const r0 = newPlay('dinner')
    expect(playRead(r0).moves).toEqual([{ n: 1, id: 'plant', line: 'Plant this BAR', needs: 'none' }])
    const r1 = pick(r0, '1').next!
    const lines = playRead(r1).moves.map((m) => m.line)
    for (const q of UNPACKING_QUESTIONS.filter((x) => x.key !== 'q5')) expect(lines).toContain(`Answer: ${q.label}`)
  })

  it('offers exactly the moves list_applicable_bar_moves answers, in its order', () => {
    let r = pick(newPlay('g'), 'plant').next!
    r = pick(r, 'q2: peace and excitement').next!
    r = pick(r, 'q4: frustrated, anxious').next!
    const s = sessionOf(r)
    const want = applicableMoves({ current: ['fire', 'metal'], desired: ['earth', 'metal'] }).map((m) => m.id)
    expect(offersFor(s).filter((o) => o.kind === 'choose_move').map((o) => o.id)).toEqual(want)
    expect(want.length).toBeGreaterThan(0)
  })

  it('plays through to an outcome and applies the move energy once', () => {
    let r = pick(newPlay('dinner'), '1').next!
    r = pick(r, '1: a dinner where my neighbours meet').next!
    r = pick(r, '1: peace').next!
    r = pick(r, '2: frustrated').next!
    const choose = playRead(r).moves.find((m) => m.id === 'fire_earth')!
    const chose = pick(r, String(choose.n))
    expect(chose.answer.text).toContain('You chose Integrate Gains.')
    r = pick(chose.next!, '1: my shoulders dropped').next!
    const done = pick(r, '1')
    expect(done.answer.phase).toBe('refined')
    expect(done.answer.moves.map((m) => m.id)).toEqual(['new_bar'])
    expect(done.answer.text).toContain('This BAR is finished. You said: Yes, something moved toward it.')
    expect(done.answer.text).not.toMatch(/energy|[+-]\d/i)
  })

  it('refuses a reply that names no offered move, with the list again, and changes nothing', () => {
    const r = newPlay('dinner')
    const out = playSay(r, 'sure, let us begin', digestOf(r))
    expect(out.next).toBeUndefined()
    expect(out.answer.refused).toBe('"sure, let us begin" names no move on the list. Pick one of the numbers below.')
    expect(out.answer.text).toContain("What's next:\n1. Plant this BAR")
    expect(out.answer.digest).toBe(digestOf(r))
    expect(playSay(r, '7', digestOf(r)).answer.refused).toContain('names no move')
  })

  it('refuses a stale digest so a second agent cannot reorder the game', () => {
    const r0 = newPlay('dinner')
    const r1 = pick(r0, '1').next!
    const stale = playSay(r1, '1: a dinner', digestOf(r0))
    expect(stale.next).toBeUndefined()
    expect(stale.answer.refused).toContain('This BAR changed since you last saw it')
    expect(stale.answer.digest).toBe(digestOf(r1))
  })

  it('refuses a question move with no words, and feelings it cannot find', () => {
    const r = pick(newPlay('g'), '1').next!
    expect(playSay(r, '1', digestOf(r)).answer.refused).toBe('Move 1 needs your words after the number, like "1: my answer".')
    expect(playSay(r, 'q2: a sandwich', digestOf(r)).answer.refused).toContain('I found no feeling in those words.')
  })

  it('reads natural language with no model', () => {
    expect(feelingsIn('I feel frustrated and anxious', 'dissatisfied')).toEqual(['fire', 'metal'])
    expect(feelingsIn('I want peace, then bliss', 'satisfied')).toEqual(['earth', 'wood'])
    expect(reservationsIn('none')).toBe('none')
    expect(reservationsIn("honestly I'm not ready")).toEqual(['not_ready'])
    expect(heardLine("what's next? I'm frustrated and want peace")).toBe('I heard: you feel Frustration (fire); you want Peace (earth).')
    expect(heardLine(undefined)).toBeNull()
  })

  it('gives the same bytes for the same picks', () => {
    const run = () => {
      let r = newPlay('same')
      const seen: string[] = [JSON.stringify(playRead(r, "what's next"))]
      for (const say of ['1', '1: a walk', '1: bliss', '2: despair']) {
        const o = pick(r, say); r = o.next!; seen.push(JSON.stringify(o.answer))
      }
      return seen
    }
    expect(run()).toEqual(run())
  })

  it('sends a governed manufacture through the inheritance gate', () => {
    expect(gateRefusal({ manufactures: null })).toBeNull()
    expect(gateRefusal({ manufactures: 'player-encounter' })).toContain('inheritance gate')
    expect(offersFor(sessionOf(newPlay('g'))).every((o) => o.manufactures === null)).toBe(true)
  })

  it('hashes the same game the same whatever its key order (Postgres jsonb reorders keys)', () => {
    let r = pick(newPlay('g'), '1').next!
    r = pick(r, '1: a walk').next!
    const reordered = JSON.parse(JSON.stringify(r), (_k, v) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v) as PlayRecord
    expect(JSON.stringify(reordered.events)).not.toBe(JSON.stringify(r.events))
    expect(digestOf(reordered)).toBe(digestOf(r))
  })

  it('names a move by number or id only', () => {
    const offers = offersFor(sessionOf(newPlay('g')))
    expect(parsePick('plant', offers)?.n).toBe(1)
    expect(parsePick('1) ', offers)?.n).toBe(1)
    expect(parsePick('plants', offers)).toBeNull()
  })

  it('answers a plain "what\'s next" sent as a pick with the list again, refusing and saving nothing', () => {
    const r = pick(newPlay('dinner'), '1').next!
    for (const say of ["what's next?", 'ok what can I do now?', 'Now what', 'show me the options', '?']) {
      expect(ASKS_NEXT.test(say)).toBe(true)
      const out = playSay(r, say, 'stale-digest', 'test')
      expect(out.next).toBeUndefined()
      expect(out.answer.refused).toBeUndefined()
      expect(out.answer).toEqual(playRead(r))
    }
    for (const say of ['1', '2: frustrated', 'next steps for my dinner']) expect(ASKS_NEXT.test(say)).toBe(false)
  })
})
