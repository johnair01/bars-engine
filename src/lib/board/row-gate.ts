import { lookStrand } from './look-lineage'

/**
 * The board gate (Wendell, 2026-12-13, board row board-eye-retune-1 answered A: "Run it and adopt the rules"; rules R1,
 * R2, R3, R4, R8, R11, R12, R13). Something he does not answer "probably is not something that should have made it to
 * my eyes", so post_rows refuses, at post time, the rows that would only cost him spoons:
 *
 *  - a new question without `eye`, the reason it needs his eye: taste, voice, outward or goal (R1);
 *  - a new question without `ontology`, the kind of thing the card is, so a decision folds into the ontology and only a
 *    captured BAR extends into the world (R2);
 *  - a new question without a `strand` (a look's strand is its id stem), and one that leaves an open sibling of its
 *    strand out of `supersedes`, so each strand has one live row (R3, R4);
 *  - a new question that repeats an open row's `q` and `pass` (R8);
 *  - a look while an open or held ticket on its strand reports a failing check: the look would show him a known
 *    failure, and a look marks its own failures (R11);
 *  - round 4 or later of a strand without `tasteGap`, the gap only his taste can close (R12);
 *  - a new `causes` row: the list became a landfill for what does not fit the ontology (R13).
 *
 * A row that already exists is an edit and is not gated. Lane receipts and backfills are exempt. The checks are pure;
 * the store reads they need come in through GateStore so tests run without a database.
 */
export const EYE_REASONS = ['taste', 'voice', 'outward', 'goal'] as const
export const ONTOLOGY_KINDS = ['decision', 'look', 'bar', 'quest', 'campaign', 'npc', 'object', 'term'] as const

export interface SiblingRow { id: string; data: Record<string, unknown>; open: boolean }
export interface TicketLite { id: string; title?: string; brief?: string; state: string; result?: string | null; basis?: unknown }

export interface GateStore {
  /** True when a row with this id is already on the board (the post is an edit). */
  exists(id: string): Promise<boolean>
  /** Question rows that might share the words, with their latest data and whether they are still unanswered. */
  candidates(query: string): Promise<SiblingRow[]>
  /** Tickets that are ready, claimed or held. */
  openTickets(): Promise<TicketLite[]>
}

const text = (v: unknown): v is string => typeof v === 'string' && /\S/.test(v)
const norm = (s: unknown) => (typeof s === 'string' ? s.toLowerCase().replace(/\s+/g, ' ').trim() : '')
const ids = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((s): s is string => typeof s === 'string').map(s => s.trim()).filter(Boolean)

/** The strand a question belongs to: its own `strand` field, else the stem of a `-look-N` id. */
export function strandOf(docId: string, data: Record<string, unknown>): string {
  if (text(data.strand)) return data.strand.trim()
  return lookStrand(docId)?.stem ?? ''
}

const isLookRow = (docId: string, data: Record<string, unknown>) => data.look === true || /-look-\d+$/.test(docId)

/** Does an open or held ticket say a check on this strand fails? Reads basis.check(s) and the result line. */
export function ticketReportsFailure(t: TicketLite, stem: string): boolean {
  const b = (t.basis && typeof t.basis === 'object' ? t.basis : {}) as Record<string, unknown>
  const onStrand = b.strand === stem
    || ids(b.rows).some(r => lookStrand(r)?.stem === stem)
    || `${t.title ?? ''} ${t.brief ?? ''}`.toLowerCase().includes(stem.toLowerCase())
  if (!onStrand) return false
  const checks = Array.isArray(b.checks) ? b.checks : []
  const failing = checks.some(c => c && typeof c === 'object' && ((c as Record<string, unknown>).ok === false || /^fail/i.test(String((c as Record<string, unknown>).state ?? ''))))
    || (typeof b.check === 'string' && /^fail/i.test(b.check))
    || /\bfail(ed|ing|s)?\b[^.]{0,40}\bcheck|\bcheck[^.]{0,40}\bfail(ed|ing|s)?\b/i.test(t.result ?? '')
  return failing
}

/** Why a row may not be posted, one sentence each; an empty list means it may. `data` is the row after lineage defaults. */
export async function gateRow(docId: string, data: Record<string, unknown>, store: GateStore): Promise<string[]> {
  if (data.backfill === true || data.receipt === true) return []
  const kind = data.kind
  if (kind === 'causes') {
    if (await store.exists(docId)) return []
    return [`${docId}: new causes rows are closed. A cause that does not fit the ontology becomes a ticket, a question with an eye reason, or a logged position, never a causes row.`]
  }
  if (kind !== 'questions') return []
  if (await store.exists(docId)) return []
  const out: string[] = []
  const why = (s: string) => out.push(`${docId}: ${s}`)
  if (!(EYE_REASONS as readonly string[]).includes(String(data.eye)))
    why(`a question needs \`eye\`, why it needs Wendell's eye: one of ${EYE_REASONS.join(', ')}. If none fits, the record answers it: log a position.`)
  if (!(ONTOLOGY_KINDS as readonly string[]).includes(String(data.ontology)))
    why(`a question needs \`ontology\`, the kind of thing the card is: one of ${ONTOLOGY_KINDS.join(', ')}. Only a captured BAR extends into the world; a decision is a decision.`)
  const strand = strandOf(docId, data)
  const look = isLookRow(docId, data)
  if (!strand) why('a question needs `strand`, the work it belongs to (a look takes its id stem, `<strand>-look-<n>`).')
  const q = norm(data.q)
  const pass = norm(data.pass)
  const sibs = [...(strand ? await store.candidates(strand) : []), ...(q ? await store.candidates(q.split(' ').slice(0, 8).join(' ')) : [])]
  const seen = new Set<string>()
  const open = sibs.filter(s => s.open && s.id !== docId && !seen.has(s.id) && seen.add(s.id))
  if (q) {
    const dup = open.find(s => norm(s.data.q) === q && norm(s.data.pass) === pass)
    if (dup) why(`it repeats the open row ${dup.id} (same q and pass). Update that row, or supersede it with a changed question.`)
  }
  if (strand) {
    const named = new Set(ids(data.supersedes))
    const left = open.filter(s => strandOf(s.id, s.data) === strand && !named.has(s.id) && s.data.kind === 'questions').map(s => s.id)
    if (left.length) why(`strand "${strand}" already has open rows (${left.slice(0, 6).join(', ')}). Name each in \`supersedes\`, so the strand keeps one live row.`)
    if (look) {
      const failing = (await store.openTickets()).filter(t => ticketReportsFailure(t, strand)).map(t => t.id)
      if (failing.length) why(`ticket ${failing.slice(0, 3).join(', ')} on strand "${strand}" reports a failing check. A look marks its own failures: fix it, then post the look.`)
      const round = lookStrand(docId)?.n ?? 0
      if (round >= 4 && !text(data.tasteGap))
        why(`round ${round} of strand "${strand}" needs \`tasteGap\`, the gap only his taste can close. Without one, the rounds should continue before he sees another.`)
    }
  }
  return out
}
