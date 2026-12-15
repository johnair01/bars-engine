/**
 * A guest's saved BAR (council ticket cmxi566fd02ag2oehoata5qwx; ruling guest-bar-save-q-1 A: reuse the patreon-demo guest
 * code). Keyed to the guest return code and a campaign goal; never canon. Pure checks only, so vitest runs them.
 * The Steven Portal kernel's barSheet source is not reachable from this repo, so the sheet shape is the small one the
 * patreon-demo already keeps (a title, the BAR text and a few tags); a fuller sheet is stored under `extra` untouched but capped.
 */
export const MAX_BAR_BYTES = 8 * 1024
export const MAX_BARS_PER_GUEST = 50
export const BAR_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
/**
 * The goal index the coaching campaign walk saves under: the visitor's own personal campaign, never a Patreon goal's
 * tally (council ruling cci-campaign-1 A, 2026-12-15). The demo's goals count up from 1, so the top of the range is kept
 * for this.
 */
export const PERSONAL_CAMPAIGN_GOAL = 20

export type GuestBarSheet = {
  title: string
  text: string
  tags: string[]
  /** Campaign goal the BAR is aligned to, 1..20 (the demo's goal index). */
  goal: number
  extra?: Record<string, string | number | boolean>
}

const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')

/** Reads what the page sent into the one shape kept, or null when it is not a BAR sheet with a goal. Unknown fields are dropped. */
export function cleanGuestBar(raw: unknown): GuestBarSheet | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const goal = Math.floor(Number(r.goal))
  if (!Number.isFinite(goal) || goal < 1 || goal > 20) return null // a BAR aligns to a campaign goal; free text alone is refused
  const title = str(r.title, 80)
  const text = str(r.text, 280)
  if (!title && !text) return null
  const tags = (Array.isArray(r.tags) ? r.tags : []).map((t) => str(t, 24)).filter(Boolean).slice(0, 8)
  const sheet: GuestBarSheet = { title, text, tags, goal }
  if (r.extra && typeof r.extra === 'object' && !Array.isArray(r.extra)) {
    const extra: Record<string, string | number | boolean> = {}
    for (const [k, v] of Object.entries(r.extra as Record<string, unknown>).slice(0, 12)) {
      if (!/^[A-Za-z0-9_]{1,24}$/.test(k)) continue
      if (typeof v === 'string') extra[k] = v.slice(0, 120)
      else if (typeof v === 'number' && Number.isFinite(v)) extra[k] = v
      else if (typeof v === 'boolean') extra[k] = v
    }
    if (Object.keys(extra).length) sheet.extra = extra
  }
  if (JSON.stringify(sheet).length > MAX_BAR_BYTES) return null
  return sheet
}
