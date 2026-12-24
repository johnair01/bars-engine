/**
 * The look card that Claude draws beside the chat (MCP Apps), as plain data: what the card shows and what each of its
 * buttons saves. No database here, so the tests read it directly.
 *
 * The card is the Council Board's own look card moved into Claude (six-faces-council docs/specs/council-board-v2.md
 * section 1; council/aesthetic-contract.md rules 4, 5, 6 and 8). Each move saves `questions/<id>` the way the board's
 * draw table does (board/template.html `drAnswer`), so his answer from Claude is the same document as his answer from
 * the board, and the same ticket follows it:
 *   Claude Takes It: the recommended option, no note (dispatch-lever).
 *   Steer: another option and/or his note (steer-helm).
 *   Compost: why it stalled, what to keep, his note (compost-hatch).
 *
 * Since his answer B on card-logic-seals-q-1 (2026-12-23) a card's buttons come from the move list in card-moves.ts, a
 * front set per kind of card. The first two of the three seals above are what the chat form (ask_look) still sends.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { isLane } from '@/lib/work/lanes'
import {
  BASIC_MOVES, EXITS, LANE_CHOICES, UNMATCHED, cardKindOf, cardMove, cleanCampaign, movesFor, type BasicMove, type CardKind, type CardMove,
} from './card-moves'
export { BASIC_MOVES, type BasicMove } from './card-moves'

export const LOOK_CARD_URI = 'ui://council-board/look-card.html'
export const BOARD_ORIGIN = 'https://bars-engine.vercel.app'

/** A face's rim, as the board draws it (`CD_TRIM` in six-faces-council board/template.html). */
export const FACE_TRIM: Record<string, string> = {
  shaman: '#d6408a', architect: '#e8873a', challenger: '#c8323a', regent: '#e0a22a', diplomat: '#3f9e5c', sage: '#2f9e9e',
}
export const FACE_NAME: Record<string, string> = {
  shaman: 'Shaman', architect: 'Architect', challenger: 'Challenger', regent: 'Regent', diplomat: 'Diplomat', sage: 'Sage',
}
/** Spec section 5's fixed stall reasons, with the board's words (`CD_STALLS`). */
export const STALLS: [string, string][] = [
  ['missing_context', 'Missing context'], ['wrong_mechanic', 'Wrong mechanic'], ['lost_charge', 'Lost charge'],
  ['superseded', 'Superseded by another project'], ['too_big', 'Too big for one card'],
  ['blocked_outside', 'Blocked by something outside the work'],
]
/** What is worth keeping from a composted look (`DR_KEEP`). */
export const KEEP: [string, string][] = [['idea', 'The idea'], ['research', 'The research'], ['look', 'The look'], ['nothing', 'Nothing']]
export const MOVES = ['claude_takes_it', 'steer', 'compost'] as const
export type Move = (typeof MOVES)[number]

type Opt = { v?: unknown; label?: unknown; c?: unknown; then?: unknown }
export type LookRow = Record<string, unknown>
export interface Answered { choice?: string; label?: string; steer?: string; savedAt?: string; deferred?: boolean }

export interface LookOption { v: string; label: string; detail: string; recommended: boolean }
export interface LookView {
  id: string
  title: string
  why: string
  ask: string
  whyYou: string
  still: string
  href: string
  face: string
  faceName: string
  trim: string
  deck: string
  options: LookOption[]
  recommended: string
  compost: string
  max: number
  stalls: { v: string; label: string }[]
  keep: { v: string; label: string }[]
  answered: Answered | null
  /** The basic move this decision is worked in (Wendell, 2026-12-19: "Every decision should itself route to one of the basic moves"). */
  basicMove: BasicMove
  /** What the card asks of him, which picks its front buttons (card-moves.ts). */
  cardKind: CardKind
  front: CardMove[]
  more: CardMove[]
  exits: CardMove[]
  lanes: { v: string; label: string }[]
  /** The campaign the row names, which fills the campaign slot. '' when it names none. */
  campaign: string
  /** True when he pressed Not now: the card is parked, and can still be answered. */
  parked: boolean
}

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
/** "A. Yes, the doors work (recommended)" reads as "Yes, the doors work". */
export const plainLabel = (l: unknown) =>
  s(l).replace(/\s*\(recommended\)\s*/i, '').replace(/^[A-Z]\.\s*/, '').replace(/^Claude takes it:\s*/i, '').trim()

/** Is this row a look? The same test as the board's picture gate (src/lib/board/session-write.ts `isLook`). */
export const rowIsLook = (id: string, row: LookRow | null) =>
  !!row && row.kind === 'questions' && (row.look === true || /-look-\d+$/.test(id))

/** A board picture link made whole: a row may carry `/board/stills/...`, which the card's sandbox cannot resolve. */
export function wholeUrl(u: unknown): string {
  const v = s(u)
  if (!v) return ''
  if (v.startsWith('/')) return BOARD_ORIGIN + v
  return /^https:\/\//.test(v) || /^data:image\//.test(v) ? v : ''
}

/** The five basic moves of the game loop, in order, with the words a card shows. */
export const BASIC_MOVE_NAME: Record<BasicMove, string> = {
  wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up',
}
/** What working the card in that move means, as the card says it. */
export const BASIC_MOVE_LINE: Record<BasicMove, string> = {
  wakeUp: 'Learn what is true before you choose',
  openUp: 'Choose among the ways',
  cleanUp: 'Clear what is in the way',
  growUp: 'Grow a capacity the work needs',
  showUp: 'Look, then act on what you see',
}

/**
 * The basic move a decision routes to. A row that names its move (`move` or `moveType`) keeps it. Otherwise a look is
 * Show Up (he looks and acts), a blocker is Clean Up, a research ask is Wake Up, a capacity or tool is Grow Up, and any
 * other choice among ways is Open Up. A stand-in until the board's move rules (NPG-15, move-rules.ts) are on main.
 */
export function routeMove(id: string, row: LookRow | null): BasicMove {
  const named = s(row?.move) || s(row?.moveType)
  if ((BASIC_MOVES as readonly string[]).includes(named)) return named as BasicMove
  if (rowIsLook(id, row)) return 'showUp'
  const words = `${id} ${s(row?.title)} ${s(row?.q)} ${s(row?.why)}`.toLowerCase()
  if (/\b(block(ed|er|s)?|stall(ed|s)?|stuck|unblock|cause|broken|fix(ed)?|correct(ed)?|fail(ed|s|ure)?)\b/.test(words)) return 'cleanUp'
  if (/\b(research|wake[- ]?up|learn|study|find out|investigate|audit)\b/.test(words)) return 'wakeUp'
  if (/\b(capacity|tool(s|ing)?|skill|grow[- ]?up|train(ing)?|infrastructure|pipeline)\b/.test(words)) return 'growUp'
  return 'openUp'
}

/** A deck name read from a list id: `calrunian-dojo` reads as "Calrunian Dojo". */
export const deckName = (list: unknown) =>
  s(list).split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')

export function lookView(id: string, row: LookRow, answered: Answered | null): LookView {
  const opts = (Array.isArray(row.options) ? row.options : []) as Opt[]
  const recV = s(row.recommended) || s(opts.find((o) => /recommended/i.test(s(o.label)))?.v) || s(opts[0]?.v)
  const compost = s(opts.find((o) => /compost/i.test(s(o.label)))?.v)
  const faces = Array.isArray(row.faces) ? row.faces.map(s) : [s(row.faces)]
  const face = faces.find((f) => FACE_TRIM[f]) || 'sage'
  const max = Number(row.max)
  const cardKind = cardKindOf(row.cardKind, rowIsLook(id, row))
  return {
    id,
    title: s(row.lookTitle) || s(row.title),
    why: s(row.why),
    ask: s(row.q),
    whyYou: s(row.why_you),
    still: wholeUrl(row.still),
    href: wholeUrl(row.href),
    face,
    faceName: FACE_NAME[face],
    trim: FACE_TRIM[face],
    deck: deckName(row.list) || 'Council Board',
    options: opts.filter((o) => s(o.v)).map((o) => ({
      v: s(o.v), label: plainLabel(o.label) || s(o.v), detail: s(o.c), recommended: s(o.v) === recV,
    })),
    recommended: recV,
    compost,
    max: Number.isInteger(max) && max > 1 ? max : 1,
    stalls: STALLS.map(([v, label]) => ({ v, label })),
    keep: KEEP.map(([v, label]) => ({ v, label })),
    answered: answered?.deferred && !answered.choice && !answered.steer ? null : answered,
    basicMove: routeMove(id, row),
    cardKind,
    ...movesFor(cardKind),
    exits: [...EXITS],
    lanes: LANE_CHOICES,
    campaign: cleanCampaign(row.campaign),
    parked: !!answered?.deferred && !answered.choice && !answered.steer,
  }
}

/** What a seal press sends. `choice` is an option's v; `keep` holds KEEP values. */
export interface MoveInput { move?: unknown; choice?: unknown; choices?: unknown; note?: unknown; stall?: unknown; keep?: unknown; lane?: unknown; campaign?: unknown }

/**
 * The `questions/<id>` document one move saves, or the sentence that refuses it. The shapes match the board's
 * `drAnswer` calls, so the ticket and the ready-drafts step read it as they read a board answer. `via` names where he
 * pressed it, so the record can tell Claude's card from the board.
 */
export function answerBody(view: LookView, input: MoveInput, via: string, now = new Date()):
  { body: Record<string, unknown> } | { error: string } {
  const move = s(input.move) as Move
  if (move !== 'compost' && (cardMove(move) || (move as string) === UNMATCHED)) return moveBody(view, move, input, via, now)
  if (!MOVES.includes(move)) return { error: 'move is one from the card move list, or claude_takes_it, steer or compost' }
  const note = s(input.note).slice(0, 2000)
  const known = new Set(view.options.map((o) => o.v))
  const labelOf = (v: string) => view.options.find((o) => o.v === v)?.label ?? v
  const base = { savedAt: now.toISOString(), via }
  if (move === 'claude_takes_it') {
    if (!view.recommended) return { error: `${view.id} names no recommended option, so Claude Takes It has nothing to take` }
    return { body: { choice: view.recommended, steer: '', ...base } }
  }
  if (move === 'steer') {
    const many = Array.isArray(input.choices) ? input.choices.map(s).filter(Boolean) : []
    const choices = view.max > 1 ? many.slice(0, view.max) : []
    const choice = s(input.choice) || choices[0] || ''
    for (const c of [choice, ...choices].filter(Boolean))
      if (!known.has(c)) return { error: `${c} is not one of this look's options` }
    if (!choice && !note) return { error: 'Steer needs a way picked or a note' }
    const steer = note || `Steer: ${(choices.length ? choices : [choice]).map(labelOf).join('; ')}.`
    return { body: { choice, steer, ...(choices.length ? { choices } : {}), ...base } }
  }
  const stall = STALLS.find(([v]) => v === s(input.stall))
  if (!stall) return { error: 'Compost needs why it stalled: one of ' + STALLS.map(([v]) => v).join(', ') }
  const keep = (Array.isArray(input.keep) ? input.keep.map(s) : [])
    .map((v) => KEEP.find(([k]) => k === v)?.[1]).filter((v): v is string => !!v)
  const steer = `Compost. Stalled: ${stall[1]}.` + (keep.length ? ` Keep: ${keep.join(', ').toLowerCase()}.` : '')
    + (note ? ` Note: ${note}` : '')
  return { body: { choice: view.compost, steer, cardMove: 'compost', ...(note ? { note } : {}), ...base } }
}

/** The document a button from the move list saves. MOVES_PANEL_JS `body` writes the same one for the phone page. */
function moveBody(view: LookView, id: string, input: MoveInput, via: string, now: Date): { body: Record<string, unknown> } | { error: string } {
  const move = cardMove(id)
  const note = s(input.note).slice(0, 2000)
  const lane = s(input.lane)
  if (lane && !isLane(lane)) return { error: `${lane} is not a lane` }
  if ((!move || move.needsNote) && !note) return { error: `${move?.label ?? 'A note'} needs a few words from him` }
  const campaign = cleanCampaign(input.campaign)
  const base = { savedAt: now.toISOString(), via }
  const kept = { cardMove: id, ...(note ? { note } : {}) }
  if (id === 'not-now') return { body: { choice: '', steer: '', ...kept, deferred: true, ...base } }
  const many = Array.isArray(input.choices) ? input.choices.map(s).filter(Boolean).slice(0, view.max) : []
  const choice = move?.takesWay ? s(input.choice) || many[0] || '' : ''
  for (const c of move?.takesWay ? [choice, ...many].filter(Boolean) : [])
    if (!view.options.some((o) => o.v === c)) return { error: `${c} is not one of this look's options` }
  if (move?.takesWay && view.options.length && !choice) return { error: `${move.label} needs one of the card's answers picked` }
  const steer = !move ? note : note ? `${move.label}: ${note}` : move.takesWay && choice ? '' : `${move.label}.`
  return { body: { choice, steer, ...kept, ...(move?.takesWay && many.length ? { choices: many } : {}),
    ...(lane ? { lane } : {}), ...(campaign ? { campaign } : {}), ...base } }
}

/** The line a tool answers once a move saved, in plain words. */
export function savedLine(view: LookView, body: Record<string, unknown>): string {
  const choice = s(body.choice)
  const label = view.options.find((o) => o.v === choice)?.label ?? ''
  const steer = s(body.steer)
  if (steer.startsWith('Compost.')) return `Wendell composted ${view.id}. ${steer}`
  if (body.deferred === true) return `Wendell parked ${view.id} for now${s(body.note) ? `: "${s(body.note)}"` : ''}. It stays on the board.`
  const lane = view.lanes.find((l) => l.v === body.lane)?.label
  const sentTo = [lane && `to ${lane}`, s(body.campaign) && `in the campaign ${s(body.campaign)}`].filter(Boolean).join(', ')
  const pressed = cardMove(body.cardMove)
  if (pressed) return `Wendell pressed "${pressed.label}" on ${view.id}${label ? `, answering: ${label}` : ''}`
    + `${s(body.note) ? `, with the note: "${s(body.note)}"` : ''}${sentTo ? `, sent ${sentTo}` : ''}.`
  return `Wendell answered: ${label || 'Steer only'}${steer ? `, with the note: "${steer}"` : ''}.`
}

// ── Elicitation (MCP 2026-07-28, multi round-trip requests) ─────────────────────────────────────────────────────────

export interface ElicitModes { form: boolean; url: boolean }

/**
 * Which elicitation modes the client said it takes on this request. The 2026-07-28 protocol carries the client's
 * capabilities on every request in `_meta`, and a server may not infer them from an earlier one. An empty
 * `elicitation: {}` means form mode only, as it did in 2025-11-25.
 */
export function elicitModes(params: Record<string, unknown>): ElicitModes {
  const meta = params._meta && typeof params._meta === 'object' ? params._meta as Record<string, unknown> : {}
  const caps = meta['io.modelcontextprotocol/clientCapabilities']
  const e = caps && typeof caps === 'object' ? (caps as Record<string, unknown>).elicitation : undefined
  if (!e || typeof e !== 'object') return { form: false, url: false }
  const keys = Object.keys(e)
  return { form: keys.length === 0 || 'form' in e, url: 'url' in e }
}

/** The client's answers to an earlier input_required result, keyed as the server asked. */
export function inputResponses(params: Record<string, unknown>): Record<string, { action?: string; content?: Record<string, unknown> }> {
  const r = params.inputResponses
  return r && typeof r === 'object' && !Array.isArray(r) ? r as never : {}
}

const STATE_TTL_MS = 30 * 60 * 1000
const b64 = (v: string) => Buffer.from(v, 'utf8').toString('base64url')

/**
 * The opaque `requestState` the client echoes back. It decides what gets saved or removed, so the spec asks for its
 * integrity: an HMAC under the council key, bound to the tool, the target and a 30-minute expiry.
 */
export function signState(payload: Record<string, unknown>, secret: string, now = Date.now(), ttl = STATE_TTL_MS): string {
  const body = b64(JSON.stringify({ ...payload, exp: now + ttl }))
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}

export function readState(state: unknown, secret: string, now = Date.now()): Record<string, unknown> | null {
  if (typeof state !== 'string' || !state.includes('.')) return null
  const [body, mac] = state.split('.', 2)
  const want = createHmac('sha256', secret).update(body).digest()
  let got: Buffer
  try { got = Buffer.from(mac, 'base64url') } catch { return null }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>
    return typeof data.exp === 'number' && data.exp > now ? data : null
  } catch { return null }
}

const COMPOST = '__compost'

/** The form his answer takes when Claude asks in chat instead of drawing the card. */
export function answerForm(view: LookView) {
  const ways = [
    ...view.options.map((o) => ({ const: o.v, title: `${o.label}${o.recommended ? ' (Claude takes it)' : ''}` })),
    ...(view.compost ? [] : [{ const: COMPOST, title: 'Compost it' }]),
  ]
  const picture = `\n\nThis look, to answer on a page: ${BOARD_ORIGIN}/board/look/${encodeURIComponent(view.id)}`
    + (view.still ? `\nThe picture: ${view.href || view.still}` : '')
  return {
    method: 'elicitation/create',
    params: {
      mode: 'form',
      message: `${view.title || view.ask}\n\n${view.ask}${picture}`,
      requestedSchema: {
        type: 'object',
        properties: {
          answer: { type: 'string', title: 'Your answer', oneOf: ways },
          note: { type: 'string', title: 'A note in your words (optional)', maxLength: 2000 },
          stall: { type: 'string', title: 'If you compost it: why did it stall?', oneOf: STALLS.map(([v, l]) => ({ const: v, title: l })) },
        },
        required: ['answer'],
      },
    },
  }
}

/** His form answer as a move: the recommended option is Claude Takes It, a compost option is Compost, any other is Steer. */
export function moveFromForm(view: LookView, content: Record<string, unknown>): MoveInput {
  const answer = s(content.answer)
  const note = s(content.note)
  if (answer === COMPOST || (view.compost && answer === view.compost)) return { move: 'compost', stall: content.stall, note }
  if (answer === view.recommended && !note) return { move: 'claude_takes_it' }
  return { move: 'steer', choice: answer, note }
}
