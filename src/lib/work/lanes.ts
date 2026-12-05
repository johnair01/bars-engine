import { NextRequest } from 'next/server'
import { givenToken, tokenMatches } from '@/lib/council/token'

/**
 * The lanes, in Wendell's order on the board (`wq-lanes`): Claude Teams, Freebuff, Codex, Zo. Slice 1 opens the first
 * two (`wq-two-lanes-first`); DeepAI Code opens as a third so its environment can pull from the same queue and be
 * measured beside the others. Each lane has its own token, so a leaked token reaches one lane: WORK_TOKEN_CLAUDE,
 * WORK_TOKEN_FREEBUFF, WORK_TOKEN_DEEPAI. Zo is the night crew: it opens as an explicit lane too (WORK_TOKEN_ZO), never in DEFAULT_LANES, and only
 * the closing ritual's lever (src/lib/close/lever.ts) puts tickets in it. Freebuff is its own lane (2026-12-02): it opens as an
 * explicit lane too, never in DEFAULT_LANES, and only its own environment pulls its tickets. COUNCIL_MENU_TOKEN (the council's own
 * sessions) may act in any lane but Freebuff, and push tickets.
 */
export const LANES = ['claude', 'freebuff', 'deepai', 'zo', 'calrunian'] as const
export type Lane = (typeof LANES)[number]
/**
 * The Calrunian lane (Wendell, 2026-11-21): the always-on box's local-model workers pull from it. It has no token of
 * its own, so the council token acts in it (laneCaller already lets COUNCIL_MENU_TOKEN act in any lane), and the same
 * token pushes the tickets the lane generates for itself (POST /api/work/tickets with lanes ["calrunian"]). It opens
 * steered only: a ticket reaches it when its order names it, never as overflow from the other lanes.
 */
export const CALRUNIAN_LANE = 'calrunian'
/**
 * The Freebuff lane is worked only while Freebuff is open (Wendell, 2026-12-02: "we should pull tickets away from
 * freebuff. That can only be worked when freebuff is open (like this lane) so we should only pull things to that lane
 * FROM that environment and it should release them if they go dormant for more than 4 hours"). So it is pulled by its own
 * environment alone (`lanePullRefusal`) and never by preference or overflow (`routeLane`), and a claim there is a four-hour
 * lease (`FREEBB_LEASE_MS`). What it does not pull waits for it rather than being taken by a lane that cannot work it.
 */
export const FREEBB_LANE = 'freebuff'
/**
 * Where his answers go by themselves (`wq-who-routes`): Claude first, then the shortest deck under the ceiling. Freebuff
 * left this order on 2026-12-02 with the paragraph above: work can only be done there while Freebuff is open, so a save
 * from another environment never makes work for it. DeepAI is deliberately not here either. It opens as an explicit lane
 * (a ticket naming it, or a claim from it) so its throughput and quality can be measured before it carries work he did
 * not route to it himself.
 */
export const DEFAULT_LANES: Lane[] = ['claude']
/**
 * A claim holds a ticket this long; heartbeat extends it, and a lapsed lease returns the ticket to ready. Six hours
 * is the time a worker really takes on a ticket: at two hours a ticket under work lapsed and was claimed and announced
 * again (2026-11-18: 37 tickets went round 18 to 30 times).
 */
export const LEASE_MS = 6 * 60 * 60 * 1000
/**
 * A Freebuff claim holds its ticket four hours, not six: a worker there that goes quiet gives the ticket back, so the
 * environment being open only part of the day cannot keep work it is not doing (2026-12-02, the four hours above). The
 * tickets it let lapse are the ones the 2026-11-17 waker took and could not act on.
 */
export const FREEBB_LEASE_MS = 4 * 60 * 60 * 1000
/** How long a claim in this lane holds its ticket: four hours in Freebuff, the six-hour lease in every other lane. */
export function leaseMs(lane: string): number {
  return lane === FREEBB_LANE ? FREEBB_LEASE_MS : LEASE_MS
}
/**
 * A claim counts against the lane's worker cap only this long after its last touch (claim or heartbeat). The lease
 * still holds the ticket for LEASE_MS, so nobody else takes it, but a worker that shipped its pull request and never
 * called `done` stops filling a slot after three hours. Found 2026-11-20: four finished tickets held the Claude lane
 * full for hours while fifteen answered looks waited.
 */
export const CAP_LIVE_MS = 3 * 60 * 60 * 1000
/** Most live claims one lane holds at once. A ninth claim waits for a worker to finish (Wendell, 2026-11-19: "4 workers at a time per lane"; raised to 8 on 2026-11-22 when he said yes to more parallel workers). */
export const LANE_WORKERS = 8
/** A dry lane's lamp comes back on by itself after this long, unless a worker or he lights it sooner. */
export const DRY_MS = 5 * 60 * 60 * 1000
/** The furthest out he can set the renewal gate by hand. Beyond this the gate is a guess, not a signal. */
export const MAX_DRY_MS = 7 * 24 * 60 * 60 * 1000

export function isLane(v: unknown): v is Lane {
  return typeof v === 'string' && (LANES as readonly string[]).includes(v)
}

export function laneTokenName(lane: Lane): string {
  return `WORK_TOKEN_${lane.toUpperCase()}`
}

/** 'council' when the council token was given, 'lane' when the lane's own token was, else null. */
export function laneCaller(req: NextRequest, lane: Lane): 'council' | 'lane' | null {
  const given = givenToken(req)
  const council = process.env.COUNCIL_MENU_TOKEN
  if (council && tokenMatches(given, council)) return 'council'
  const own = process.env[laneTokenName(lane)]
  if (own && tokenMatches(given, own)) return 'lane'
  return null
}

export function councilCaller(req: NextRequest): boolean {
  const council = process.env.COUNCIL_MENU_TOKEN
  return !!council && tokenMatches(givenToken(req), council)
}

/**
 * Why a session may not pull a ticket in this lane, or null when it may (Wendell, 2026-12-02). Only Freebuff is fenced:
 * its work can be done only while that environment is open, so only its own token pulls it (`who` 'lane', the token
 * WORK_TOKEN_FREEBUFF). The council token reaches every other lane; a session holding it that took a Freebuff ticket would
 * leave the work unworked behind it, which is what the 2026-11-17 waker did with tickets it could not act on. Steering the
 * ticket to another lane is the way out, or the Freebuff environment pulls it itself.
 */
export function lanePullRefusal(lane: string, who: 'council' | 'lane'): string | null {
  if (lane !== FREEBB_LANE || who === 'lane') return null
  return `The ${FREEBB_LANE} lane is pulled only from Freebuff itself: its work can be done only while that environment `
    + 'is open, so a council-token session cannot pull its tickets. Steer the ticket to another lane, or leave it for the '
    + 'Freebuff environment.'
}

/** The ticket's lanes, cleaned: known lanes only, no repeats, never empty. */
export function cleanLanes(v: unknown): Lane[] {
  const out: Lane[] = []
  for (const l of Array.isArray(v) ? v : []) if (isLane(l) && !out.includes(l)) out.push(l)
  return out.length ? out : [...DEFAULT_LANES]
}

/** The first lane in the ticket's order whose lamp is lit, or the last one when every lamp is out. */
export function firstLitLane(lanes: string[], dry: Set<string>): string {
  return lanes.find(l => !dry.has(l)) ?? lanes[lanes.length - 1]
}

/**
 * A lane holding this many open tickets (ready plus claimed) takes no new work while a lane behind it
 * has room. Counting both states is the point: a lane with 3 ready and 40 claimed is full, not idle.
 * Set by his ruling of 2026-11-18 (option A: the ceiling yields his order, and the ceiling is 20).
 */
export const DECK_CEILING = 20

/**
 * Work DeepAI Code cannot do. 2026-11-21: its lane failed 43 of 48 tickets, 40 of them "lane timed out after 2700s":
 * picture builds (a robe tuck, a colour band, a skirt, a run gait) need a render and a look, and a design question
 * needs a face's judgment, so neither belongs in a build lane that has no browser and no GPU. Both go to Claude.
 */
export type TicketKind = 'picture' | 'design' | 'build'
const PICTURE = /\b(robe|skirt|hem|tuck|regalia|garment|cloth|drape|gait|rig(ging)?|retarget|animation|animate|mocap|shader|texture|render|stills?|film|look row|picture|screenshot|magenta|band|mesh|glb|blender|cultivation figure|walk cycle)\b/i
const DESIGN = /\b(fate[- ]clearing|design question|which (option|face)|decide|ruling|ontology|mechanic|should we|six[- ]face pass|council read|intake)\b/i
/**
 * Audit and review work reads as design too (2026-12-03, lane-routing-semantics): "Worlding Review 001 — Pipeline
 * Inheritance" asked for a design audit, matched no keyword above, and was routed into DeepAI as a build. Only the title is
 * read for these words, so a build brief that mentions a review in passing stays a build.
 */
const REVIEW_TITLE = /\b(review|audit|spec kit|design)\b/i
/**
 * A board answer's ticket is titled with the question Wendell answered ("Ship the farm: seed parcels on the post...",
 * "Is this the pearl and rings you meant?"), so the keyword tests above never fire on it. Found 2026-11-23: six such
 * tickets (farm-parcel-on-post-look-2, cd-intake-art-1, bar-two-sides-sheet-look-2, ch1-open-date-1...) read as
 * 'build', and once Claude and Freebuff were at the ceiling the overflow pool sent them to DeepAI. The row ids are the
 * reliable signal: a `-look-N` row is a look, so a picture; any other answered row is a question for a face or for him.
 */
const LOOK_ROW = /-look-\d+$/i
export function ticketKind(title: string, brief = '', rows: string[] = []): TicketKind {
  if (rows.some(r => LOOK_ROW.test(r))) return 'picture'
  const text = `${title}\n${brief}`
  if (PICTURE.test(title) || (PICTURE.test(text) && /\b(look|render|picture|still|film|screenshot)\b/i.test(text))) return 'picture'
  if (DESIGN.test(title) || REVIEW_TITLE.test(title) || rows.length) return 'design'
  return 'build'
}
/** Lanes a kind of ticket may not enter: DeepAI takes only plain builds. */
export const kindBars = (kind: TicketKind): string[] => (kind === 'build' ? [] : ['deepai'])

export const TICKET_KINDS: readonly TicketKind[] = ['design', 'picture', 'build']
export function isTicketKind(v: unknown): v is TicketKind {
  return typeof v === 'string' && (TICKET_KINDS as readonly string[]).includes(v)
}

/**
 * How a ticket's lanes are read (lane-routing-semantics, 2026-12-03). 'prefer' is the old meaning and stays the default:
 * the lanes are an order of preference, and when every one is dry or at the ceiling the ticket overflows to the lit lane
 * with the shortest deck. 'require' means only those lanes: a full or dry required lane keeps the ticket ready in its
 * own deck, where it waits for a slot or the lamp, and it never overflows, is never handed on by a dry lane to a lane it
 * did not name, and never falls back to a lane outside the list.
 */
export type LaneMode = 'prefer' | 'require'
export const LANE_MODES: readonly LaneMode[] = ['prefer', 'require']

export type RouteReason =
  | 'order'          // prefer: the first lane in the order that is lit and under the ceiling
  | 'ceiling'        // prefer: every lane in the order was dry or full; the lit lane with the shortest deck took it
  | 'fallback'       // prefer: no lane was lit at all; the last lit-or-last lane of the order holds it until a lamp
  | 'required'       // require: the first required lane that is lit and under the ceiling
  | 'required-full'  // require: every lit required lane is at the ceiling; it waits ready in the first lit one
  | 'required-dry'   // require: every required lane's lamp is out; it waits ready in the first one for the lamp

/** Why a lane got the ticket: the next one in his order with room, or the ceiling picked the shortest deck. */
export interface Route {
  lane: string
  reason: RouteReason
}

/** What a ticket asked for and what it got, kept on basis.route and returned by the API and the MCP tools. */
export interface RouteRecord {
  requested: string[]
  mode: LaneMode
  kind: TicketKind
  kindSource: 'explicit' | 'inferred'
  effective: string
  reason: RouteReason | 'steered'
  at: string
}

/** basis.route as it was stored, or null for a ticket made before routes were recorded. */
export function storedRoute(basis: unknown): RouteRecord | null {
  const r = (basis as { route?: unknown } | null)?.route as Partial<RouteRecord> | undefined
  return r && typeof r === 'object' && typeof r.effective === 'string' ? (r as RouteRecord) : null
}

/** The ticket's kind: the one stored on its route, else inferred from title, brief and rows as before. */
export function kindOf(t: { title: string; brief: string; basis: unknown }): TicketKind {
  const r = storedRoute(t.basis)
  if (r && isTicketKind(r.kind)) return r.kind
  return ticketKind(t.title, t.brief, ((t.basis as { rows?: string[] } | null)?.rows) ?? [])
}

/** Lanes that only receive a ticket when they are the whole order: the closing lever's, the box's and Freebuff's. */
const SOLO_ONLY = ['zo', CALRUNIAN_LANE, FREEBB_LANE]

/**
 * Check a ticket's routing request before anything is written. Unknown lanes, an unknown mode or kind, and a required
 * list that leaves nothing the kind may enter are refused with a reason; nothing is quietly replaced by Claude. With no
 * mode and no kind the answer is exactly the old behaviour (preferred lanes, inferred kind, a barred-only list sent to
 * Claude).
 */
export function checkRouteRequest(input: { lanes?: unknown; laneMode?: unknown; kind?: unknown },
  title: string, brief: string, rows: string[] = []):
  { ok: true; lanes: Lane[]; mode: LaneMode; kind: TicketKind; kindSource: 'explicit' | 'inferred' } | { ok: false; error: string } {
  const mode = input.laneMode ?? 'prefer'
  if (!LANE_MODES.includes(mode as LaneMode)) return { ok: false, error: `laneMode must be one of ${LANE_MODES.join(', ')}` }
  if (input.kind != null && input.kind !== '' && !isTicketKind(input.kind))
    return { ok: false, error: `kind must be one of ${TICKET_KINDS.join(', ')}` }
  // Preferred lanes keep the old leniency (an unknown name is dropped, an empty list means DEFAULT_LANES), so an existing
  // client that names a lane this server lacks still gets its ticket. A required list is read strictly.
  if (mode === 'require') {
    if (!Array.isArray(input.lanes)) return { ok: false, error: 'laneMode require needs lanes: the lanes the ticket must stay in' }
    const unknown = input.lanes.filter(l => !isLane(l))
    if (unknown.length) return { ok: false, error: `unknown lane ${JSON.stringify(unknown[0])}: lanes are ${LANES.join(', ')}` }
  }
  const explicit = isTicketKind(input.kind)
  const kind = explicit ? (input.kind as TicketKind) : ticketKind(title, brief, rows)
  let lanes = cleanLanes(input.lanes)
  if (mode === 'require') {
    if (!(input.lanes as unknown[]).length) return { ok: false, error: 'laneMode require needs lanes: the lanes the ticket must stay in' }
    const barred = kindBars(kind)
    const kept = lanes.filter(l => !barred.includes(l))
    if (!kept.length) return { ok: false, error: `a ${kind} ticket may not enter ${lanes.join(', ')}; require a lane it may enter` }
    if (kept.length > 1 && kept.some(l => SOLO_ONLY.includes(l)))
      return { ok: false, error: `${kept.filter(l => SOLO_ONLY.includes(l)).join(', ')} may only be required alone` }
    lanes = kept
  }
  return { ok: true, lanes, mode: mode as LaneMode, kind, kindSource: explicit ? 'explicit' : 'inferred' }
}

/**
 * Where a new ticket goes. `DEFAULT_LANES` keeps its authority as the preference order; the ceiling decides
 * whether the next lane in that order gets a turn. A lane that is not named first still receives work once the
 * lanes ahead of it are full, so a maker no longer waits on a name being added to a constant.
 *
 * Zo stays out (spec FR-4): the closing lever keeps its monopoly, so zo can only receive a ticket whose order is
 * zo alone. Freebuff stays out too (2026-12-02): it is worked only while that environment is open, so work reaches
 * it from no other lane's order, ceiling or overflow — only a steer into it, or an order that names it alone.
 */
export function routeLane(
  lanes: string[], lit: Set<string>, depth: Record<string, number>, ceiling = DECK_CEILING, kind: TicketKind = 'build',
  mode: LaneMode = 'prefer',
): Route | null {
  const barred = kindBars(kind)
  if (mode === 'require') {
    // Required lanes: never overflow, never a lane outside the list, never a barred lane (checkRouteRequest refuses a
    // list that leaves none). A full or dry lane keeps the ticket ready in its deck; the reason says which.
    const order = lanes.filter(l => !barred.includes(l))
    if (!order.length) return null
    const room = order.find(l => lit.has(l) && (depth[l] ?? 0) < ceiling)
    if (room) return { lane: room, reason: 'required' }
    const litFull = order.find(l => lit.has(l))
    if (litFull) return { lane: litFull, reason: 'required-full' }
    return { lane: order[0], reason: 'required-dry' }
  }
  if (barred.length) {
    lanes = lanes.filter(l => !barred.includes(l))
    // A picture or design ticket that named only DeepAI goes to Claude, the lane with a browser and a face to look.
    if (!lanes.length) lanes = ['claude']
    lit = new Set([...lit].filter(l => !barred.includes(l)))
  }
  const solo = lanes.length === 1 && (lanes[0] === 'zo' || lanes[0] === CALRUNIAN_LANE || lanes[0] === FREEBB_LANE)
  const order = solo ? lanes : lanes.filter(l => l !== 'zo' && l !== FREEBB_LANE)
  if (!order.length) return null
  const room = order.find(l => lit.has(l) && (depth[l] ?? 0) < ceiling)
  if (room) return { lane: room, reason: 'order' }
  // His words: when no lane in the order is under the ceiling, the lit lane with the smallest deck takes it.
  // That pool is every lane, not the order, which is how a maker outside DEFAULT_LANES receives work at all.
  const pool = solo ? order : [...new Set([...order, ...LANES])].filter(l =>
    order.includes(l) || (l !== 'zo' && l !== CALRUNIAN_LANE && l !== FREEBB_LANE))
  const open = pool.filter(l => lit.has(l))
  if (!open.length) return null
  const byDepth = [...open].sort((a, b) => (depth[a] ?? 0) - (depth[b] ?? 0) || pool.indexOf(a) - pool.indexOf(b))
  return { lane: byDepth[0], reason: 'ceiling' }
}

/** Hours a ready ticket has waited since it was made, and whether that crosses the 24-hour line that raises a flag to Wendell
 *  (lane-routing-readings-q-1, 2026-12-05). Only a ready ticket waits. */
export const WAIT_FLAG_HOURS = 24
export function waitAge(t: { state: string; createdAt: Date | string }, now = new Date()): { hours: number; flagged: boolean } | null {
  if (t.state !== 'ready') return null
  const hours = Math.max(0, (now.getTime() - new Date(t.createdAt).getTime()) / 3_600_000)
  return { hours: Math.round(hours * 10) / 10, flagged: hours >= WAIT_FLAG_HOURS }
}
