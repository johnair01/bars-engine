import { describe, expect, it } from 'vitest'
import GoBoard from '@sabaki/go-board'
import { read } from '../alive'
import { KOMI, newGame, score } from '../game'
import type { GoGame } from '../game'
import { chooseTurn } from '../opponent'

const signs = (rows: string) => rows.trim().split('\n').map((r) => [...r.replace(/\s/g, '')].map((c) => (c === 'B' ? 1 : c === 'W' ? -1 : 0)))
const on = (rows: string, passes = 2): GoGame => ({
  ...newGame('t'), board: new GoBoard(signs(rows) as never),
  turns: Array.from({ length: passes }, (_, i) => ({ move: 'pass' as const, color: i % 2 ? 'white' as const : 'black' as const, turn: i + 1 })),
})
// The end of the game Wendell sent, 2026-12-26: White was given 39.5 to Black's 38 with no stone that could live.
const HIS = `
  . . W W W B W . W
  W B W B B B B B B
  B B B B . W B . W
  W W B W W W B B B
  . B W W W B B . W
  W B W . W W W B B
  B . B W W W B B W
  . B . B B B B B W
  W . B B W . B W .`
// Two live colors, and one white stone caught inside Black's ground.
const SPLIT = `
  . . . B W . . . .
  . . . B W . . . .
  . W . B W . . . .
  . . . B W . . . .
  . . . B W . . . .
  . . . B W . . . .
  . . . B W . . . .
  . . . B W . . . .
  . . . B W . . . .`
// White lives in the corner with two eyes at A9 and C9, wrapped by Black.
const EYES = `
  . W . W B . . . .
  W W W W B . . . .
  B B B B B . . . .
  . . . . . . . . .
  . . . . . . . . .
  . . . . . . . . .
  . . . . . . . . .
  . . . . . . . . .
  . . . . . . . . .`

describe('the dead stones come off before the count', () => {
  it('gives Wendell his game: every white stone is dead', () => {
    expect(read(signs(HIS)).dead).toHaveLength(signs(HIS).flat().filter((s) => s < 0).length)
    expect(score(on(HIS))).toEqual({ black: 81, white: KOMI })
  })
  it('takes off a caught stone and leaves both living sides', () => {
    expect(read(signs(SPLIT)).dead).toEqual([[1, 2]])
    expect(score(on(SPLIT))).toEqual({ black: 36, white: 45 + KOMI })
  })
  it('leaves a group with two eyes alive', () => {
    expect(read(signs(EYES)).dead).toEqual([])
    expect(score(on(EYES))).toEqual({ black: 73, white: 8 + KOMI })
  })
  it('answers the same every time', () => expect(read(signs(HIS))).toEqual(read(signs(HIS))))
  it('lets a beaten opponent answer a pass with a pass', () => {
    expect(chooseTurn(on(HIS, 1), 1).move).toBe('pass')
  })
  it('keeps playing after a pass when ground is still open', () => {
    expect(chooseTurn({ ...newGame('t'), board: GoBoard.fromDimensions(9).makeMove(1, [4, 4]), turns: [{ move: 'pass', color: 'black', turn: 1 }] }, 1).move).toBe('place')
  })
})
