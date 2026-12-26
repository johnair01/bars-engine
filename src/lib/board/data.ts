import 'server-only'
import { db } from '@/lib/db'
import { latestDocs, type Docs } from './store'
import { leanDocs } from './pictures'
import { SINGULAR, listOf } from './settled'
import { listsForPage } from './blank/lists'
import { drawnFrom } from './blank/holds'

/**
 * The board's cards and the answers on them, all from bars-engine's own store. `rows` holds one document per card, its
 * `kind` naming the list the page draws and `order` keeping its place (six-faces-council board/post_rows.py posts them,
 * and board/backfill_store.py put the record there). `positions`, `questions`, `terms`, `causes` and `picks` hold what
 * he saved, one document per answer, laid over the card of the same id. `resolved`, `draws`, `morning`, `intake` and
 * `battles` fold back into the shapes the page reads. Nothing is read from a pushed copy (Wendell, 2026-11-09: "the
 * copy needs to stop being written. If the store is down the store is down. I don't want a fallback").
 */
export const FROM_STORE = ['rows', 'positions', 'questions', 'terms', 'causes', 'picks', 'resolved', 'draws', 'battles',
  'morning', 'intake', 'proofs'] as const

/** The lists the page draws out of cards, in the order their rows fold. */
export const LISTS = ['positions', 'questions', 'terms', 'causes', 'battles'] as const

/** Settled answers under their kind, then their id. */
export type Resolved = Record<string, Record<string, Record<string, unknown>>>
/** One collection's documents, under their docId. */
type Held = Record<string, Record<string, unknown>>
type Doc = Record<string, unknown>

/** A document without the fields the store adds to it, so the page draws what the council recorded. */
function without(doc: Doc, ...fields: string[]): Doc {
  const out = { ...doc }
  for (const f of fields) delete out[f]
  return out
}

/** Cards in the order the record kept: `order` first, then the id, so a list never shuffles between loads. */
export function foldRows(rows: Held): Record<string, Doc[]> {
  const held: Record<string, { doc: Doc; order: number; id: string }[]> = {}
  for (const [id, row] of Object.entries(rows)) {
    const kind = typeof row.kind === 'string' ? row.kind : ''
    if (!(LISTS as readonly string[]).includes(kind)) continue
    const doc = { id, ...without(row, 'kind', 'id', 'order', 'savedAt') }
    ;(held[kind] ??= []).push({ doc, order: Number(row.order) || 0, id })
  }
  const out: Record<string, Doc[]> = {}
  for (const [kind, list] of Object.entries(held))
    out[kind] = list.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((e) => e.doc)
  return out
}

/**
 * The answers he saved, laid over the cards by id. An answer document carries only what he set (a choice, a status, a
 * steer, a savedAt), so the card keeps its text and options; an answer for a card the store has no row for is left out, since it holds no text and the page cannot draw it.
 */
export function overlay(cards: Doc[], answers: Held): Doc[] {
  const seen = new Set<string>()
  const out = cards.map((card) => {
    const id = typeof card.id === 'string' ? card.id : ''
    const answer = id ? answers[id] : undefined
    if (id) seen.add(id)
    return answer ? { ...card, ...answer } : card
  })
  return out
}

/** The store's one-document-per-entry resolved rows, back in the shape the page reads: `{ kind: { id: entry } }`. */
export function foldResolved(docs: Held): Resolved {
  const out: Resolved = {}
  for (const [key, doc] of Object.entries(docs)) {
    const kind = listOf(key, doc)
    const id = typeof doc.id === 'string' ? doc.id : ''
    if (!kind || !id) continue
    out[kind] = { ...(out[kind] ?? {}), [id]: without(doc, 'kind', 'id', 'savedAt') }
  }
  return out
}

/**
 * The settled record, from the store's `records` documents: each is one file of the council's record, and the ones of
 * kind `resolved` carry a decided row as JSON text under `body`, named `<kind>/<id>`. They fold into the same
 * `{ kind: { id: entry } }` shape, so a row that is settled stays out of Open.
 */
export function foldRecords(held: Held): Resolved {
  const out: Resolved = {}
  for (const doc of Object.values(held)) {
    if (doc.kind !== 'resolved' || typeof doc.name !== 'string' || typeof doc.body !== 'string') continue
    const at = doc.name.indexOf('/')
    if (at < 1) continue
    let entry: unknown
    try { entry = JSON.parse(doc.body) } catch { continue }
    if (!entry || typeof entry !== 'object') continue
    const kind = doc.name.slice(0, at), id = doc.name.slice(at + 1)
    const list = SINGULAR[kind] ?? kind
    out[list] = { ...(out[list] ?? {}), [id]: entry as Record<string, unknown> }
  }
  return out
}

/**
 * The `morning` collection holds two shapes: the gather the page draws, at gather, and one document per weather glass
 * reading, at weather--<time>, which the page reads as `weather_log` under that docId.
 */
export function foldMorning(held: Held): Doc {
  const out: Doc = {}
  const gather = held.gather
  if (gather) out.morning = without(gather, 'savedAt')
  const weather: Held = {}
  for (const [id, doc] of Object.entries(held)) if (id.startsWith('weather--')) weather[id] = doc
  if (Object.keys(weather).length) out.weather_log = weather
  return out
}

/** One document per battle, back as the list the page reads, in the order the record kept (`order`, then id). */
export function foldBattles(held: Held): Doc[] {
  return Object.values(held)
    .map((doc) => ({ doc, order: Number(doc.order) || 0 }))
    .sort((a, b) => a.order - b.order || String(a.doc.id ?? '').localeCompare(String(b.doc.id ?? '')))
    .map(({ doc }) => without(doc, 'order', 'savedAt'))
}

function hostOf(url: unknown): string {
  try { return new URL(String(url)).host.toLowerCase() } catch { return '' }
}

/** When the record settled an entry, as the page reads it (`recordedAt` in board/template.html). */
export function recordedAt(entry: Doc): number {
  const history = Array.isArray(entry.history) ? (entry.history as Doc[]) : []
  const last = history[history.length - 1]
  const at = entry.saved_at ?? last?.saved_at
  if (typeof at === 'string') return Date.parse(at) + 999
  return Date.parse(`${String(entry.recorded)}T23:59:59Z`)
}

const idsNamed = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((x): x is string => typeof x === 'string')

/**
 * Which card replaced each older one: `{old: newest of its chain}`, from every question and position that names it in
 * `supersedes`, whether the newer card is open, answered or settled. This is board/lineage.py rows_superseded_by in the
 * home repo, and the page's rwFolds. Answering the newer card settles the question, so it never brings the old card back
 * (2026-12-24: four cards he had already ruled on were open again, because only an open replacement counted).
 */
export function replacedBy(cards: Iterable<{ id: string; supersedes?: unknown }>): Map<string, string> {
  const all = [...cards]
  const known = new Set(all.map((c) => c.id))
  const direct = new Map<string, string>()
  for (const c of all) for (const old of idsNamed(c.supersedes)) if (old !== c.id && known.has(old) && !direct.has(old)) direct.set(old, c.id)
  const out = new Map<string, string>()
  for (const [old, first] of direct) {
    let top = first
    for (const seen = new Set([old]); direct.has(top) && !seen.has(top); ) { seen.add(top); top = direct.get(top)! }
    if (top !== old) out.set(old, top)
  }
  return out
}

/**
 * A card the record settled is not a decision to make, so the page does not draw it (Wendell, 2026-11-13: "If its
 * resolved I don't need to see it on the page, so long as it's still in the store"). Its card and its resolved entry
 * both stay in the store; they just do not go out in the page's script. A deferred entry stays (it comes back), a card
 * he answered after the record settled stays, and the ids a battle names keep their resolved entry, since the battle
 * draws its outcome from it. An unanswered card whose replacement is settled goes with it, unless he brought it back
 * (`unfolded`) or a battle holds it: the page folds a replaced card under its newer one, and here there is none to draw.
 */
export function trimSettled(out: Doc): void {
  const resolved = out.resolved as Resolved
  const inBattle = new Set<string>()
  for (const b of (out.battles as Doc[] | undefined) ?? [])
    for (const r of (b.rounds as Doc[] | undefined) ?? [])
      for (const id of [...((r.questions as string[]) ?? []), ...((r.positions as string[]) ?? [])]) inBattle.add(id)
  // A mark with no look named finds its look by time (a question saved within two minutes after it) or by the host of
  // the question's link (pmLookOf in board/template.html). Trimming that question would leave the mark on no look, and
  // the page would list it as a cause to name, so the questions a mark can still find stay.
  const marks = ((out.causes as Doc[] | undefined) ?? []).filter(
    (c) => (c.pass === 'preview-marks' || /^mark-/.test(String(c.id ?? ''))) && !(c.look || (c.mark as Doc | undefined)?.look),
  )
  const markHosts = new Set(marks.map((c) => hostOf((c.mark as Doc | undefined)?.page)).filter(Boolean))
  const markTimes = marks.map((c) => Date.parse(String((c.mark as Doc | undefined)?.at ?? c.at ?? ''))).filter((t) => !Number.isNaN(t))
  const markCanFind = (card: Doc | undefined, entry: Doc): boolean => {
    if (card && markHosts.has(hostOf(card.href))) return true
    const saved = typeof entry.saved_at === 'string' ? Date.parse(entry.saved_at) : NaN
    return markTimes.some((t) => (saved - t) / 1000 >= 0 && (saved - t) / 1000 <= 120)
  }
  const both = (['questions', 'positions'] as const).flatMap((k) => (out[k] as Doc[] | undefined) ?? [])
  const replaced = replacedBy(both.map((c) => ({ id: String(c.id), supersedes: c.supersedes })))
  for (const kind of LISTS) {
    const entries = resolved[kind]
    const cards = out[kind] as Doc[] | undefined
    if (!entries || !cards) continue
    const settled = new Set<string>()
    for (const [id, entry] of Object.entries(entries)) {
      if (entry.decision === 'deferred') continue
      if (kind === 'questions' && markCanFind(cards.find((c) => c.id === id), entry)) continue
      const card = cards.find((c) => c.id === id)
      if (card && typeof card.savedAt === 'string' && Date.parse(card.savedAt) > recordedAt(entry)) continue
      settled.add(id)
    }
    out[kind] = cards.filter((c) => !settled.has(String(c.id)))
    for (const id of settled) if (!inBattle.has(id)) delete entries[id]
  }
  const drawn = new Set((['questions', 'positions'] as const).flatMap((k) => ((out[k] as Doc[] | undefined) ?? []).map((c) => String(c.id))))
  for (const kind of ['questions', 'positions'] as const) {
    const cards = out[kind] as Doc[] | undefined
    if (cards) out[kind] = cards.filter((c) => {
      const top = replaced.get(String(c.id))
      return !top || drawn.has(top) || !!c.savedAt || !!c.unfolded || !!resolved[kind]?.[String(c.id)] || inBattle.has(String(c.id))
    })
  }
  // The page reads the resolved map by the four plural kinds only; the singular ones hold battle turns it never looks up.
  for (const k of ['position', 'question', 'term', 'cause']) delete resolved[k]
}

/** The board's data in the shape the page reads, from the store alone. */
export function merge(docs: Docs): Doc {
  const out: Doc = {}
  for (const [kind, cards] of Object.entries(foldRows(docs.rows ?? {})))
    out[kind] = overlay(cards, docs[kind] ?? {})
  const resolved = foldRecords(docs.records ?? {})
  for (const [kind, entries] of Object.entries(foldResolved(docs.resolved ?? {}))) {
    const was = resolved[kind] ?? {}
    // A bulk `logged` stamp says a card left the board; the decision under it is still the decision (blank/holds.ts).
    resolved[kind] = { ...was, ...Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, drawnFrom(was[id], e)])) }
  }
  // Always present, so the page can look up any kind before anything is settled.
  out.resolved = { positions: {}, questions: {}, terms: {}, causes: {}, ...resolved }
  const morning = docs.morning
  if (morning && Object.keys(morning).length) Object.assign(out, foldMorning(morning))
  const intake = docs.intake?.latest
  if (intake) out.intake = without(intake, 'savedAt')
  const draws = docs.draws
  if (draws && Object.keys(draws).length) out.draws = { ...draws }
  const proofs = docs.proofs
  if (proofs && Object.keys(proofs).length) out.proofs = { ...proofs }
  const picks = docs.picks
  if (picks && Object.keys(picks).length) out.picks = Object.entries(picks).map(([id, d]) => ({ id, ...d }))
  // A battle reaches the store two ways: the `battles` collection holds the record's own, and a battle posted as a row
  // (the MCP's post_rows, and board/post_rows.py) lands in `rows` and folds above. Both draw, the record's first. Before
  // 2026-11-23 the collection replaced the row's battles whenever it held any, so a battle posted through the MCP never
  // reached the page (found by check_visible on mgl-battle-1).
  const held = docs.battles && Object.keys(docs.battles).length ? foldBattles(docs.battles) : []
  const fromRows = (out.battles as Doc[] | undefined) ?? []
  const named = new Set(held.map((b) => String(b.id)))
  const battles = [...held, ...fromRows.filter((b) => !named.has(String(b.id)))]
  if (battles.length) out.battles = battles
  trimSettled(out)
  // The lists a build used to bake into the page (projects, the harbour): one store record each. The decks are worked out
  // here from the open questions, and never saved.
  const settled = (out.resolved as Resolved).questions ?? {}
  const open = ((out.questions as Doc[] | undefined) ?? []).filter((q) => q.id && !settled[String(q.id)])
  Object.assign(out, listsForPage(docs.records ?? {}, open as unknown as { id: string }[]))
  return out
}

/**
 * The board data the page draws, from the store alone. Null when the store answers nothing, so the page draws no board
 * at all and the fault is named, rather than a copy that hides it.
 */
export async function boardData(board = 'council', origin?: string): Promise<Doc | null> {
  // Same store, same answer: while no save has landed since the last build of this data, the folded result is reused,
  // so a warm server answers a reload without reading the store again. Every save takes the next `seq`, so the
  // newest `seq` names the store's state.
  const seq = await newestSeq(board)
  const key = seq === null ? null : `${board}|${origin ?? ''}|${seq}`
  if (key && built?.key === key) return built.data
  // Only the `resolved` and `board-list` records fold into the page (foldRecords, listsForPage); the rest of `records` is the council's files (44 MB of
  // research alone on 2026-12-07) and made this read take about 14 s.
  const docs = await latestDocs(board, { recordKinds: ['resolved', 'board-list'] }).catch(() => ({}) as Docs)
  if (!Object.keys(docs).length) return null
  // Pictures go out as links to /api/board/picture, fetched when the page draws them: the question rows held about 7 MB
  // of base64, which kept /board/data.js from loading. Links name the collection each picture lives in, so the overlay
  // of an answer over a card keeps working.
  const data = merge(origin ? (leanDocs(docs, origin, board) as Docs) : docs)
  if (key) built = { key, data }
  return data
}

let built: { key: string; data: Doc } | null = null

/** The newest save number of a board, or null where it cannot be read (the data is then built fresh, never reused). */
async function newestSeq(board: string): Promise<string | null> {
  try { return (await db.boardSave.aggregate({ where: { board }, _max: { seq: true } }))._max.seq?.toString() ?? null }
  catch { return null }
}
