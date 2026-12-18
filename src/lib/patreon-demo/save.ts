/**
 * The Patreon demo's save record (council ticket cmxacdv6402mxi0pdkj7rfuql). The live page keeps a guest's progress in its
 * link; this is the same record kept on the server under a random return code. Pure checks only, so vitest runs them.
 */
export const GUEST_ID_RE = /^[a-hjkmnp-z2-9]{12}$/ // base32 without look-alikes (no i, l, o, 0, 1), 12 chars ≈ 60 bits
export const MAX_SAVE_BYTES = 16 * 1024
export const MAX_STR = 12 * 1024

export type DemoSave = {
  name: string
  body: string
  bar: string
  quest: boolean
  planted: boolean
  route: number
  goal: number
  tok: string
  /** Village–Homestead world record (live/village-homestead-001): the player's earned tools, plots and adventure, as the link token. Only present when sent. */
  vh?: string
  /** Recipe BAR from /live/first-hearth: the hall the guest raised and wrote down, as structured words (stone, move, opening, size, door, goal), never the guest's own text. Only present when sent. */
  rbar?: string
}

const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
const int = (x: unknown, max: number) => {
  const n = Math.floor(Number(x))
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0
}

/** Reads what the page sent into the one shape kept, or null when it is not a save. Unknown fields are dropped. */
export function cleanSave(raw: unknown): DemoSave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const tok = str(r.tok, MAX_STR)
  if (tok && !/^[A-Za-z0-9+/=_-]+$/.test(tok)) return null
  const save: DemoSave = {
    name: str(r.name, 60), body: str(r.body, 60), bar: str(r.bar, 280),
    quest: r.quest === true, planted: r.planted === true, route: int(r.route, 4), goal: int(r.goal, 20), tok,
  }
  const vh = str(r.vh, MAX_STR)
  if (vh && !/^[A-Za-z0-9_-]+$/.test(vh)) return null // the world token is base64url
  if (vh) save.vh = vh
  const rbar = str(r.rbar, 280)
  if (rbar) save.rbar = rbar
  if (!save.name && !save.body && !save.tok && !save.vh && !save.rbar) return null // nothing worth keeping yet
  return save
}
