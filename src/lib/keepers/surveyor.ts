/** Read-only landscape of the same ticket farm; not a second plot ledger. */
import { ledgerEntry } from '../board/move-log'
import { nextMove, frameOf, framesOf, LEGACY_FRAME } from '../board/move-rules'
import { movesFrom, replayTicket } from './replay'

export type SurveyTicket = { id: string; title: string; state: string; doneAt: string | null }
export type SurveyRecords = { records: Record<string, unknown>; incomplete: string[] }

export function surveyPlot(ticket: SurveyTicket, input: SurveyRecords, asOf: string) {
  // No false "never planted" or next move when any part of the ledger is not readable.
  if (input.incomplete.length) return { replay: null, frames: [], lastMove: null, incomplete: input.incomplete }
  try {
    const ledger = Object.values(input.records).map(ledgerEntry)
    if (ledger.some(r => !r)) throw new Error('unreadable move record')
    const moves = movesFrom(ticket.id, input.records)
    if (moves.length !== ledger.length) throw new Error('move provenance mismatch')
    const records = ledger.filter((r): r is NonNullable<typeof r> => r !== null)
    const names = new Set(['root', ...framesOf(records).map(f => f.frame), ...records.map(frameOf)])
    const frames = [...names].filter(f => f !== LEGACY_FRAME).map(f => nextMove(records, f))
    return { replay: replayTicket({ ...ticket, moves }, asOf), frames, lastMove: moves.at(-1)?.move ?? null, incomplete: [] }
  } catch {
    return { replay: null, frames: [], lastMove: null, incomplete: ['Move ledger cannot be replayed; inspect its receipts.'] }
  }
}
