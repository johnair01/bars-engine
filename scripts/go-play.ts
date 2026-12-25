/**
 * Play 9x9 Go with no screen.
 *
 *   npx tsx scripts/go-play.ts --seed 7                       the simple opponent plays both sides to a score
 *   npx tsx scripts/go-play.ts --game g.json --turn '{"move":"place","color":"black","turn":1,"at":"E5"}'
 *                                                             you play black; the opponent answers; g.json keeps the game
 *   --out <dir>      where a finished game's record is written (default .local-dev/go)
 *   --as <name>      black's name in the record, --ticket <id> the ticket the record cites
 *
 * The record is a board document for post_board_docs. This script posts nothing. A refused turn exits 1.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { isOver, newGame, play, replay } from '@/lib/go/game'
import type { GoGame } from '@/lib/go/game'
import { chooseTurn } from '@/lib/go/opponent'
import { recordOf, resultOf } from '@/lib/go/result'

const { values: a } = parseArgs({ options: {
  seed: { type: 'string', default: '1' }, game: { type: 'string' }, turn: { type: 'string' },
  out: { type: 'string', default: '.local-dev/go' }, as: { type: 'string' }, ticket: { type: 'string' },
} })

function take(game: GoGame, turn: unknown): GoGame {
  const r = play(game, turn)
  if (r.ok) return r.game
  console.error(`Refused (${r.reason}): ${r.why}`)
  process.exit(1)
}

const draw = (g: GoGame) => g.board.signMap.map((row, y) => `${9 - y} ${row.map((s) => '○·●'[s + 1]).join(' ')}`).join('\n') + '\n  A B C D E F G H J'

function finish(game: GoGame, black: string) {
  const result = resultOf(game, { black, white: 'simple-opponent' })
  const file = path.join(a.out, `${game.id}.json`)
  mkdirSync(a.out, { recursive: true })
  writeFileSync(file, JSON.stringify(recordOf(result, a.ticket), null, 2) + '\n')
  const { winner, score, margin, moves } = result
  console.log(JSON.stringify({ winner, score, margin, moves, record: file }))
}

if (a.game) {
  if (!a.turn) { console.error('--game needs --turn, one turn as JSON'); process.exit(1) }
  const saved = existsSync(a.game) ? JSON.parse(readFileSync(a.game, 'utf8')) : { id: `go-${Date.now()}`, seed: Number(a.seed), turns: [] }
  let turn: unknown
  try { turn = JSON.parse(a.turn) } catch { turn = a.turn }
  let game = take(replay(saved.id, saved.turns), turn)
  if (!isOver(game)) {
    const reply = chooseTurn(game, saved.seed)
    game = take(game, reply)
    console.log(JSON.stringify(reply))
  }
  writeFileSync(a.game, JSON.stringify({ ...saved, turns: game.turns }) + '\n')
  console.log(draw(game))
  if (isOver(game)) finish(game, a.as ?? 'player')
} else {
  const seed = Number(a.seed)
  let game = newGame(`go-seed-${seed}`)
  while (!isOver(game)) game = take(game, chooseTurn(game, seed))
  console.log(draw(game))
  finish(game, a.as ?? 'simple-opponent')
}
