/**
 * One way for the page to read any of its lists live (Quest 1, Grow Up, the Architect's capacity).
 *
 * Nine lists reach the Council Board only because a build bakes them into the page. Here a list is one store record,
 * kind `board-list`, named for the key the page reads it by. The page already lets served data win over baked data
 * (`{...EMBEDDED, ...window.__BOARD_DATA__}`), so a list served under its key replaces the baked one with no page change.
 *
 * A list that is damaged or that nobody named is reported in `faults` and never served as empty: an empty list looks
 * like "nothing to do", and that hides the fault.
 */
const SHAPE = { projects: 'array', fleet: 'array', feature_map: 'object', weather_glass: 'object', steers_recorded: 'array', decks: 'object',
  working: 'string', compost_due: 'object', lessons: 'object' } as const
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
