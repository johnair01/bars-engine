import { describe, expect, it } from 'vitest'
import { applicableMoves, moveById } from '../../contract'
import { digestOf, newPlay, say, screenOf, view, type PlayState } from '../play'

const run = (replies: string[], from: PlayState = newPlay()) => {
  let s = from
  const views = replies.map((r) => { const out = say(s, r); s = out.state; return view('t', s, out.error) })
  return { state: s, views, last: views[views.length - 1] }
}

/** Plant, answer q1 to q6, skip q5: lands on the move list. */
const TO_MOVES = ['1', 'A garden party where my friends feel at home', 'peaceful and bliss', 'I keep putting it off', '1 5', 'not good enough, not ready', 'skip']

describe('the core loop in chat', () => {
  it('starts at seed and offers only planting', () => {
    const v = view('t', newPlay())
    expect(v.screen).toBe('seed')
    expect(v.choices).toEqual([{ n: 1, label: 'Plant a new BAR' }])
    expect(v.text).toContain('1. Plant a new BAR')
  })

  it('asking what is next, in any of its words, changes nothing', () => {
    const s = run(['1', 'A garden party']).state
    for (const q of ["what's next", 'What now?', 'help', 'show me the moves', 'where am I?']) {
      const out = say(s, q)
      expect(out.state).toBe(s)
      expect(out.error).toBeUndefined()
    }
  })

  it('walks the six questions to the moves the contract applies, in its order', () => {
    const { state, last } = run(TO_MOVES)
    expect(last.screen).toBe('moves')
    const expected = applicableMoves({ current: ['wood', 'water'], desired: ['earth', 'wood'] })
    expect(state.rounds[0].events.find((e) => e.type === 'tend' && e.key === 'q2')).toMatchObject({ elements: ['earth', 'wood'] })
    expect(last.choices.slice(0, expected.length).map((c) => c.label.split(':')[0])).toEqual(expected.map((m) => m.name))
    expect(last.choices.slice(expected.length).map((c) => c.label)).toEqual(['Change how you want to feel', 'Change how it feels now'])
  })

  it('refuses a reply that names no offered move, with the same choices again, and keeps the state', () => {
    const { state, last } = run(TO_MOVES)
    const out = say(state, 'Do the thing where I scream into a pillow')
    expect(out.state).toBe(state)
    const v = view('t', state, out.error)
    expect(v.error).toMatch(/none of the moves/)
    expect(v.choices).toEqual(last.choices)
    expect(v.text.endsWith(last.text)).toBe(true)
    expect(say(state, '99').error).toMatch(/no choice 99/)
  })

  it('picks a move by number or by name, practices it, and refines', () => {
    const { state, last } = run(TO_MOVES)
    const first = last.choices[0].label.split(':')[0]
    const byName = run([`let's do ${first}`], state).last
    const byNumber = run(['1'], state).last
    expect(byName.digest).toBe(byNumber.digest)
    expect(byNumber.screen).toBe('practice')
    expect(byNumber.text).toContain(`You chose ${first}.`)
    const done = run(['1', 'I noticed the room I already have', '1'], state).last
    expect(done.screen).toBe('refined')
    const chosen = run(['1'], state).state.rounds[0].events.find((e) => e.type === 'choose_move') as { moveId: string }
    const move = moveById(chosen.moveId)!
    expect(done.text).toContain(`Energy applied: ${move.energyDelta}.`)
    expect(run(['1'], run(['1', 'noticed', '1'], state).state).last).toMatchObject({ screen: 'q1', round: 2 })
  })

  it('lets him choose another move while practicing, or change a feeling from the move list', () => {
    const { state } = run(TO_MOVES)
    expect(run(['1', '1'], state).last.screen).toBe('moves')
    const changed = run(['Change how you want to feel'], state)
    expect(changed.last.screen).toBe('q2')
    expect(run(['3'], changed.state).last.screen).toBe('moves')
  })

  it('takes "none of these" alone at the reservations', () => {
    const s = run(TO_MOVES.slice(0, 5)).state
    expect(screenOf(s)).toBe('q6')
    expect(say(s, '1 7').error).toMatch(/goes alone/)
    expect(screenOf(say(s, 'none').state)).toBe('q5')
  })

  it('the same replies give the same text and digest, and start over clears the game', () => {
    const a = run([...TO_MOVES, '2'])
    const b = run([...TO_MOVES, '2'])
    expect(a.views.map((v) => v.text)).toEqual(b.views.map((v) => v.text))
    expect(digestOf(a.state)).toBe(digestOf(b.state))
    expect(say(a.state, 'start over').state).toEqual(newPlay())
  })
})
