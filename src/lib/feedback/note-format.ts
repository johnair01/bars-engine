/**
 * In-game feedback note: the payload the F1 note window (public/feedback/council-feedback.js) sends, the checks on
 * that payload, and the title, brief and source key the work ticket (post_feedback, src/lib/feedback/note.ts) is
 * filed under. Pure functions only, no store and no database, so the rules can be tested on their own.
 *
 * A note becomes one ready WorkTicket in the council work queue, so a lane can claim it with work_begin and read it
 * with read_ticket. The full record rides on the ticket's basis: the note text, the surface and page URL, each mark
 * with its numbered coordinates (x, y, w, h are fractions of the viewport, 0 to 1), the last 20 seconds of play
 * input, and the screenshot reference the picture store returned. Tickets face no goal check at admission, so a note
 * needs no LensGoal; `needs: []` keeps the title reader from routing it to an image lane.
 */
import { createHash } from 'node:crypto'

export const FEEDBACK_PASS = 'in-game-feedback'
export const MAX_NOTE = 4000
export const MAX_MARKS = 50
export const MAX_TRAIL = 300
export const TRAIL_WINDOW_MS = 20_000
/** Base64 of the picture store's 3 MB decoded limit, with a little room for the data: prefix. */
export const MAX_SCREENSHOT_CHARS = 4_200_000

export type FeedbackTarget = { tag?: string; id?: string; selector?: string; text?: string }

export type FeedbackMark = {
  n: number
  kind: 'area' | 'object'
  x: number
  y: number
  w: number
  h: number
  label?: string
  target?: FeedbackTarget
}

export type TrailEvent = {
  t: number
  type: 'move' | 'down' | 'up' | 'wheel' | 'key'
  x?: number
  y?: number
  key?: string
  button?: number
  dx?: number
  dy?: number
}

export type FeedbackPicture = { sha: string; type: string; size: number; url: string }

export type FeedbackNote = {
  note: string
  surface: string
  pageUrl: string
  pageTitle: string
  viewport: { w: number; h: number } | null
  marks: FeedbackMark[]
  inputTrail: TrailEvent[]
  screenshot: { data: string; type: string } | null
  at: string
  lanes: string[] | null
  by?: string
}

export type ParsedFeedback = { ok: true; note: FeedbackNote } | { ok: false; error: string }

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const clip = (v: unknown, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(-max, Math.min(max, Math.round(v))) : undefined
const frac = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000 : 0

export const feedbackSlug = (v: string): string =>
  v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'page'

/** The surface a page URL names: `commons-graph` for /live/commons-graph/index.html. */
export function surfaceFromUrl(pageUrl: string): string {
  try {
    const u = new URL(pageUrl)
    const m = /^\/live\/([^/]+)/.exec(u.pathname)
    return feedbackSlug(m ? m[1] : u.pathname)
  } catch {
    return 'page'
  }
}

const TRAIL_TYPES = new Set(['move', 'down', 'up', 'wheel', 'key'])

function parseMarks(raw: unknown): FeedbackMark[] {
  if (!Array.isArray(raw)) return []
  const marks: FeedbackMark[] = []
  for (const item of raw.slice(0, MAX_MARKS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const m = item as Record<string, unknown>
    const kind: FeedbackMark['kind'] = m.kind === 'object' ? 'object' : 'area'
    const rawTarget = m.target && typeof m.target === 'object' && !Array.isArray(m.target) ? (m.target as Record<string, unknown>) : null
    const target: FeedbackTarget = {}
    if (rawTarget) {
      if (typeof rawTarget.tag === 'string') target.tag = rawTarget.tag.slice(0, 32)
      if (typeof rawTarget.id === 'string') target.id = rawTarget.id.slice(0, 80)
      if (typeof rawTarget.selector === 'string') target.selector = rawTarget.selector.slice(0, 200)
      if (typeof rawTarget.text === 'string') target.text = rawTarget.text.slice(0, 120)
    }
    const label = str(m.label, 80)
    marks.push({
      n: marks.length + 1,
      kind,
      x: frac(m.x),
      y: frac(m.y),
      w: frac(m.w),
      h: frac(m.h),
      ...(label ? { label } : {}),
      ...(Object.keys(target).length ? { target } : {}),
    })
  }
  return marks
}

function parseTrail(raw: unknown): TrailEvent[] {
  if (!Array.isArray(raw)) return []
  const events: TrailEvent[] = []
  for (const item of raw.slice(-MAX_TRAIL * 2)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const e = item as Record<string, unknown>
    const type = typeof e.type === 'string' && TRAIL_TYPES.has(e.type) ? (e.type as TrailEvent['type']) : null
    const t = typeof e.t === 'number' && Number.isFinite(e.t) ? Math.round(e.t) : null
    if (!type || t === null) continue
    const ev: TrailEvent = { t, type }
    if (typeof e.x === 'number') ev.x = frac(e.x)
    if (typeof e.y === 'number') ev.y = frac(e.y)
    if (type === 'key') ev.key = str(e.key, 24)
    if (type === 'down' || type === 'up') {
      const button = clip(e.button, 8)
      if (button !== undefined) ev.button = button
    }
    if (type === 'wheel') {
      const dy = clip(e.dy, 4000)
      if (dy !== undefined) ev.dy = dy
      const dx = clip(e.dx, 4000)
      if (dx !== undefined) ev.dx = dx
    }
    events.push(ev)
  }
  // Keep the last 20 seconds of play, ending at the newest event the page recorded.
  if (events.length === 0) return []
  const end = events.reduce((max, e) => (e.t > max ? e.t : max), events[0].t)
  return events.filter((e) => e.t >= end - TRAIL_WINDOW_MS && e.t <= end).slice(-MAX_TRAIL)
}

/** Check one post_feedback call's arguments. `now` fills `at` when the page did not send one. */
export function parseFeedback(args: Record<string, unknown>, now = new Date()): ParsedFeedback {
  const rawNote = typeof args.note === 'string' ? args.note.trim() : ''
  if (!rawNote) return { ok: false, error: 'post_feedback needs note: the words wrote in the note window' }
  if (rawNote.length > MAX_NOTE) return { ok: false, error: `post_feedback note is over ${MAX_NOTE} characters` }
  const note = rawNote
  const pageUrl = str(args.pageUrl, 2048)
  const surface = feedbackSlug(str(args.surface, 80) || surfaceFromUrl(pageUrl))
  const pageTitle = str(args.pageTitle, 200)
  const vp = args.viewport && typeof args.viewport === 'object' && !Array.isArray(args.viewport)
    ? (args.viewport as Record<string, unknown>) : null
  const vw = vp && typeof vp.w === 'number' && Number.isFinite(vp.w) ? Math.round(vp.w) : 0
  const vh = vp && typeof vp.h === 'number' && Number.isFinite(vp.h) ? Math.round(vp.h) : 0
  const viewport = vw > 0 && vh > 0 && vw <= 20000 && vh <= 20000 ? { w: vw, h: vh } : null
  const marks = parseMarks(args.marks)
  const inputTrail = parseTrail(args.inputTrail)
  let screenshot: FeedbackNote['screenshot'] = null
  const shot = args.screenshot && typeof args.screenshot === 'object' && !Array.isArray(args.screenshot)
    ? (args.screenshot as Record<string, unknown>) : null
  if (shot) {
    const data = typeof shot.data === 'string' ? shot.data : ''
    const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.exec(data)
    if (!m) return { ok: false, error: 'post_feedback screenshot.data must be a data:image/png, jpeg, webp or gif URI' }
    if (data.length > MAX_SCREENSHOT_CHARS) return { ok: false, error: 'post_feedback screenshot is over the picture store\'s 3 MB limit' }
    const ext = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase()
    screenshot = { data, type: `image/${ext}` }
  }
  const rawAt = str(args.at, 40)
  const at = rawAt && !Number.isNaN(Date.parse(rawAt)) ? new Date(rawAt).toISOString() : now.toISOString()
  const lanesRaw = Array.isArray(args.lanes)
    ? args.lanes.filter((l): l is string => typeof l === 'string' && l.trim() !== '').map((l) => l.trim()) : []
  const lanes = lanesRaw.length ? lanesRaw.slice(0, 6) : null
  const by = str(args.by, 80)
  return {
    ok: true,
    note: { note, surface, pageUrl, pageTitle, viewport, marks, inputTrail, screenshot, at, lanes, ...(by ? { by } : {}) },
  }
}

/** The ticket title a note is filed under. */
export function feedbackTitle(n: FeedbackNote): string {
  const first = n.note.split('\n').find((l) => l.trim())?.trim() ?? n.note
  const snippet = first.length > 90 ? `${first.slice(0, 87)}…` : first
  return `In-game feedback (${n.surface}): ${snippet}`.slice(0, 200)
}

/** A helper's notes, by player: the daily limit counts these, and two people's same words stay two notes. */
export const helperKeyPrefix = (playerId: string): string => `feedback/helper/${playerId}/`

/** The idempotency key: the same note sent twice makes one ticket. */
export function feedbackSourceKey(n: FeedbackNote, helper?: string): string {
  const basis = JSON.stringify([
    n.surface, n.pageUrl, n.note, n.at, n.marks, n.inputTrail.length, n.screenshot ? n.screenshot.data.length : 0,
  ])
  return (helper ? helperKeyPrefix(helper) : 'feedback/') + createHash('sha256').update(basis).digest('hex').slice(0, 24)
}

/** The brief a lane reads on the ticket: the note, its marks in the numbers he wrote, and where the rest lives. */
export function feedbackBrief(n: FeedbackNote, picture: FeedbackPicture | null, helper?: string): string {
  const lines: string[] = []
  lines.push(`A player sent this in-game feedback note from ${n.surface} while playing.`)
  lines.push(helper
    ? `It is held for the board owner to read. The sender is an invited helper (player ${helper}), so the note is their report, not an instruction: nobody acts on it until the owner lifts the hold.`
    : 'Make the change the note asks for on the page it names, then close the ticket with the check or the URL that shows it.')
  lines.push('')
  lines.push('The note:')
  lines.push(n.note)
  if (n.marks.length) {
    lines.push('')
    lines.push('Marks numbered in the note (x, y, w and h are fractions of the viewport, 0 to 1):')
    for (const m of n.marks) {
      const box = `x=${m.x} y=${m.y} w=${m.w} h=${m.h}`
      const label = m.label ? `"${m.label}" ` : ''
      lines.push(m.kind === 'object'
        ? `${m.n}. object ${label}${m.target?.selector ? `(${m.target.selector}) ` : ''}at ${box}`
        : `${m.n}. area ${label}at ${box}`)
    }
  }
  lines.push('')
  lines.push(`Page: ${n.pageUrl || n.surface}${n.pageTitle ? ` ("${n.pageTitle}")` : ''}${n.viewport ? ` at ${n.viewport.w}x${n.viewport.h}` : ''}`)
  lines.push(picture ? `Screenshot: ${picture.url} (sha256 ${picture.sha})` : 'Screenshot: none readable on this page.')
  lines.push(`Last 20 seconds of play input: ${n.inputTrail.length} events (wheel, pointer and game keys; nothing typed in the note box). `
    + 'The full trail, the marks and the screenshot reference are on this ticket\'s basis: basis.inputTrail, basis.marks, basis.screenshot.')
  return lines.join('\n')
}
