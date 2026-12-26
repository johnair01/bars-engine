/**
 * A simple opponent: it takes stones, saves its own, threatens a capture, and otherwise plays a random point that does not
 * fill its own eye or put itself in atari. The same game and seed always give the same turn.
 */
import type GoBoard from '@sabaki/go-board'
import type { Vertex } from '@sabaki/go-board'
import { rng } from '@/lib/shadow-alchemy/session'
import { SIZE, isOver, play, reading, score, toPlay } from './game'
import type { GoGame, GoTurn } from './game'

/** An empty point walled in by one color, with too few enemy corners to break it. */
function isOwnEye(b: GoBoard, v: Vertex, sign: 1 | -1) {
  if (b.getNeighbors(v).some((n) => b.get(n) !== sign)) return false
  const [x, y] = v
  const corners = ([[x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]] as Vertex[]).filter((c) => b.has(c))
  return corners.filter((c) => b.get(c) === -sign).length < (corners.length < 4 ? 1 : 2)
}

/** The stones in each chain beside `v` that belong to `sign` and have one liberty left. */
function inAtari(b: GoBoard, v: Vertex, sign: 1 | -1) {
  const stones = new Set<string>()
  for (const n of b.getNeighbors(v)) {
    if (b.get(n) === sign && b.getLiberties(n).length === 1) b.getChain(n).forEach((c) => stones.add(c.join()))
  }
  return stones.size
}

export function chooseTurn(game: GoGame, seed: number): GoTurn {
  if (isOver(game)) throw new Error('The game is over.')
  const color = toPlay(game), sign = color === 'black' ? 1 : -1, turn = game.turns.length + 1
  const pass: GoTurn = { move: 'pass', color, turn }
  // A pass is answered with a pass when this side is ahead, or when nothing is left to fight over.
  if (game.turns.at(-1)?.move === 'pass') {
    const s = score(game)
    if ((s.black - s.white) * sign > 0 || reading(game).settled) return pass
  }

  const roll = rng(seed * 1009 + turn)
  let best: GoTurn = pass, bestWorth = -Infinity
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const v: Vertex = [x, y], { board } = game
    if (board.get(v) !== 0 || isOwnEye(board, v, sign)) continue
    const at = board.stringifyVertex(v), mine: GoTurn = { move: 'place', color, turn, at }
    const played = play(game, mine)
    if (!played.ok) continue
    const after = played.game.board
    const took = after.getCaptures(sign)! - board.getCaptures(sign)!
    const liberties = after.getLiberties(v).length
    if (liberties === 1 && took === 0) continue
    const saved = liberties > 1 ? inAtari(board, v, sign) : 0
    // Early on, a point away from the edge is worth more than one on it.
    const edge = turn < 20 && Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y) < 2 ? -2 : 0
    const worth = took * 10 + saved * 8 + inAtari(after, v, -sign as 1 | -1) * 2 + edge + roll() * 3
    if (worth > bestWorth) { best = mine; bestWorth = worth }
  }
  return best
}
