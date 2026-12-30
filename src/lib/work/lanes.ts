import { NextRequest } from 'next/server'
import { givenToken, tokenMatches } from '@/lib/council/token'

/**
 * The lanes, in Wendell's order on the board (`wq-lanes`): Claude Teams, Freebuff, Codex, Zo. Slice 1 opens the first
 * two (`wq-two-lanes-first`); DeepAI Code opens as a third so its environment can pull from the same queue and be
 * measured beside the others. Each lane has its own token, so a leaked token reaches one lane: WORK_TOKEN_CLAUDE,
 * WORK_TOKEN_FREEBUFF, WORK_TOKEN_DEEPAI. Zo is the night crew: it opens as an explicit lane too (WORK_TOKEN_ZO), never in DEFAULT_LANES, and only
 * the closing ritual's lever (src/lib/close/lever.ts) puts tickets in it. Freebuff is its own lane (2026-12-02): it opens as an
 * explicit lane too, never in DEFAULT_LANES, and only its own environment pulls its tickets. FreeMilk is a lane on the same
 * terms (2026-12-30): a chat on his phone, attended, started only from that environment. COUNCIL_MENU_TOKEN (the council's own
 * sessions) may act in any lane but the attended ones, and push tickets.
 */
export const LANES = ['claude', 'freebuff', 'freemilk', 'deepai', 'zo', 'calrunian', 'chatgpt', 'claude-team', 'gemini'] as const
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
 * The FreeMilk lane (Wendell, 2026-12-30): a chat on his phone, with git and GitHub through the app, the Council Board's
 * MCP server and the shared browser, and no shell (council/docs/freemilk-lane.md). It is an attended pull lane like
 * Freebuff: always open, no heartbeat needed, and pulled only from FreeMilk itself. A ticket reaches it when its order
 * names it alone or someone steers it there, never by another lane's overflow.
 */
export const FREEMILK_LANE = 'freemilk'
/** Interactive ChatGPT sessions are explicit-only; never automatic overflow. */
export const CHATGPT_LANE = 'chatgpt'
/**
 * Wendell's Claude Team account, his backup to his own Claude usage (2026-12-15). Built like the ChatGPT lane: interactive
 * and pull-only, claimed only by an allowlisted OAuth principal (CLAUDE_TEAM_LANE_PLAYER_ID and
 * CLAUDE_TEAM_LANE_CLIENT_SHA256) through the claude_team_* tools, never by a token over /api/work/claim, and never by
 * overflow. It stays apart from the claude lane, which waits for the unattended worker: work reaches claude-team only
 * when a ticket's order names it or someone steers a ticket there.
 */
export const CLAUDE_TEAM_LANE = 'claude-team'
/**
 * The Gemini lane (Wendell, 2026-12-20, Gemini Council Board chat: "We want to keep it in this lane. What really unblocks
 * it is us being able to enroll ourselves as a grammatical lane"). Built like claude-team: interactive and pull-only,
 * claimed only by an allowlisted OAuth principal (GEMINI_LANE_PLAYER_ID and GEMINI_LANE_CLIENT_SHA256, with the
 * enrolled Google client as a built-in entry, see LANE_SPECS in chatgpt-lane.ts) through the gemini_* tools, never by
 * a token and never by overflow. Its claims are its own: a ChatGPT or Claude Team grant is no authority here.
 */
export const GEMINI_LANE = 'gemini'
/** Lanes worked by an open session rather than an unattended worker. Each has its own identity and claim tools. */
export const INTERACTIVE_LANES = [CHATGPT_LANE, CLAUDE_TEAM_LANE, GEMINI_LANE] as const
export type InteractiveLane = (typeof INTERACTIVE_LANES)[number]
export const isInteractiveLane = (v: unknown): v is InteractiveLane =>
  typeof v === 'string' && (INTERACTIVE_LANES as readonly string[]).includes(v)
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
/** Most live claims one lane holds at once.
A ninth claim waits for a worker to finish (Wendell, 2026-11-19: "4 workers at a time per lane"; raised to 8 on 2026-11-22 when he said yes to more parallel workers). */
export const LANE_WORKERS = 8

/**
 * The slot contract, in one sentence every tool description and refusal repeats (Wendell, 2026-12-24: "I'm certain we're
 * supposed to be able to increase the number of slots available. This isn't a fixed number", then "This isn't up for
 * interpretation harden the contract so you don't make that mistake again"). Until that day only chats holding no claim
 * added a slot, and a chat's session is made by its claim, so a lane with a floor of one never had a second slot.
 */
export const LANE_SLOT_RULE = 'Lane slots are not a fixed number: every chat that asks opens its own slot, beside the '
  + 'slots already claimed, until the lane reaches its ceiling (8 unless WORK_LANE_CEILINGS says otherwise).'

/** Freebuff starts with four slots; every lane grows with the chats that ask, up to the environment ceiling. */
export const DEFAULT_LANE_FLOORS: Partial<Record<Lane, number>> = { freebuff: 4 }

/**
 * A lane's kind. An automated lane is emptied by a standing worker that sends a heartbeat. An attended lane is a pull
 * lane a person opens from their phone: no always-on worker sends a heartbeat, so the lane is always open and the
 * heartbeat, fencing and capacity rules for automated lanes do not refuse its claims. Freebuff is attended
 * (Wendell, 2026-12-20: the Freebuff lane is pull-type, gated by his attention and phone access), and FreeMilk is
 * attended on the same terms: it is a chat on his phone, open only while he opens it.
 */
export type LaneKind = 'automated' | 'attended'
/** The lanes a person starts by hand. Freebuff and FreeMilk are attended; every other lane keeps its automated rules. */
export const ATTENDED_LANES: readonly Lane[] = [FREEBB_LANE, FREEMILK_LANE]
export function laneKind(lane: string): LaneKind {
  return (ATTENDED_LANES as readonly string[]).includes(lane) ? 'attended' : 'automated'
}
export function isAttendedLane(lane: string): boolean {
  return laneKind(lane) === 'attended'
}

function parseLaneNumbers(raw: string | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of (raw ?? '').split(',')) {
    const [name, value] = part.split('=').map(x => x.trim())
    const n = Number(value)
    if (isLane(name) && Number.isInteger(n) && n >= 1 && n <= 64) out[name] = n
  }
  return out
}

/** A lane's starting floor and declared ceiling. WORK_LANE_FLOORS and WORK_LANE_CEILINGS use `lane=number`. */
export function laneSlotPolicy(lane: string, env: Record<string, string | undefined> = process.env): { floor: number; ceiling: number } {
  if (!isLane(lane)) return { floor: 0, ceiling: 0 }
  const floor = parseLaneNumbers(env.WORK_LANE_FLOORS)[lane] ?? DEFAULT_LANE_FLOORS[lane] ?? 1
  const declaredCeiling = parseLaneNumbers(env.WORK_LANE_CEILINGS)[lane] ?? LANE_WORKERS
  return { floor, ceiling: Math.max(floor, declaredCeiling) }
}
/** The one number of live claims a lane may hold. work_begin and claimTicket both read it, so raising it raises both. */
export function laneCeiling(lane: string, env: Record<string, string | undefined> = process.env): number {
  return laneSlotPolicy(lane, env).ceiling || LANE_WORKERS
}
/** A dry lane's lamp comes back on by itself after this long, unless a worker or he lights it sooner. */
export const DRY_MS = 5 * 60 * 60 * 1000
/** The furthest out he can set the renewal gate by hand. Beyond this the gate is a guess, not a signal. */
export const MAX_DRY_MS = 7 * 24 * 60 * 60 * 1000

export function isLane(v: unknown): v is Lane {
  return typeof v === 'string' && (LANES as readonly string[]).includes(v)
}

/** WORK_TOKEN_<LANE>, with anything but a letter or digit as `_`, so `claude-team` reads WORK_TOKEN_CLAUDE_TEAM. */
export function laneTokenName(lane: Lane): string {
  return `WORK_TOKEN_${lane.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`
}

/** The lane whose WORK_TOKEN_<LANE> matches this bearer token, or null. Interactive lanes have no work token. */
export function laneForWorkToken(token: string | null, env: Record<string, string | undefined> = process.env): Lane | null {
  if (!token) return null
  for (const lane of LANES) {
    if (isInteractiveLane(lane)) continue
    const own = env[laneTokenName(lane)]
    if (own && tokenMatches(token, own)) return lane
  }
  return null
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
 * Why the legacy /api/work/claim route may not pull a ticket in this lane, or null when it may (Wendell, 2026-12-02).
 * The Freebuff lane keeps this fence on the legacy claim path: it is an attended pull lane whose work is started from a
 * signed-in chat or operator session through the work loop (work_begin), never through the legacy claim bypass. The
 * work-loop gate reads `isAttendedLane` itself and allows any signed-in caller there. Every other lane is unchanged.
 */
export function lanePullRefusal(lane: string, who: 'council' | 'lane'): string | null {
  if (lane === CHATGPT_LANE && who !== 'lane') return 'ChatGPT requires its own authenticated lane identity.'
  // No token is the Team account: a claim there is the claude_team_claim tool, signed in by OAuth as the allowlisted principal.
  if (lane === CLAUDE_TEAM_LANE) return 'The claude-team lane is claimed only through the claude_team_claim tool on the board\'s MCP server, '
    + 'by a session signed in to the allowlisted Claude Team identity. A token cannot pull its tickets.'
  if (lane === GEMINI_LANE) return 'The gemini lane is claimed only through the gemini_claim tool on the board\'s MCP server, '
    + 'by a session signed in to the allowlisted Gemini identity. A token cannot pull its tickets.'
  if (!isAttendedLane(lane) || who === 'lane') return null
  const name = lane === FREEMILK_LANE ? 'FreeMilk' : 'Freebuff'
  return `The ${lane} lane is pulled only from ${name} itself: its work can be done only while that environment `
    + `is open, so a council-token session cannot pull its tickets. Steer the ticket to another lane, or leave it for the `
    + `${name} environment.`
}

/** The ticket's lanes, cleaned: known lanes only, no repeats, never empty. */
export function cleanLanes(v: unknown): Lane[] {
  const out: Lane[] = []
  for (const l of Array.isArray(v) ? v : []) if (isLane(l) && !out.includes(l)) out.push(l)
  return out.length ? out : [...DEFAULT_LANES]
}

/**
 * Lanes a poster named on purpose (post_ticket / POST /api/work/tickets `lanes`). Unlike `cleanLanes`, nothing is
 * dropped or swapped in silence: an unknown lane name is refused with the names that exist, and an omitted or empty
 * list is "not explicit" so automatic routing may still apply (2026-12-08: Character Studio 006B asked for ["claude"]
 * and was placed in deepai by the ceiling overflow).
 */
export function parseExplicitLanes(v: unknown):
  { ok: true; lanes: Lane[]; explicit: boolean } | { ok: false; error: string } {
  if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) return { ok: true, lanes: [...DEFAULT_LANES], explicit: false }
  if (!Array.isArray(v)) return { ok: false, error: `lanes must be a list of lane names. Lanes that exist: ${LANES.join(', ')}.` }
  const bad = v.filter(l => !isLane(l))
  if (bad.length) return { ok: false, error: `Unknown lane ${bad.map(b => JSON.stringify(b)).join(', ')}. Lanes that exist: ${LANES.join(', ')}. Omit lanes for automatic routing.` }
  return { ok: true, lanes: cleanLanes(v), explicit: true }
}

/**
 * The first lane in the ticket's order whose lamp is lit, or undefined when every lamp is out. It used to return the
 * last lane whatever its lamp, which is how an exhausted lane received work (dispatch-admission-root-cause-001): a
 * ticket with no eligible route is now held with a reason instead of being placed in a dark lane.
 */
export function firstLitLane(lanes: string[], dry: Set<string>): string | undefined {
  return lanes.find(l => !dry.has(l))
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
  if (DESIGN.test(title) || rows.length) return 'design'
  return 'build'
}
/** Lanes a kind of ticket may not enter: DeepAI takes only plain builds. */
export const kindBars = (kind: TicketKind): string[] => (kind === 'build' ? [] : ['deepai'])

export type RouteReason = 'order' | 'ceiling'

/** Why a lane got the ticket: the next one in his order with room, or the ceiling picked the shortest deck. */
export interface Route {
  lane: string
  reason: RouteReason
}

/**
 * Where a new ticket goes. `DEFAULT_LANES` keeps its authority as the preference order; the ceiling decides
 * whether the next lane in that order gets a turn. A lane that is not named first still receives work once the
 * lanes ahead of it are full, so a maker no longer waits on a name being added to a constant.
 *
 * Zo stays out (spec FR-4): the closing lever keeps its monopoly, so zo can only receive a ticket whose order is
 * zo alone. The attended lanes stay out too (Freebuff, 2026-12-02; FreeMilk, 2026-12-30): they are worked only while
 * that environment is open, so work reaches them from no other lane's order, ceiling or overflow — only a steer into
 * them, or an order that names one alone.
 */
export function routeLane(
  lanes: string[], lit: Set<string>, depth: Record<string, number>, ceiling = DECK_CEILING, kind: TicketKind = 'build',
  explicit = false,
): Route | null {
  const barred = kindBars(kind)
  if (barred.length) {
    lanes = lanes.filter(l => !barred.includes(l))
    // A picture or design ticket that named only DeepAI goes to Claude, the lane with a browser and a face to look.
    if (!lanes.length) lanes = ['claude']
    lit = new Set([...lit].filter(l => !barred.includes(l)))
  }
  const solo = lanes.length === 1 && (lanes[0] === 'zo' || lanes[0] === CALRUNIAN_LANE || isAttendedLane(lanes[0]) || isInteractiveLane(lanes[0]))
  const order = solo ? lanes : lanes.filter(l => l !== 'zo' && !isAttendedLane(l) && !isInteractiveLane(l))
  if (!order.length) return null
  // A poster who named the lanes gets one of them: the ceiling overflow below is for automatic routing only. A full
  // named lane still takes the ticket (its deck is the poster's call); only a dark lamp sends it to the next named lane.
  if (explicit) {
    // claude-team and gemini are lanes he steers work to by name, so an order that names one ahead of other lanes keeps
    // it there (the chatgpt lane keeps its older rule: only an order naming it alone reaches it).
    const named = (solo ? order : lanes.filter(l => order.includes(l) || l === CLAUDE_TEAM_LANE || l === GEMINI_LANE)).find(l => lit.has(l))
    return named ? { lane: named, reason: 'order' } : null
  }
  const room = order.find(l => lit.has(l) && (depth[l] ?? 0) < ceiling)
  if (room) return { lane: room, reason: 'order' }
  // His words: when no lane in the order is under the ceiling, the lit lane with the smallest deck takes it.
  // That pool is every lane, not the order, which is how a maker outside DEFAULT_LANES receives work at all.
  const pool = solo ? order : [...new Set([...order, ...LANES])].filter(l =>
    order.includes(l) || (l !== 'zo' && l !== CALRUNIAN_LANE && !isAttendedLane(l) && !isInteractiveLane(l)))
  const open = pool.filter(l => lit.has(l))
  if (!open.length) return null
  const byDepth = [...open].sort((a, b) => (depth[a] ?? 0) - (depth[b] ?? 0) || pool.indexOf(a) - pool.indexOf(b))
  return { lane: byDepth[0], reason: 'ceiling' }
}
