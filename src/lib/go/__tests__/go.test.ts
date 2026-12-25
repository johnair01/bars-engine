import { describe, expect, it } from 'vitest'
import { recordErrors } from '@/lib/board/records'
import { buildAward } from '@/lib/board/award'
import { isOver, newGame, play, replay, score, toPlay } from '../game'
import type { GoGame } from '../game'
import { chooseTurn } from '../opponent'
import { holds, recordOf, resultOf } from '../result'

/** Play points in order from black; '-' is a pass. */
const line = (points: string) => replay('go-test', points.split(' ').map((at, i) => {
  const base = { color: i % 2 ? 'white' : 'black', turn: i + 1 }
  return at === '-' ? { ...base, move: 'pass' } : { ...base, move: 'place', at }
}))
const at = (g: GoGame, p: string) => play(g, { move: 'place', color: toPlay(g), turn: g.turns.length + 1, at: p })
const why = (r: ReturnType<typeof play>) => (r.ok ? 'played' : r.reason)
const stone = (g: GoGame, p: string) => g.board.get(g.board.parseVertex(p))

function whole(seed: number) {
  let g = newGame(`go-seed-${seed}`)
  while (!isOver(g)) {
    const r = play(g, chooseTurn(g, seed))
    if (!r.ok) throw new Error(r.why)
    g = r.game
    if (g.turns.length > 600) throw new Error('the game does not end')
  }
  return g
}

describe('a turn', () => {
  const good = { move: 'place', color: 'black', turn: 1, at: 'E5' }
  it.each([
    ['an unknown field', { ...good, note: 'hi' }], ['column I', { ...good, at: 'I5' }], ['row 10', { ...good, at: 'E10' }],
    ['no point', { move: 'place', color: 'black', turn: 1 }], ['a point on a pass', { ...good, move: 'pass' }],
    ['a word for a number', { ...good, turn: '1' }], ['plain text', 'E5'], ['nothing', null],
  ])('is refused as malformed: %s', (_, t) => expect(why(play(newGame('go-test'), t))).toBe('malformed'))

  it('is refused out of order, and a second press of the same turn is refused', () => {
    const g = newGame('go-test'), first = play(g, good)
    expect(first.ok).toBe(true)
    if (first.ok) expect(why(play(first.game, good))).toBe('wrong-turn')
    expect(why(play(g, { ...good, color: 'white' }))).toBe('wrong-color')
    expect(g.turns).toHaveLength(0)
  })
})

describe('the rules', () => {
  it('takes a stone with no liberties', () => {
    const g = line('E6 E5 D5 A1 F5 A2 E4')
    expect(stone(g, 'E5')).toBe(0)
    expect(g.board.getCaptures(1)).toBe(1)
  })
  it('refuses a taken point and a suicide', () => {
    expect(why(at(line('E5'), 'E5'))).toBe('occupied')
    expect(why(at(line('A2 E5 B1'), 'A1'))).toBe('suicide')
  })
  it('refuses to take a ko back at once, and allows it after a move elsewhere', () => {
    // Black D5 E6 E4 and white F6 F4 G5 around E5/F5: white sits at E5, black takes it from F5.
    const g = line('D5 F6 E6 F4 E4 G5 - E5 F5')
    expect(stone(g, 'E5')).toBe(0)
    expect(why(at(g, 'E5'))).toBe('ko')
    const later = [...g.turns, { move: 'place', color: 'white', turn: 10, at: 'A1' }, { move: 'place', color: 'black', turn: 11, at: 'J9' }]
    expect(why(at(replay('go-test', later), 'E5'))).toBe('played')
  })
  it('refuses to bring back an earlier board where simple ko sees nothing', () => {
    // Black sends two stones at A1 and B1, white takes both from C1, and black at B1 would restore the board after J9.
    const g = line('C2 A2 D1 B2 B1 J9 A1 C1')
    expect([stone(g, 'A1'), stone(g, 'B1'), stone(g, 'C1')]).toEqual([0, 0, -1])
    expect(g.board.analyzeMove(1, g.board.parseVertex('B1')).ko).toBe(false)
    expect(why(at(g, 'B1'))).toBe('superko')
  })
  it('ends on two passes and takes no turn after', () => {
    const g = line('E5 - -')
    expect(isOver(g)).toBe(true)
    expect(why(at(g, 'A1'))).toBe('game-over')
  })
  it('scores area: stones, the empty points one color reaches, and komi for white', () => {
    const wall = (c: string) => '123456789'.split('').map((r) => c + r)
    const b = wall('D'), w = wall('F')
    expect(score(line(b.flatMap((p, i) => [p, w[i]]).join(' ') + ' - -'))).toEqual({ black: 36, white: 36 + 6.5 })
    expect(score(line('E5 - -'))).toEqual({ black: 81, white: 6.5 })
    expect(score(line('- -'))).toEqual({ black: 0, white: 6.5 })
  })
})

describe('a whole game with no screen', () => {
  const g = whole(7), r = resultOf(g, { black: 'agent', white: 'simple-opponent' })
  it('reaches a result that names the winner, the score and the number of moves', () => {
    expect(r.moves).toBe(g.turns.length)
    expect(r.moves).toBeGreaterThan(20)
    expect(r.score[r.winner]).toBeGreaterThan(r.score[r.winner === 'black' ? 'white' : 'black'])
    expect(() => resultOf(line('E5 -'), { black: 'a', white: 'b' })).toThrow('not over')
  })
  it('replays to the same result, and a changed result does not hold', () => {
    expect(holds(r)).toBe(true)
    expect(whole(7).turns).toEqual(g.turns)
    expect(holds({ ...r, winner: r.winner === 'black' ? 'white' : 'black' })).toBe(false)
    expect(holds({ ...r, moves: r.moves + 1 })).toBe(false)
  })
  it('ends for other seeds too', () => { for (const s of [1, 2, 3]) expect(isOver(whole(s))).toBe(true) })
  it('is a record the board takes and an award can cite', () => {
    const rec = recordOf(r)
    expect(recordErrors(rec.data)).toEqual([])
    const award = buildAward({ target: `record:${rec.docId}`, satisfaction: [1, 2], channel: 'joy', at: '2026-12-25T00:00:00.000Z', reporter: { kind: 'player', id: 'p1' } } as never)
    expect(award.ok && award.award.target).toBe(`record:${rec.docId}`)
  })
})
