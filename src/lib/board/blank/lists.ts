/**
 * One way for the page to read any of its lists live (Quest 1, Grow Up, the Architect's capacity).
 *
 * These lists reached the Council Board only because a build baked them into the page. Here a list is one store record,
 * kind `board-list`, named for the key the page reads it by. The page already lets served data win over baked data
 * (`{...EMBEDDED, ...window.__BOARD_DATA__}`), so a list served under its key replaces the baked one with no page change.
 *
 * A list that is damaged or that nobody named is reported in `faults` and never served as empty: an empty list looks
 * like "nothing to do", and that hides the fault.
 */
import { decksOf, type Card, type SheetOrder } from './decks'

const SHAPE = { projects: 'array', fleet: 'array', feature_map: 'object', weather_glass: 'object', steers_recorded: 'array', sheet_order: 'object',
  working: 'string', compost_due: 'object', lessons: 'object', steer_grid: 'object', unpacking: 'object', harbour: 'object', marks: 'object' } as const
export type LiveList = keyof typeof SHAPE
export const LIVE_LISTS = Object.keys(SHAPE) as LiveList[]
const shapeOf = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)
type Rec = { kind?: unknown; name?: unknown; body?: unknown; status?: unknown }

export function listDoc(key: LiveList, value: unknown) {
  return { collection: 'records' as const, docId: `board-list-${key}`, data: { kind: 'board-list', name: `board-list/${key}`,
    path: `board/lists/${key}.json`, status: 'live', body: JSON.stringify(value) } }
}

export function foldLists(records: Record<string, Rec | null>): { lists: Partial<Record<LiveList, unknown>>; faults: string[]; absent: LiveList[] } {
  const lists: Partial<Record<LiveList, unknown>> = {}
  const faults: string[] = []
  for (const [docId, r] of Object.entries(records)) {
    if (r?.kind !== 'board-list' || r.status === 'retired') continue
    const key = typeof r.name === 'string' ? r.name.replace(/^board-list\//, '') : ''
    if (!LIVE_LISTS.includes(key as LiveList)) { faults.push(`${docId}: no list is called "${key}"`); continue }
    if (docId !== `board-list-${key}`) { faults.push(`${docId}: a second record for ${key}`); continue }
    try {
      const value = JSON.parse(String(r.body))
      if (shapeOf(value) !== SHAPE[key as LiveList]) throw new Error('the wrong shape')
      lists[key as LiveList] = value
    } catch { faults.push(`${docId}: ${key} does not read as the page needs it`) }
  }
  return { lists, faults, absent: LIVE_LISTS.filter((k) => !(k in lists)) }
}

/** Lists the page no longer draws: `steers_recorded` stood on the Resolved tab, and its notes are `steer-note` records now. */
const NOT_DRAWN: LiveList[] = ['steers_recorded']
const DRAWN = LIVE_LISTS.filter((k) => !NOT_DRAWN.includes(k))
/** What the page calls a list it draws from: `sheet_order` never leaves the server, since the decks are worked out from it. */
const PAGE_NAME: Partial<Record<LiveList, string>> = { sheet_order: 'decks' }

/**
 * The lists under the keys the page reads, with `marks` (how far the record has read) spread to the top as the page has
 * them. `lists_missing` names every list the page draws that did not arrive, and is left out when all of them did, so
 * a missing list is said on the page and never looks like "nothing to do". `open` is the open questions, which the decks
 * are grouped from on every read (blank/decks.ts); no deck is ever saved.
 */
export function listsForPage(records: Record<string, Rec | null>, open: Card[] = []): Record<string, unknown> {
  const { lists, faults, absent } = foldLists(records)
  const { marks, sheet_order, ...drawn } = lists
  const missing = absent.filter((k) => DRAWN.includes(k)).map((k) => PAGE_NAME[k] ?? k)
  return { ...(marks as Record<string, unknown> | undefined), ...drawn, ...(sheet_order ? { decks: decksOf(open, sheet_order as SheetOrder) } : {}),
    ...(missing.length ? { lists_missing: missing } : {}), ...(faults.length ? { list_faults: faults } : {}) }
}
