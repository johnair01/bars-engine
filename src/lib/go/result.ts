/**
 * What a finished game leaves: a result in the shape of backend/app/contracts/go_turns.py `GoResult`, and the same result
 * as a board record (kind `bar`), so an award can name `record:<game id>` as the work a charge is about.
 */
import { z } from 'zod'
import resultSchema from '../../../schemas/moves/go-result.schema.json'
import { SIZE, isOver, replay, score } from './game'
import type { Color, GoGame, GoTurn } from './game'

export interface GoResult {
  game: string; size: 9; komi: number; black: string; white: string
  winner: Color; score: Record<Color, number>; margin: number
  /** Turns taken by both sides, passes included. */
  moves: number
  turns: GoTurn[]
}

const ResultShape = z.fromJSONSchema(resultSchema as never)

export function resultOf(game: GoGame, players: Record<Color, string>): GoResult {
  if (!isOver(game)) throw new Error('The game is not over: it ends when both sides pass in a row.')
  const s = score(game), lead = s.black - s.white
  const result = {
    game: game.id, size: SIZE, komi: game.komi, ...players, winner: lead > 0 ? 'black' : 'white', score: s,
    margin: Math.abs(lead), moves: game.turns.length, turns: game.turns,
  }
  return ResultShape.parse(result) as GoResult
}

/** Play the recorded turns again. True when they give the result the record claims. */
export function holds(r: GoResult): boolean {
  try {
    return JSON.stringify(resultOf(replay(r.game, r.turns, r.komi), { black: r.black, white: r.white })) === JSON.stringify(ResultShape.parse(r))
  } catch { return false }
}

export function recordOf(r: GoResult, ticket?: string) {
  const line = `${r[r.winner]} (${r.winner}) won by ${r.margin} in ${r.moves} moves: black ${r.score.black}, white ${r.score.white}.`
  return {
    collection: 'records' as const, docId: r.game,
    data: {
      kind: 'bar', path: `board/go/${r.game}.md`, title: `9x9 Go: ${line}`,
      body: `# 9x9 Go, ${r.black} against ${r.white}\n\n${line}\n\n\`\`\`json\n${JSON.stringify(r)}\n\`\`\`\n`,
      ...(ticket ? { links: [{ to: `ticket:${ticket}`, kind: 'cites' }] } : {}),
      provenance: { source: 'src/lib/go', game: r.game, winner: r.winner, score: r.score, moves: r.moves },
    },
  }
}
