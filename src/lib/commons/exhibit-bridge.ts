/**
 * The message contract between a live Commons exhibit (a sandboxed page with an opaque origin) and its host page,
 * which holds the player's session. The exhibit posts a request to its parent; the host checks the sender is its own
 * iframe, calls /api/commons/saves, and posts the answer back. The exhibit never sees a cookie or a token.
 *
 *   exhibit -> host   { channel: 'bars-exhibit', v: 1, id, do: 'proof' | 'item' | 'inventory' | 'walk' | 'walk-read' | 'character' | 'character-read', ...fields }
 *   host -> exhibit   { channel: 'bars-host', v: 1, id, ok, result?, error? }
 */
export const EXHIBIT_SLUGS = ['iching-cosmic-way', 'first-hour-walk-001', 'first-hour-commons-001', 'character-creator-room-001'] as const
/** Exhibits a guest may open: their walk or their character waits on this device until they sign in (ExhibitHost). */
export const GUEST_SLUGS: readonly string[] = ['first-hour-walk-001', 'first-hour-commons-001', 'character-creator-room-001']
export type ExhibitSlug = (typeof EXHIBIT_SLUGS)[number]
export const isExhibitSlug = (s: string): s is ExhibitSlug => (EXHIBIT_SLUGS as readonly string[]).includes(s)

export type ExhibitRequest = { channel: 'bars-exhibit'; v: 1; id: string; do: 'proof' | 'item' | 'inventory' | 'walk' | 'walk-read' | 'character' | 'character-read' } & Record<string, unknown>

/** Pick a request off a message event's data; null when it is not one. Only known fields travel on to the server. */
export function parseExhibitRequest(data: unknown): { id: string; method: 'GET' | 'POST'; body: Record<string, unknown> | null } | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.channel !== 'bars-exhibit' || d.v !== 1 || typeof d.id !== 'string' || d.id.length > 64) return null
  if (d.do === 'inventory' || d.do === 'walk-read' || d.do === 'character-read') return { id: d.id, method: 'GET', body: null }
  if (d.do === 'proof') {
    const { practiceKey, outcome, fields, practice, hexagram } = d
    return { id: d.id, method: 'POST', body: { do: 'proof', practiceKey, outcome, fields, practice, hexagram } }
  }
  if (d.do === 'item') {
    const { kind, title, sourceBarId, workshop, note } = d
    return { id: d.id, method: 'POST', body: { do: 'item', kind, title, sourceBarId, workshop, note } }
  }
  if (d.do === 'walk') {
    const { stage, goal, bar, tend, changed, asset, facts } = d
    return { id: d.id, method: 'POST', body: { do: 'walk', stage, goal, bar, tend, changed, asset, facts } }
  }
  if (d.do === 'character') return { id: d.id, method: 'POST', body: { do: 'character', recipe: d.recipe } }
  return null
}
