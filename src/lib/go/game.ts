/**
 * 9x9 Go with no screen. `play` takes one turn, the same object from a phone or an agent, and answers the next game or why
 * the turn was refused. A game is a plain value and is never changed in place.
 *
 * Captures and simple ko come from @sabaki/go-board (MIT). It keeps no history and does not score, so positional superko
 * (no turn may bring back an earlier board) and area scoring are here. The turn's shape is backend/app/contracts/go_turns.py.
 */
import GoBoard from '@sabaki/go-board'
import { z } from 'zod'
import { read } from './alive'
import type { Reading } from './alive'
import turnSchema from '../../../schemas/moves/go-turn.schema.json'

export const SIZE = 9
/** White's head start for moving second. It ends in a half, so no game is a draw. */
export const KOMI = 6.5

export type Color = 'black' | 'white'
export type GoTurn = { move: 'place'; color: Color; turn: number; at: string } | { move: 'pass'; color: Color; turn: number }
export type Refusal = 'malformed' | 'game-over' | 'wrong-turn' | 'wrong-color' | 'occupied' | 'suicide' | 'ko' | 'superko'
export interface GoGame {
  id: string
  komi: number
  board: GoBoard
  turns: GoTurn[]
  /** Every board this game has shown, for superko. */
  seen: ReadonlySet<string>
}
export type Played = { ok: true; game: GoGame } | { ok: false; reason: Refusal; why: string }

const TurnShape = z.fromJSONSchema(turnSchema as never)
const signOf = (c: Color): 1 | -1 => (c === 'black' ? 1 : -1)
const keyOf = (b: GoBoard) => b.signMap.map((row) => row.join()).join(';')

export function newGame(id: string, komi = KOMI): GoGame {
  const board = GoBoard.fromDimensions(SIZE)
  return { id, komi, board, turns: [], seen: new Set([keyOf(board)]) }
}

export const toPlay = (g: GoGame): Color => (g.turns.length % 2 ? 'white' : 'black')
/** Two passes in a row end the game. */
export const isOver = (g: GoGame) => g.turns.length > 1 && g.turns.slice(-2).every((t) => t.move === 'pass')

const no = (reason: Refusal, why: string): Played => ({ ok: false, reason, why })

export function play(game: GoGame, input: unknown): Played {
  const read = TurnShape.safeParse(input)
  if (!read.success) return no('malformed', `That is not a turn: ${read.error.issues.map((i) => `${i.path.join('.') || 'turn'}: ${i.message}`).join('; ')}`)
  const turn = read.data as GoTurn
  if (isOver(game)) return no('game-over', 'The game is over.')
  const next = game.turns.length + 1
  if (turn.turn !== next) return no('wrong-turn', `This is turn ${next}, and that was sent for turn ${turn.turn}.`)
  if (turn.color !== toPlay(game)) return no('wrong-color', `It is ${toPlay(game)}'s turn.`)
  const turns = [...game.turns, turn]
  if (turn.move === 'pass') return { ok: true, game: { ...game, turns } }

  const sign = signOf(turn.color), vertex = game.board.parseVertex(turn.at)
  const looks = game.board.analyzeMove(sign, vertex)
  if (looks.overwrite) return no('occupied', `${turn.at} already holds a stone.`)
  if (looks.suicide) return no('suicide', `A stone at ${turn.at} would have no liberties.`)
  const board = game.board.makeMove(sign, vertex), key = keyOf(board)
  if (game.seen.has(key)) {
    return looks.ko ? no('ko', `${turn.at} takes back the ko. Play elsewhere first.`)
      : no('superko', `${turn.at} brings back a board this game has already shown.`)
  }
  return { ok: true, game: { ...game, board, turns, seen: new Set([...game.seen, key]) } }
}

/** Rebuild a game from its turns. Throws on the first turn that is refused. */
export function replay(id: string, turns: readonly unknown[], komi = KOMI): GoGame {
  return turns.reduce<GoGame>((g, t, i) => {
    const r = play(g, t)
    if (!r.ok) throw new Error(`turn ${i + 1}: ${r.why}`)
    return r.game
  }, newGame(id, komi))
}

const readings = new WeakMap<GoBoard, Reading>()
/** What `alive.ts` makes of this board, worked out once. */
export function reading(game: GoGame): Reading {
  const known = readings.get(game.board)
  if (known) return known
  const r = read(game.board.signMap)
  readings.set(game.board, r)
  return r
}
/** The dead stones, by name (`E5`). They come off before the count. */
export const deadStones = (game: GoGame): string[] => reading(game).dead.map((v) => game.board.stringifyVertex(v))

/**
 * Area scoring: the dead stones come off, then each side has its stones plus the empty points only it reaches. Nobody has to
 * capture a dead stone before passing.
 */
export function score(game: GoGame): Record<Color, number> {
  const board = game.board.clone()
  for (const v of reading(game).dead) board.set(v, 0)
  const points = { 1: 0, [-1]: 0 } as Record<1 | -1, number>
  const counted = new Set<string>()
  board.signMap.forEach((row, y) => row.forEach((sign, x) => {
    if (sign !== 0) { points[sign as 1 | -1]++; return }
    if (counted.has(`${x},${y}`)) return
    const area = board.getChain([x, y])
    area.forEach((v) => counted.add(v.join()))
    const touches = new Set(area.flatMap((v) => board.getNeighbors(v)).map((v) => board.get(v)).filter((s) => s !== 0))
    if (touches.size === 1) points[[...touches][0] as 1 | -1] += area.length
  }))
  return { black: points[1], white: points[-1] + game.komi }
}
