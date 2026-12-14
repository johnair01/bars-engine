/**
 * The player's self-report of change (council ticket cmxksnnxn; spec records/scf002-self-report-spec-2026-12-12). Pure checks, so
 * vitest runs them. The server dates the report; the player gives one sentence, the move it came from and what came before.
 */
import { nodeId } from '@/lib/board/edges'

export const MOVES = ['Wake Up', 'Open Up', 'Clean Up', 'Grow Up', 'Show Up'] as const
export type Move = (typeof MOVES)[number]
export const MAX_SENTENCE = 280
export const SIGNAL_KINDS = ['answer', 'facilitator', 'viewers'] as const

export type CleanReport = { sentence: string; move: Move; parent: string }

/** The parent as a typed graph node: `bar:<id>`, `quest:<id>`, or a look, which is a board row (`look:<id>` becomes `row:<id>`). Null when it is none of these. */
export function parentNode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(/^(bar|quest|look):([A-Za-z0-9._-]{1,120})$/)
  if (!m) return null
  return m[1] === 'look' ? nodeId(m[2]) : `${m[1]}:${m[2]}`
}

/** Reads what the form sent into the one shape kept, or null: a sentence, one of the five moves, and a parent are all required. The date is never read from the player. */
export function cleanReport(raw: unknown): CleanReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const sentence = typeof r.sentence === 'string' ? r.sentence.replace(/\s+/g, ' ').trim().slice(0, MAX_SENTENCE) : ''
  const move = MOVES.find(m => m === r.move)
  const parent = parentNode(r.parent)
  if (!sentence || !move || !parent) return null
  return { sentence, move, parent }
}

/** A report becomes an outcome only when a second signal names the same change. Alone it mints nothing. */
export function mintable(r: { signalKind: string | null; signalRef: string | null }): boolean {
  return !!r.signalKind && (SIGNAL_KINDS as readonly string[]).includes(r.signalKind) && !!r.signalRef?.trim()
}

/** What a player sees of their own reports: all of it. What the shadow reads of an unshared report: its date, move and parent, never the sentence. */
export function shadowView(r: { id: string; createdAt: Date; move: string; parent: string; sentence: string; shared: boolean }) {
  return { id: r.id, at: r.createdAt.toISOString(), move: r.move, parent: r.parent, ...(r.shared ? { sentence: r.sentence } : {}) }
}
