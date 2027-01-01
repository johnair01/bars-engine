/**
 * The chat-played core loop (spec kit .specify/specs/chat-core-loop; ticket cmxp4cqax05szkv9nyci2but5). The evening
 * close's read, say, next shape (src/lib/close/chat.ts) over the BAR cultivation engine (../contract apply, replay).
 *
 * The server renders every line a player sees and a digest of the state, so every chat client shows the same bytes for
 * the same picks (position ccl-cannot-diverge). A reply that names no offered move is refused with the list again. The
 * player's words are read by unpackRead with no model call. A pick must carry the digest of the state it answers, so a
 * second agent resumes the game and cannot reorder it (record mcp-deterministic-remediation-cut-crux-001).
 */
import { createHash } from 'node:crypto'
import { readAll } from '@/lib/lantern/interpret'
import { unpackRead } from '@/lib/lantern/unpack-read'
import { profilesFor } from '@/lib/work/inheritance-requirements'
import {
  CONTRACT, CONTRACT_VERSION, ELEMENTS, elementDef, elementOfFeeling, moveById, replay, seed,
  type CultivationEvent, type CultivationSession, type Element, type OutcomeId, type ReservationId, type Step,
} from '../contract'
import { feelingName, offersFor, type Offer } from './offers'
import { ordinarySourceId } from './source-game'

export const PLAY_VERSION = 'chat-play-v2'
export const GAME_ID = /^[a-z0-9][a-z0-9-]{0,47}$/

/** What the store keeps: the ordered events, and who picked each (kept, never shown, never in the digest). */
export interface PlayRecord {
  v: typeof PLAY_VERSION
  game: string
  events: CultivationEvent[]
  completed: CultivationEvent[][]
  by: string[]
}

export const newPlay = (game: string): PlayRecord => ({ v: PLAY_VERSION, game, events: [], completed: [], by: [] })

export interface PlayMove { n: number; id: string; line: string; needs: Offer['needs'] }

/** One answer. Key order is fixed and nothing here depends on the client, the principal or the clock. */
export interface PlayAnswer {
  game: string
  round: number
  /** The native BAR identity is attached by the authenticated store, not the pure engine. */
  barId?: string
  /** Owner-only data, attached by the authenticated native store. */
  recorded?: import('./native-bar').NativePayload
  rounds?: string[]
  phase: CultivationSession['derived']['phase']
  digest: string
  moves: PlayMove[]
  text: string
  refused?: string
  /** Read-only observation returned by an owner-scoped Inspect pick. */
  observation?: string
}

/**
 * JSON with every object's keys sorted, so the digest does not depend on key order. Postgres jsonb stores keys in its
 * own order, so a game read back from the player's row must hash the same as the game that was saved.
 */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

export const digestOf = (r: Pick<PlayRecord, 'game' | 'events' | 'completed'>) =>
  createHash('sha256').update(canonical({ v: PLAY_VERSION, game: r.game, contract: CONTRACT_VERSION, events: r.events, completed: r.completed })).digest('hex')

const barIdOf = (r: PlayRecord) => r.completed.length ? r.game + ':' + (r.completed.length + 1) : ordinarySourceId(r.game) ?? r.game

export function sessionOf(r: PlayRecord): CultivationSession {
  const id = barIdOf(r)
  const s: Step = r.events.length ? replay(id, r.events) : { ok: true, session: seed(id) }
  if (!s.ok) throw new Error(`play ${r.game} no longer replays: ${s.refusal}`)
  return s.session
}

/* ---------------- the words ---------------- */

const PHASE_WORDS: Record<PlayAnswer['phase'], string> = {
  seed: 'not planted yet', planted: 'planted', tended: 'being tended', move_chosen: 'move chosen', practiced: 'practiced', refined: 'finished',
}
const OUTCOME = Object.fromEntries(CONTRACT.outcomes.map((o) => [o.id, o])) as Record<OutcomeId, (typeof CONTRACT.outcomes)[number]>
const RESERVATION = Object.fromEntries(CONTRACT.reservations.map((r) => [r.id, r])) as Record<ReservationId, (typeof CONTRACT.reservations)[number]>
/** The lantern engine's keep names (readAll shadowVoices) to the contract's reservation ids. */
const KEEP_TO_RESERVATION: Record<string, ReservationId> = {
  'Not good enough': 'not_good_enough', 'Not worthy': 'not_worthy', "Don't belong": 'dont_belong',
  'Not significant': 'insignificant', 'Not ready': 'not_ready', 'Not capable': 'not_capable',
}
const REPLY_HOW = 'Reply with a number. If the move asks a question, put your answer after the number, like "1: my answer".'

const NEXT_BAR: Offer = { id: 'new_bar', kind: 'plant', line: 'Plant a new BAR in this game (keep completed rounds).', needs: 'none', manufactures: null }

const short = (digest: string) => digest.slice(0, 12)

function listLines(offers: Offer[]): string[] {
  return offers.map((o, i) => `${i + 1}. ${o.line}`)
}

function render(game: string, s: CultivationSession, digest: string, lead: string[]): string {
  const head = `BAR "${game}": ${PHASE_WORDS[s.derived.phase]}.`
  const foot = `State ${short(digest)}.`
  const offers = offersFor(s)
  if (!offers.length) {
    const o = s.derived.outcome ? OUTCOME[s.derived.outcome] : null
    return [head, ...lead, `This BAR is finished.${o ? ` You said: ${o.says}` : ''}`,
      '1. Plant a new BAR in this game (keep completed rounds).', REPLY_HOW, foot].join('\n')
  }
  return [head, ...lead, "What's next:", ...listLines(offers), REPLY_HOW, foot].join('\n')
}

function answer(r: PlayRecord, lead: string[] = [], refused?: string): PlayAnswer {
  const s = sessionOf(r)
  const digest = digestOf(r)
  const moves = (s.derived.phase === 'refined' ? [NEXT_BAR] : offersFor(s)).map((o, i) => ({ n: i + 1, id: o.id, line: o.line, needs: o.needs }))
  const out: PlayAnswer = { game: r.game, round: r.completed.length + 1, phase: s.derived.phase, digest, moves, text: render(r.game, s, digest, refused ? [refused, ...lead] : lead) }
  if (refused) out.refused = refused
  return out
}

/** The game as it stands, with a refusal line before its list. */
export const refuse = (r: PlayRecord, why: string) => answer(r, [], why)

/* ---------------- reading the player's words, with no model ---------------- */

const CHANNEL_WORD: Record<string, Element> = Object.fromEntries(ELEMENTS.map((e) => [elementDef(e).feeling.toLowerCase(), e]))

/** The elements the words name, in the order they first appear. Palette words (unpackRead), element and channel names. */
export function feelingsIn(words: string, state: 'satisfied' | 'dissatisfied'): Element[] {
  const low = words.toLowerCase()
  const read = unpackRead(words)
  const heard = state === 'satisfied' ? read.feel_want : read.feel_now
  const found: { at: number; el: Element }[] = []
  const note = (w: string, el: Element | null) => {
    if (!el) return
    const at = new RegExp(`(?:^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).exec(low)
    if (at) found.push({ at: at.index, el })
  }
  for (const w of heard) note(w, elementOfFeeling(w, state))
  for (const e of ELEMENTS) {
    note(e, e)
    note(elementDef(e)[state].name.toLowerCase(), e)
  }
  for (const [w, e] of Object.entries(CHANNEL_WORD)) note(w, e)
  const out: Element[] = []
  for (const f of found.sort((a, b) => a.at - b.at)) if (!out.includes(f.el)) out.push(f.el)
  return out
}

/** The reservations the words name, or 'none'. Read by readAll's shadow voices and the contract's own sentences. */
export function reservationsIn(words: string): ReservationId[] | 'none' {
  const low = words.toLowerCase().replace(/[’]/g, "'")
  if (/^\s*(none|no|nothing|no reservations?)\s*\.?\s*$/.test(low)) return 'none'
  const ids = new Set<ReservationId>(readAll(words).shadowVoices.map((k) => KEEP_TO_RESERVATION[k]).filter(Boolean))
  for (const r of CONTRACT.reservations) {
    if (low.includes(r.says.toLowerCase().replace(/^i'm /, '')) || low.includes(r.id.replace(/_/g, ' '))) ids.add(r.id as ReservationId)
  }
  return CONTRACT.reservations.map((r) => r.id as ReservationId).filter((id) => ids.has(id))
}

/** One line saying what the reader heard in natural language; null when the player sent no words. */
export function heardLine(text: string | undefined): string | null {
  if (text === undefined || !text.trim()) return null
  const now = feelingsIn(text, 'dissatisfied').map((e) => feelingName(e, 'dissatisfied'))
  const want = feelingsIn(text, 'satisfied').map((e) => feelingName(e, 'satisfied'))
  const res = reservationsIn(text)
  const parts = [
    now.length ? `you feel ${now.join(', ')}` : '',
    want.length ? `you want ${want.join(', ')}` : '',
    Array.isArray(res) && res.length ? `you hold back with "${res.map((r) => RESERVATION[r].says).join('", "')}"` : '',
  ].filter(Boolean)
  return parts.length ? `I heard: ${parts.join('; ')}.` : 'I heard no feeling words in that. The moves below are open now.'
}

/* ---------------- read and say ---------------- */

/** play_read: the state, its numbered moves and the exact text. Writes nothing. */
export function playRead(r: PlayRecord, text?: string): PlayAnswer {
  const heard = heardLine(text)
  return answer(r, heard ? [heard] : [])
}

export const ASKS_NEXT = /^(?:(?:ok(?:ay)?|so|alright|and|hey|hi)[,.!]?\s+)?(?:what'?s next|whats next|what now|what next|now what|next|help|moves|options|choices|where (?:am i|are we)|show (?:me )?(?:the )?(?:moves|options|choices)|what (?:can|do|should) i do(?: now| next)?|\?)[\s?.!]*$/i

/** The pick a reply names: a number on the list or an offer's id, then the player's words. */
export function parsePick(say: string, offers: Offer[]): { offer: Offer; n: number; words: string } | null {
  const m = /^\s*(\d+|[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)*)\s*(?:[:.)\-–—]\s*|\s+|$)([\s\S]*)$/i.exec(say)
  if (!m) return null
  const token = m[1].toLowerCase()
  const n = /^\d+$/.test(token) ? Number(token) : offers.findIndex((o) => o.id === token) + 1
  if (!n || n > offers.length) return null
  return { offer: offers[n - 1], n, words: m[2].trim() }
}

type Made = { event: CultivationEvent; done: string } | { refusal: string }

function eventFor(pick: { offer: Offer; n: number; words: string }, id: string): Made {
  const { offer, n, words } = pick
  const needWords = `Move ${n} needs your words after the number, like "${n}: my answer".`
  switch (offer.kind) {
    case 'plant':
      return { event: { id, type: 'plant', barId: '' }, done: 'Planted.' }
    case 'choose_move':
      return { event: { id, type: 'choose_move', moveId: offer.id }, done: `You chose ${moveById(offer.id)!.name}.` }
    case 'practice':
      if (!words) return { refusal: needWords }
      return { event: { id, type: 'practice', observation: words }, done: 'Kept what you noticed.' }
    case 'confirm': {
      return { event: { id, type: 'confirm', outcome: offer.id as OutcomeId }, done: 'Kept your answer.' }
    }
    case 'tend': {
      if (!words) return { refusal: needWords }
      if (offer.needs === 'text') return { event: { id, type: 'tend', key: offer.id as 'q1' | 'q3', text: words }, done: 'Kept your answer.' }
      if (offer.needs === 'insight') return { event: { id, type: 'tend', key: 'q5', objects: { [offer.objectKey!]: words } }, done: 'Kept your answer.' }
      if (offer.needs === 'reservations') {
        const res = reservationsIn(words)
        if (Array.isArray(res) && !res.length) return { refusal: `I found none of the six reservations in those words. Name one or more of: ${CONTRACT.reservations.map((r) => `"${r.says}"`).join(', ')}, or say "none".` }
        return { event: { id, type: 'tend', key: 'q6', reservations: res }, done: res === 'none' ? 'Kept: no reservations.' : `Kept: ${res.map((r) => `"${RESERVATION[r].says}"`).join(', ')}.` }
      }
      const state = offer.needs === 'feelings-want' ? 'satisfied' : 'dissatisfied'
      const els = feelingsIn(words, state)
      if (!els.length) return { refusal: `I found no feeling in those words. Name one or more of: ${ELEMENTS.map((e) => feelingName(e, state)).join(', ')}.` }
      return {
        event: { id, type: 'tend', key: state === 'satisfied' ? 'q2' : 'q4', elements: els },
        done: `Kept: you ${state === 'satisfied' ? 'want' : 'feel'} ${els.map((e) => feelingName(e, state)).join(', ')}.`,
      }
    }
  }
}

/** The inheritance gate's word on a move: refused when it manufactures a governed artifactType (action 2, #1451). */
export function gateRefusal(offer: Pick<Offer, 'manufactures'>): string | null {
  if (!offer.manufactures || !profilesFor({ artifactType: offer.manufactures }).length) return null
  return `This move makes a ${offer.manufactures}, which finishes only through the inheritance gate. Run inheritance_check first.`
}

/**
 * play_say: apply one pick. Returns the next answer and the record to save, or a refusal with the list again and no
 * record (nothing changes). `digest` must be the state the player saw.
 */
export function playSay(r: PlayRecord, say: string, digest: string, by = ''): { answer: PlayAnswer; next?: PlayRecord } {
  if (ASKS_NEXT.test(say.trim())) return { answer: answer(r) }
  const current = digestOf(r)
  if (digest !== current) {
    return { answer: answer(r, [], `This BAR changed since you last saw it (state ${short(digest) || 'none'}). Here is where it stands now.`) }
  }
  const s = sessionOf(r)
  const offers = s.derived.phase === 'refined' ? [NEXT_BAR] : offersFor(s)
  const pick = parsePick(say, offers)
  if (!pick) {
    const quoted = say.trim().replace(/\s+/g, ' ').slice(0, 60)
    return { answer: answer(r, [], `"${quoted}" names no move on the list. Pick one of the numbers below.`) }
  }
  const gated = gateRefusal(pick.offer)
  if (gated) return { answer: answer(r, [], gated) }
  if (pick.offer.id === 'new_bar') {
    const next: PlayRecord = { ...r, completed: [...r.completed, r.events], events: [], by: [] }
    const event: CultivationEvent = { id: 'e1', type: 'plant', barId: barIdOf(next) }
    const planted = { ...next, events: [event], by: [by] }
    const step = replay(barIdOf(planted), planted.events)
    if (!step.ok) return { answer: answer(r, [], step.refusal) }
    return { answer: answer(planted, ['Planted a new BAR. Previous rounds preserved.']), next: planted }
  }
  const made = eventFor(pick, `e${r.events.length + 1}`)
  if ('refusal' in made) return { answer: answer(r, [], made.refusal) }
  const event = made.event.type === 'plant' ? { ...made.event, barId: barIdOf(r) } : made.event
  const next: PlayRecord = { ...r, events: [...r.events, event], by: [...r.by, by] }
  const step = replay(barIdOf(next), next.events)
  if (!step.ok) return { answer: answer(r, [], step.refusal) }
  return { answer: answer(next, [made.done]), next }
}
