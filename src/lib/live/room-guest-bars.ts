/**
 * Room-owned guest BARs: a guest with no account leaves a BAR (a gift, a note on a project, a pinned moment...) in a live
 * world, and the world keeps it after they leave.
 *
 * Wendell, 2026-12-30 15:53 Pacific: "Guest bars should exist as a functionality and are owned by the room. Everyone of
 * course is offered a chance to create a bars-engine account to keep copies of their bars". The first room is Pragya's
 * birthday world (live/pragya-seed-001), whose party is asynchronous: guests come over several days and leave things for
 * her and for the next guest.
 *
 * Ownership: the room owns the BAR, and the guest is named on it as its maker. The guest holds no edit right over it once
 * it is left. A guest who wants a copy keeps the one in their own link, or makes an account (the answer offers it).
 *
 * Who decides: the room's own live files, and nothing on this route. Anyone who can write the world's live files can
 * write them: the owner, the world's steward (src/lib/live/world-stewards.ts) and board workers holding put_live_files.
 * The take-down file is served publicly like any live file, so the ids taken down are visible; the BARs are not.
 *   <world>/guest-bars.json         { "open": true, "max": 1000 }  a room takes guest BARs only while open is true
 *   <world>/guest-bars-hidden.json  { "hidden": ["<id>", ...] }    BARs the steward has taken down; never listed again
 * So Pragya opens, closes and removes from her own Claude Code with the live-file tools she already has.
 *
 * Kept apart from everything else: the board store, collection `room-guest-bars`, one document per BAR. It never reads
 * a page's hash, a player's record or any other collection, and it is never canon.
 *
 * Pure checks are exported for vitest. The shape matches the gift codes of Route A
 * (/mnt/project-files/pragya-together/plant-gifts.py), so gifts planted by code can move here later unchanged.
 */
export const ROOM_BAR_COLLECTION = 'room-guest-bars'
export const MAX_BODY_BYTES = 12 * 1024
export const MAX_BAR_BYTES = 8 * 1024
export const ROOM_MAX_DEFAULT = 1000
export const ROOM_MAX_CEILING = 5000
/** Per sender (a salted hash of the address), per room, per hour. */
export const PER_SENDER_HOUR = 20
/** A whole room, all senders together, per minute: the brake when many addresses write at once. */
export const ROOM_PER_MINUTE = 30
/** One page of a room's list. */
export const ROOM_PAGE = 100
export const KINDS = ['bar', 'gift', 'note', 'help', 'pin', 'signal', 'route', 'quest'] as const
export type RoomBarKind = (typeof KINDS)[number]
/** Stricter than the live store's folder rule: no doubled or trailing dash, so `<world>--` can't be another room's prefix. */
export const WORLD_RE = /^(?=.{1,48}$)[a-z0-9]+(-[a-z0-9]+)*$/
export const ROOM_BAR_ID_RE = /^[a-z0-9-]{6,64}$/

export type RoomBar = {
  v: 1
  world: string
  kind: RoomBarKind
  from: { name: string; role: string }
  title?: string
  words?: string
  project?: string
  feel?: string
  q?: string
  source?: string
  egg?: string
  make?: { template?: string; material?: string; colour?: string; size?: string; inscription?: string }
  vibe?: { from?: string; to?: string; bar?: string }
  at?: { x: number; z: number }
  route?: [number, number][]
  quest?: number
  made?: string
  /** Set by the server: the room owns what is left in it. */
  owner: string
}

const TEXT: Record<string, number> = { title: 80, words: 600, project: 40, feel: 24, q: 200, source: 40, egg: 24 }
const MAKE: Record<string, number> = { template: 40, material: 40, colour: 7, size: 16, inscription: 80 }

/**
 * Text kept as text. Control characters (C0, DEL, C1), direction overrides, zero-width characters, line and paragraph
 * separators and angle brackets go, so nothing a guest writes can become a tag. Quotes stay, because people write them:
 * a page shows guest text with textContent (or an escape that covers & < > " '), only as element content, never in an
 * attribute, a URL or an object key.
 */
export const cleanText = (s: unknown, n: number) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '')
  .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff<>]/g, '').trim()
  .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .split(/(?=[\s\S])/u).slice(0, n).join('')

/** Words a gift's make may carry: plain lowercase words, so none can be a URL, a path or an object key like __proto__. */
const WORDISH = /^[a-z][a-z0-9 -]{0,39}$/
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const wordish = (t: string) => WORDISH.test(t) && !BAD_KEYS.has(t.trim())
const bytes = (s: string) => new TextEncoder().encode(s).length

const coord = (v: unknown): number | null => {
  const f = Number(v)
  if (!Number.isFinite(f)) return null
  return Math.round(Math.min(500, Math.max(-500, f)) * 10) / 10
}

/** Reads what a page sent into the one shape kept, or a reason it is refused. Unknown fields are dropped. */
export function cleanRoomBar(raw: unknown, world: string): { ok: true; bar: RoomBar } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'not a BAR' }
  const g = raw as Record<string, unknown>
  if (g.world !== undefined && g.world !== world) return { ok: false, error: 'this BAR is for another room' }
  const kind = g.kind as RoomBarKind
  if (!KINDS.includes(kind)) return { ok: false, error: `kind must be one of ${KINDS.join(', ')}` }
  const from = (g.from && typeof g.from === 'object' ? g.from : {}) as Record<string, unknown>
  const name = cleanText(from.name, 24)
  if (!name) return { ok: false, error: 'a guest BAR carries its maker\'s name' }
  const bar: RoomBar = { v: 1, world, kind, from: { name, role: cleanText(from.role, 24) }, owner: world }
  for (const [k, n] of Object.entries(TEXT)) { const t = cleanText(g[k], n); if (t) (bar as Record<string, unknown>)[k] = t }
  if (!bar.words && !bar.title && kind !== 'route' && kind !== 'quest') return { ok: false, error: 'there is nothing in it' }
  if (kind === 'gift' && g.make && typeof g.make === 'object' && !Array.isArray(g.make)) {
    const m: Record<string, string> = {}
    for (const [k, n] of Object.entries(MAKE)) { const t = cleanText((g.make as Record<string, unknown>)[k], n); if (t) m[k] = t }
    if (m.colour && !/^#[0-9a-fA-F]{6}$/.test(m.colour)) delete m.colour
    for (const k of ['template', 'material', 'size']) if (m[k] && !wordish(m[k].toLowerCase())) delete m[k]
    for (const k of ['template', 'material', 'size']) if (m[k]) m[k] = m[k].toLowerCase()
    bar.make = m
  }
  if (g.vibe && typeof g.vibe === 'object' && !Array.isArray(g.vibe)) {
    const v = g.vibe as Record<string, unknown>, out: Record<string, string> = {}
    for (const k of ['from', 'to']) { const t = cleanText(v[k], 40); if (t) out[k] = t }
    const b = cleanText(v.bar, 64); if (b && /^[a-z0-9-]{1,64}$/.test(b)) out.bar = b
    if (Object.keys(out).length) bar.vibe = out
  }
  if ((kind === 'pin' || kind === 'signal') && g.at && typeof g.at === 'object') {
    const x = coord((g.at as Record<string, unknown>).x), z = coord((g.at as Record<string, unknown>).z)
    if (x !== null && z !== null) bar.at = { x, z }
  }
  if (kind === 'route') {
    const pts = (Array.isArray(g.route) ? g.route : []).slice(0, 200)
      .map((p) => (Array.isArray(p) && p.length >= 2 ? [coord(p[0]), coord(p[1])] : [null, null]))
      .filter((p): p is [number, number] => p[0] !== null && p[1] !== null)
    if (pts.length < 2) return { ok: false, error: 'a route needs two points' }
    bar.route = pts
  }
  if (kind === 'quest') {
    const q = g.quest
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 0 || q > 7) return { ok: false, error: 'quest must be 0-7' }
    bar.quest = q
  }
  const made = cleanText(g.made, 30); if (made) bar.made = made
  if (bar.source && /^[a-z][a-z0-9+.-]*:/i.test(bar.source)) delete bar.source
  if (bytes(JSON.stringify(bar)) > MAX_BAR_BYTES) return { ok: false, error: 'too large' }
  return { ok: true, bar }
}

/**
 * `hold: true` keeps each new BAR from other guests until a reviewer shows it. A reviewer proves the review key, whose
 * sha256 sits in the config as `reviewKeySha256` (the file is public, the key is not; at least 32 hex characters).
 */
export type RoomConfig = { open: boolean; max: number; hold: boolean; reviewKeySha256: string | null }
/** The room's own switch, <world>/guest-bars.json. A room with no file, or a file that does not parse, is closed. */
export function roomConfigFrom(text: string | null): RoomConfig {
  const closed: RoomConfig = { open: false, max: 0, hold: false, reviewKeySha256: null }
  if (!text) return closed
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    const max = Number.isInteger(j.max) && (j.max as number) > 0 ? Math.min(j.max as number, ROOM_MAX_CEILING) : ROOM_MAX_DEFAULT
    const k = typeof j.reviewKeySha256 === 'string' && /^[0-9a-f]{64}$/.test(j.reviewKeySha256) ? j.reviewKeySha256 : null
    return { open: j.open === true, max, hold: j.hold === true, reviewKeySha256: k }
  } catch { return closed }
}

/** The steward's take-downs, <world>/guest-bars-hidden.json. */
export function hiddenFrom(text: string | null): Set<string> {
  if (!text) return new Set()
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    return new Set((Array.isArray(j.hidden) ? j.hidden : []).filter((x): x is string => typeof x === 'string' && ROOM_BAR_ID_RE.test(x)))
  } catch { return new Set() }
}

/** A BAR's id: its kind, a slug of the maker's name, and a random suffix. */
export function roomBarId(bar: RoomBar, rand: string): string {
  const base = bar.from.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16) || 'guest'
  return `${bar.kind}-${base}-${rand}`.slice(0, 64)
}

/** Document id in the board store: the room, then the BAR, so one room's BARs list by prefix (WORLD_RE keeps prefixes apart). */
export const docIdFor = (world: string, id: string) => `${world}--${id}`

/** What a guest is told after leaving a BAR (also returned by the route, so every page says the same thing). */
export const KEEP_NOTE = 'It stays in this world with your name on it, and the world owns it. The world\'s steward, its creator and anyone with the link to the world can see it, and the steward can take it down. Make a bars-engine account to keep a copy of your BARs.'

/** What a guest is told when the room holds BARs for review first. */
export const HELD_NOTE = 'It\'s in this world with your name on it, and the world owns it. Other guests see it once Pragya or Wendell has looked at it. The world\'s steward, its creator and anyone with the link to the world can then see it. Make a bars-engine account to keep a copy of your BARs.'

/**
 * The board name these documents live under. Not `council` or `nonprofit`: those boards are pulled into the council's
 * home repo (api/board/pull, api/board/live), and a guest's words must never land in a git history.
 */
export const ROOM_BAR_BOARD = 'rooms'

export { bytes as byteLength }
