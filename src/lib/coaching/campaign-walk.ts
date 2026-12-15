/**
 * The campaign walk: the coaching forest path walked goal first, then charge, then a move, then a saved card,
 * then the fire where booking time with Wendell stands beside the card. Design: six-face pass
 * campaign-charge-intake-1_2026-12-15 (Council Board store), with Wendell's answers on 2026-12-15 ("All three hold"):
 * - cci-campaign-1 A: the card is the visitor's own personal campaign; a session he holds counts toward his
 *   100 Hours of Cultivation, so saving a card moves no tally.
 * - cci-door-1 A: the landing page's coaching card gets one line pointing here (only after he has played it).
 * - cci-share-1 A: the card reaches Wendell only when the visitor ticks "Send my card to Wendell with my booking".
 *
 * The order is the cultivation contract's: v0.3 resolves the goal first (a personal campaign when there is none),
 * v0.2 has the charge lead, and the move comes only from the move table matched to the visitor's own picks
 * (src/lib/cultivation/contract, applicableMoves and practicePrompt). The suggestion is never an assignment: the
 * other moves stay one tap away and "Not today" is always there. Every outcome saves a complete card; nothing is
 * minted (contract mint policy none).
 *
 * Kept pure so the routing, the move and the card can be tested without rendering anything.
 */

import { MOVES, applicableMoves, moveById, practicePrompt, CONTRACT } from '@/lib/cultivation/contract'
import type { Element, OutcomeId } from '@/lib/cultivation/contract'
import { PERSONAL_CAMPAIGN_GOAL } from '@/lib/patreon-demo/guest-bar'
import type { GuestBarSheet } from '@/lib/patreon-demo/guest-bar'

import { BELIEFS, CHANNEL_LIGHT, DISSATISFACTIONS, EXPERIENCES, SATISFACTIONS } from './unpacking-walk'
import type { Channel, ExperienceId } from './unpacking-walk'

export const WALK_VERSION = 'coaching-campaign-v1'

export const ELEMENT_OF: Record<Channel, Element> = {
  joy: 'wood',
  anger: 'fire',
  neutrality: 'earth',
  fear: 'metal',
  sadness: 'water',
}
export const CHANNEL_OF: Record<Element, Channel> = {
  wood: 'joy',
  fire: 'anger',
  earth: 'neutrality',
  metal: 'fear',
  water: 'sadness',
}

/** The satisfied states, as things that can already be alive in someone (dissatisfied and satisfied both count as charge). */
export const ALIVE_GOOD: ReadonlyArray<{ channel: Channel; state: string }> = SATISFACTIONS.map((s) => ({
  channel: s.channel,
  state: s.state,
}))

export type CampaignWalk = {
  /** One of Wendell's draft goals, the visitor's own words, or "not sure". */
  goal: ExperienceId | 'own' | 'not-sure' | ''
  goalOwn: string
  /** What is alive about the goal right now: dissatisfied or satisfied state words. Empty with aliveNotSure means "not sure". */
  alive: string[]
  aliveNotSure: boolean
  /** How they want it to feel: one channel, or null for "not sure". */
  want: Channel | null
  /** Optional: what the feeling is about, and the reservations they hold. */
  about: string
  reservations: string[]
  /** The move they chose, or 'not-today'. */
  move: string | 'not-today' | ''
  outcome: OutcomeId | ''
}

export const EMPTY_CAMPAIGN_WALK: CampaignWalk = {
  goal: '',
  goalOwn: '',
  alive: [],
  aliveNotSure: false,
  want: null,
  about: '',
  reservations: [],
  move: '',
  outcome: '',
}

/** The goal as the visitor will read it back, or '' when they are not sure yet. */
export function goalText(w: CampaignWalk): string {
  if (w.goal === 'own') return w.goalOwn.trim()
  if (w.goal === 'not-sure' || w.goal === '') return ''
  return EXPERIENCES.find((e) => e.id === w.goal)?.text ?? ''
}

/** Whether the goal line is Wendell's draft, the visitor's own words, or not chosen. Kept on the card's provenance. */
export function goalSource(w: CampaignWalk): 'wendell-draft' | 'own' | 'not-sure' {
  if (w.goal === 'own' && w.goalOwn.trim()) return 'own'
  if (w.goal === 'not-sure' || w.goal === '' || w.goal === 'own') return 'not-sure'
  return 'wendell-draft'
}

/** The channel behind one alive word, and whether it is the satisfied or the dissatisfied side. */
export function channelOfAlive(word: string): { channel: Channel; side: 'satisfied' | 'dissatisfied' } | null {
  const d = DISSATISFACTIONS.find((x) => x.state === word)
  if (d) return { channel: d.channel, side: 'dissatisfied' }
  const s = ALIVE_GOOD.find((x) => x.state === word)
  if (s) return { channel: s.channel, side: 'satisfied' }
  return null
}

/** The elements alive now, in the order the visitor chose them, dissatisfied ones first (they are what a move starts from). */
export function feltElements(w: CampaignWalk): Element[] {
  const hits = w.alive.map(channelOfAlive).filter((x): x is NonNullable<typeof x> => !!x)
  const ordered = [...hits.filter((h) => h.side === 'dissatisfied'), ...hits.filter((h) => h.side === 'satisfied')]
  const out: Element[] = []
  for (const h of ordered) {
    const el = ELEMENT_OF[h.channel]
    if (!out.includes(el)) out.push(el)
  }
  return out
}

export type OfferedMove = { id: string; name: string; family: string; from: Element; to: Element; prompt: string }

const toOffered = (id: string): OfferedMove | null => {
  const m = moveById(id)
  const prompt = practicePrompt(id)
  if (!m || !prompt) return null
  return { id: m.id, name: m.name, family: m.family, from: m.from, to: m.to, prompt }
}

/**
 * The moves the path offers, the suggestion first. From the visitor's own picks only (contract choose_move):
 * - a move that starts where they are and lands where they want, when one exists (applicableMoves);
 * - otherwise the step through on the first feeling alive (its transcend move), because one move cannot reach
 *   the wanted channel from there and the contract offers no inferred path;
 * - when they are not sure what is alive, the five step-through moves, one per channel, with no suggestion.
 * The rest are every other move that starts from a feeling alive in them, so a different move is one tap away.
 */
export function offeredMoves(w: CampaignWalk): { suggestion: OfferedMove | null; others: OfferedMove[] } {
  const felt = feltElements(w)
  if (felt.length === 0) {
    const five = MOVES.filter((m) => m.family === 'transcend').map((m) => toOffered(m.id)).filter((m): m is OfferedMove => !!m)
    return { suggestion: null, others: five }
  }
  const desired = w.want ? [ELEMENT_OF[w.want]] : []
  const direct = desired.length ? applicableMoves({ current: felt, desired }) : []
  const suggestionId = direct[0]?.id ?? MOVES.find((m) => m.family === 'transcend' && m.from === felt[0])?.id
  const suggestion = suggestionId ? toOffered(suggestionId) : null
  const others = MOVES.filter((m) => felt.includes(m.from) && m.id !== suggestion?.id)
    .map((m) => toOffered(m.id))
    .filter((m): m is OfferedMove => !!m)
  return { suggestion, others }
}

/** What each outcome says, from the contract, so the walk and the card use the same words. */
export const OUTCOMES: ReadonlyArray<{ id: OutcomeId; says: string }> = CONTRACT.outcomes.map((o) => ({
  id: o.id as OutcomeId,
  says: o.says,
}))

/** The light the wood takes: the colour of the feeling they want, or the fire's gold. */
export function lightFor(w: CampaignWalk): string {
  return w.want ? CHANNEL_LIGHT[w.want] : '#f3d27a'
}

/** True when the visitor reported a charge, which is what makes the card a BAR (Wendell, 2026-12-12). */
export function hasCharge(w: CampaignWalk): boolean {
  return w.alive.length > 0
}

/** The card as the visitor reads it at the fire: labelled lines, only for what they answered. */
export function cardLines(w: CampaignWalk): { label: string; text: string }[] {
  const lines: { label: string; text: string }[] = []
  const goal = goalText(w)
  lines.push({ label: 'What I am reaching for', text: goal || 'Not sure yet' })
  lines.push({ label: 'What is alive in me about it', text: w.alive.length ? w.alive.join(', ') : 'Not sure yet' })
  const want = w.want ? SATISFACTIONS.find((s) => s.channel === w.want)?.state : ''
  if (want) lines.push({ label: 'How I want it to feel', text: want })
  if (w.about.trim()) lines.push({ label: 'What it is about', text: w.about.trim() })
  if (w.reservations.length) lines.push({ label: 'What holds me back', text: w.reservations.join('; ') })
  if (w.move === 'not-today') lines.push({ label: 'The move I tried', text: 'Not today' })
  else if (w.move) {
    const m = moveById(w.move)
    if (m) lines.push({ label: 'The move I tried', text: `${m.name}: ${practicePrompt(m.id)}` })
  }
  const outcome = OUTCOMES.find((o) => o.id === w.outcome)
  if (outcome && w.move !== 'not-today') lines.push({ label: 'What moved', text: outcome.says })
  return lines
}

/** The card as plain text, for the visitor to copy. */
export function cardText(w: CampaignWalk): string {
  return ['My card from the forest', '', ...cardLines(w).map((l) => `${l.label}: ${l.text}`)].join('\n')
}

/**
 * The card as a guest BAR sheet (src/lib/patreon-demo/guest-bar.ts). Aligned to the visitor's own personal campaign
 * (cci-campaign-1 A), never to the Patreon tally. With no charge reported it is saved as a seed with the reason, so it
 * waits for them and is not counted as a BAR (Wendell, 2026-12-12: a thing becomes a BAR when it reports a charge).
 */
export function cardSheet(w: CampaignWalk): GuestBarSheet {
  const goal = goalText(w)
  const want = w.want ? SATISFACTIONS.find((s) => s.channel === w.want)?.state ?? '' : ''
  const move = w.move && w.move !== 'not-today' ? moveById(w.move) : undefined
  const parts = [
    w.alive.length ? `Alive: ${w.alive.join(', ')}.` : 'Alive: not sure yet.',
    want ? `Want: ${want}.` : '',
    move ? `Move: ${move.name}.` : w.move === 'not-today' ? 'Move: not today.' : '',
  ].filter(Boolean)
  const tags = [
    ...feltElements(w),
    ...(w.want ? [`want-${ELEMENT_OF[w.want]}`] : []),
    ...(move ? [move.id] : []),
    ...(w.outcome ? [w.outcome] : []),
  ].slice(0, 8)
  const charged = hasCharge(w)
  const extra: Record<string, string | number | boolean> = {
    walk: WALK_VERSION,
    campaign: 'personal',
    goal_source: goalSource(w),
    kind: charged ? 'bar' : 'seed',
    aligned: charged,
    private: true,
  }
  if (!charged) extra.reason = 'not sure what is alive yet'
  if (move) {
    extra.move = move.id
    extra.family = move.family
  } else if (w.move === 'not-today') extra.move = 'not-today'
  if (w.outcome) extra.outcome = w.outcome
  if (w.about.trim()) extra.about = w.about.trim()
  if (w.reservations.length) extra.reservations = w.reservations.join('; ')
  return {
    title: (goal || 'A campaign I have not named yet').slice(0, 80),
    text: parts.join(' ').slice(0, 280),
    tags,
    goal: PERSONAL_CAMPAIGN_GOAL,
    extra,
  }
}

/** The return code alphabet the guest save accepts (GUEST_ID_RE): base32 with no look-alikes. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

/** A new 12-character return code. `random` fills a byte array; the browser passes crypto.getRandomValues. */
export function newGuestCode(random: (a: Uint8Array) => Uint8Array): string {
  const bytes = random(new Uint8Array(12))
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return out
}

/**
 * The private link that reopens a visitor's cards: the walk's own page with ?card=. The code is the key, so it is
 * shared only by their choice. `page` is the walk's address without a query, e.g. https://site/coaching/campaign.
 */
export function cardLink(page: string, code: string): string {
  return `${page.split(/[?#]/)[0]}?card=${code}`
}

/** The booking tiers, pay what feels right first and every tier the same session (position cg-money: no price picked). */
export const CAMPAIGN_TIERS = [
  { price: 'Pay what feels right', href: 'https://calendly.com/wendell-britt/pay-what-feels-right' },
  { price: '$75', href: 'https://calendly.com/wendell-britt/coaching-75' },
  { price: '$150', href: 'https://calendly.com/wendell-britt/coaching-150' },
  { price: '$250', href: 'https://calendly.com/wendell-britt/coaching-250' },
] as const

/**
 * A booking link. With the visitor's tick (cci-share-1 A) the card's private link rides along as Calendly's first
 * answer (`a1`), so Wendell can open the card before the session. Only the link goes, never the visitor's words
 * (source-tags.ts: nothing the visitor writes goes into a link). Without the tick the link is left as it is.
 */
export function bookingHref(href: string, share: { send: boolean; link: string }): string {
  if (!share.send || !share.link) return href
  const url = new URL(href)
  url.searchParams.set('a1', `My card from the forest: ${share.link}`)
  return url.toString()
}

export { BELIEFS, EXPERIENCES, DISSATISFACTIONS, SATISFACTIONS }
