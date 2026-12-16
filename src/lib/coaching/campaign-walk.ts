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

import { MOVES, applicableMoves, elementDef, moveById, practicePrompt, CONTRACT } from '@/lib/cultivation/contract'
import type { Element, OutcomeId } from '@/lib/cultivation/contract'
import { PERSONAL_CAMPAIGN_GOAL } from '@/lib/patreon-demo/guest-bar'
import type { GuestBarSheet } from '@/lib/patreon-demo/guest-bar'

import { FEELINGS } from './coaching-map'
import { BELIEFS, CHANNEL_LIGHT, CHANNEL_NAME, DISSATISFACTIONS, EXPERIENCES, SATISFACTIONS } from './unpacking-walk'
import type { Channel, ExperienceId } from './unpacking-walk'

export const WALK_VERSION = 'coaching-campaign-v2'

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

/** The five channels in the order of the generating loop (wood, fire, earth, metal, water), so neighbours on screen feed each other. */
export const CHANNELS: readonly Channel[] = ['joy', 'anger', 'neutrality', 'fear', 'sadness']

/** The three altitudes a feeling sits at, low to high. Moves run from dissatisfied toward satisfied. */
export type Altitude = 'dissatisfied' | 'neutral' | 'satisfied'
export const ALTITUDES: readonly Altitude[] = ['dissatisfied', 'neutral', 'satisfied']

/** The neutral state of each channel, from the alchemy state widget (src/components/AlchemyStateWidget.tsx, ALTITUDE_MEANINGS). */
const NEUTRAL_NAME: Record<Channel, string> = {
  fear: 'orientation',
  anger: 'clarity',
  sadness: 'acceptance',
  joy: 'appreciation',
  neutrality: 'presence',
}

/** What a channel feels like at an altitude. Dissatisfied and satisfied come from the cultivation contract; neutral from the widget. */
export function stateName(channel: Channel, altitude: Altitude): string {
  if (altitude === 'neutral') return NEUTRAL_NAME[channel]
  return elementDef(ELEMENT_OF[channel])[altitude].name.toLowerCase()
}

/** The everyday words for a channel's dissatisfied state (unpacking-walk DISSATISFACTIONS), shown as a hint under its name. */
export function everydayWords(channel: Channel): string[] {
  return DISSATISFACTIONS.filter((d) => d.channel === channel).map((d) => d.state)
}

/** Each feeling's job, word for word from the ontology game (coaching-map FEELINGS). */
export function feelingJob(channel: Channel): string {
  return FEELINGS.find((f) => f.name === CHANNEL_NAME[channel])?.job ?? ''
}

/** One feeling the visitor found, at the altitude where it sits today. */
export type Felt = { channel: Channel; altitude: Altitude }

/** A check-in reading on a 0 to 10 scale, or null when the visitor has not set it. */
export type Reading = { hard: number | null; good: number | null }
export const NO_READING: Reading = { hard: null, good: null }

export type CampaignWalk = {
  /** One of Wendell's draft goals, the visitor's own words, or "not sure". */
  goal: ExperienceId | 'own' | 'not-sure' | ''
  goalOwn: string
  /** The feelings that come up about the goal, each at its altitude, in the order picked. */
  felt: Felt[]
  feltNotSure: boolean
  /** How they want it to feel: one channel, or null for "not sure". */
  want: Channel | null
  /** Optional: what the feeling is about, and the reservations they hold. */
  about: string
  reservations: string[]
  /** The move they chose, or 'not-today'. */
  move: string | 'not-today' | ''
  /** The move, played: the charge before, what they named, how they turned it, one small act, the charge after. */
  before: Reading
  named: string
  turned: string
  act: string
  did: 'now' | 'later' | ''
  after: Reading
}

export const EMPTY_CAMPAIGN_WALK: CampaignWalk = {
  goal: '',
  goalOwn: '',
  felt: [],
  feltNotSure: false,
  want: null,
  about: '',
  reservations: [],
  move: '',
  before: NO_READING,
  named: '',
  turned: '',
  act: '',
  did: '',
  after: NO_READING,
}

/** Picks or moves a channel to an altitude; picking the altitude it already holds takes the channel off. */
export function pickFelt(felt: Felt[], channel: Channel, altitude: Altitude): Felt[] {
  const had = felt.find((f) => f.channel === channel)
  if (had?.altitude === altitude) return felt.filter((f) => f.channel !== channel)
  if (had) return felt.map((f) => (f.channel === channel ? { channel, altitude } : f))
  return [...felt, { channel, altitude }]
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

/** The elements felt now, lowest altitude first (a move starts from what is hardest), then in the order picked. */
export function feltElements(w: CampaignWalk): Element[] {
  const rank = (a: Altitude) => ALTITUDES.indexOf(a)
  return [...w.felt]
    .map((f, i) => ({ ...f, i }))
    .sort((a, b) => rank(a.altitude) - rank(b.altitude) || a.i - b.i)
    .map((f) => ELEMENT_OF[f.channel])
}

/** The feelings as the card reads them: "frustration (anger)". */
export function feltText(w: CampaignWalk): string {
  return w.felt.map((f) => `${stateName(f.channel, f.altitude)} (${f.channel})`).join(', ')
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
 * - otherwise the step through on the lowest feeling found (its transcend move), because one move cannot reach
 *   the wanted channel from there and the contract offers no inferred path;
 * - when they are not sure what they feel, the five step-through moves, one per channel, with no suggestion.
 * The rest are every other move that starts from a feeling they found, so a different move is one tap away.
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

/**
 * A move, played in five steps (the alchemy arc: intake, action, reflection). The questions are the cultivation
 * contract's own: the "name it" step asks the starting feeling's dissatisfied question, the "turn it" step asks the
 * landing feeling's satisfied question. A step-through move asks both questions of one feeling.
 */
export type Practice = {
  id: string
  name: string
  family: string
  from: Channel
  to: Channel
  /** The feeling the check-in measures going down, and the one it measures going up. */
  hard: string
  good: string
  nameQuestion: string
  turnQuestion: string
}

export function practiceFor(moveId: string): Practice | null {
  const m = moveById(moveId)
  if (!m) return null
  return {
    id: m.id,
    name: m.name,
    family: m.family,
    from: CHANNEL_OF[m.from],
    to: CHANNEL_OF[m.to],
    hard: stateName(CHANNEL_OF[m.from], 'dissatisfied'),
    good: stateName(CHANNEL_OF[m.to], 'satisfied'),
    nameQuestion: elementDef(m.from).logic.ask_dissatisfied.text,
    turnQuestion: elementDef(m.to).logic.ask_satisfied.text,
  }
}

const complete = (r: Reading): r is { hard: number; good: number } => r.hard !== null && r.good !== null

/**
 * Wendell's rule for a real player (2026-12-12, src/lib/board/charge.ts mintsVibeulon): a drop of more than 2 in
 * reported dissatisfaction, or any rise in satisfaction, is a shift that counts. Nothing is minted here (contract
 * mint policy none); the card records the shift so it can count once the visitor has an account.
 */
export function shiftCounts(w: CampaignWalk): boolean {
  if (!complete(w.before) || !complete(w.after)) return false
  return w.before.hard - w.after.hard > 2 || w.after.good > w.before.good
}

/** The contract outcome the check-in shows. With no move or a skipped check-in there is none to report. */
export function outcomeOf(w: CampaignWalk): OutcomeId | '' {
  if (!w.move || w.move === 'not-today') return ''
  if (!complete(w.before) || !complete(w.after)) return 'declined'
  if (shiftCounts(w)) return 'shift_confirmed'
  if (w.after.hard < w.before.hard) return 'partial'
  return 'no_shift'
}

/** The move's charge as a quest grammar vector: where it started (the altitude they found, or dissatisfied) and where it heads. */
export function chargeVector(w: CampaignWalk): string {
  const p = w.move && w.move !== 'not-today' ? practiceFor(w.move) : null
  if (!p) return ''
  const start = w.felt.find((f) => f.channel === p.from)?.altitude ?? 'dissatisfied'
  return `${p.from}:${start}->${p.to}:satisfied`
}

/** The before and after numbers in one sentence, or '' when the check-in was skipped. */
export function shiftText(w: CampaignWalk): string {
  const p = w.move && w.move !== 'not-today' ? practiceFor(w.move) : null
  if (!p || !complete(w.before) || !complete(w.after)) return ''
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
  return `${cap(p.hard)} went from ${w.before.hard} to ${w.after.hard}. ${cap(p.good)} went from ${w.before.good} to ${w.after.good}.`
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
  return w.felt.length > 0 || (complete(w.before) && complete(w.after))
}

/** The card as the visitor reads it at the fire: labelled lines, only for what they answered. */
export function cardLines(w: CampaignWalk): { label: string; text: string }[] {
  const lines: { label: string; text: string }[] = []
  const goal = goalText(w)
  lines.push({ label: 'My goal', text: goal || 'Not sure yet' })
  lines.push({ label: 'Feelings that come up', text: w.felt.length ? feltText(w) : 'Not sure yet' })
  if (w.want) lines.push({ label: 'How I want to feel', text: stateName(w.want, 'satisfied') })
  if (w.about.trim()) lines.push({ label: 'The situation behind my hardest feeling', text: w.about.trim() })
  if (w.reservations.length) lines.push({ label: 'Thoughts that stop me', text: w.reservations.join('; ') })
  if (w.move === 'not-today') {
    lines.push({ label: 'The move I did', text: 'Not today' })
    return lines
  }
  const p = w.move ? practiceFor(w.move) : null
  if (!p) return lines
  lines.push({ label: 'The move I did', text: p.from === p.to ? `${p.name}, in ${p.from}` : `${p.name}, from ${p.from} to ${p.to}` })
  if (w.named.trim()) lines.push({ label: p.nameQuestion, text: w.named.trim() })
  if (w.turned.trim()) lines.push({ label: p.turnQuestion, text: w.turned.trim() })
  if (w.act.trim())
    lines.push({ label: 'My small step', text: w.did === 'now' ? `${w.act.trim()} (done)` : w.did === 'later' ? `${w.act.trim()} (later today)` : w.act.trim() })
  const shift = shiftText(w)
  if (shift) lines.push({ label: 'Before and after', text: shift })
  const outcome = OUTCOMES.find((o) => o.id === outcomeOf(w))
  if (outcome && outcome.id !== 'declined') lines.push({ label: 'What changed', text: outcome.says })
  return lines
}

/** What each feeling was doing when it pointed at what the visitor named (its job, from FEELINGS, as one clause). */
const POINTED_AT: Record<Channel, string> = {
  fear: 'It found the risk in',
  anger: 'It found the obstacle in',
  sadness: 'It showed you the loss in',
  joy: 'It showed you what you want in',
  neutrality: 'It stepped back from',
}

/** What a feeling looks at in a goal, for the card with no move: where a session would start (each feeling's job, FEELINGS). */
const LOOKS_AT: Record<Channel, string> = {
  fear: 'the risk your fear sees',
  anger: 'the obstacle your anger sees',
  sadness: 'the loss your sadness feels',
  joy: 'what your joy wants',
  neutrality: 'what your neutrality steps back from',
}

const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five']

/** A visitor's own words, quoted as they wrote them (no change of case, so names stay names), without end punctuation. */
function quoteMid(text: string): string {
  const t = text.trim().replace(/[.!?]+$/, '')
  return t ? `“${t}”` : ''
}

export type CardReading = { channel: Channel; name: string; before: number; after: number }

/**
 * The face of the card at the fire (Wendell, 2026-12-15: "something that's summary and insight and invites them to
 * experience more not a wall of text"): one headline that says what happened, the two readings, a short insight
 * built from the visitor's own words, and the small step they picked. The full answers stay in cardLines, one tap away.
 */
export function cardRead(w: CampaignWalk): { headline: string; readings: CardReading[]; insight: string[]; step: string } {
  const p = w.move && w.move !== 'not-today' ? practiceFor(w.move) : null
  const feltNames = w.felt.map((f) => stateName(f.channel, f.altitude))
  if (!p) {
    const n = feltNames.length
    const headline = n ? `You found ${COUNT[n]} feeling${n === 1 ? '' : 's'} around your goal.` : 'You named your goal.'
    const insight: string[] = []
    if (n) {
      insight.push(`When you think about your goal, you feel ${andList(feltNames)}.`)
      insight.push(`In a session we look at ${andList(w.felt.map((f) => LOOKS_AT[f.channel]))}. Then we do one move together.`)
    } else {
      insight.push('In a session we find which feelings your goal stirs up. Then we do one move together.')
    }
    return { headline, readings: [], insight, step: '' }
  }
  const readings: CardReading[] = complete(w.before) && complete(w.after)
    ? [
        { channel: p.from, name: p.hard, before: w.before.hard, after: w.after.hard },
        { channel: p.to, name: p.good, before: w.before.good, after: w.after.good },
      ]
    : []
  let headline = `You did one move, ${p.name.replace(/\s*\(.*\)$/, '')}.`
  if (readings.length) {
    const down = readings[0].after < readings[0].before
    const up = readings[1].after > readings[1].before
    headline = down && up
      ? `You turned ${p.hard} into ${p.good}.`
      : down
        ? `Your ${p.hard} eased.`
        : up
          ? `Your ${p.good} grew.`
          : `Your ${p.hard} held steady this time.`
  }
  const insight: string[] = []
  const feeling = CHANNEL_NAME[p.from]
  const named = quoteMid(w.named)
  const turned = quoteMid(w.turned)
  if (named) {
    insight.push(`Your ${feeling.toLowerCase()} was doing its job. ${POINTED_AT[p.from]} ${named}.`)
    if (turned)
      insight.push(
        p.from === p.to
          ? `When you looked at it again, you found ${turned}.`
          : `When you looked at it from the ${CHANNEL_NAME[p.to].toLowerCase()} side, you found ${turned}.`,
      )
  }
  if (readings.length && outcomeOf(w) === 'no_shift')
    insight.push(`If you book a session, we start with that ${p.hard}.`)
  const act = w.act.trim().replace(/[.!?]+$/, '')
  const step = act
    ? `The small step you picked is ${quoteMid(act)}.${w.did === 'now' ? ' You already did it.' : w.did === 'later' ? ' You plan to do it later today.' : ''}`
    : ''
  return { headline, readings, insight, step }
}

/** The card as plain text, for the visitor to copy. */
export function cardText(w: CampaignWalk): string {
  return ['My coaching card', '', ...cardLines(w).map((l) => `${l.label}: ${l.text}`)].join('\n')
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/**
 * The card as a guest BAR sheet (src/lib/patreon-demo/guest-bar.ts). Aligned to the visitor's own personal campaign
 * (cci-campaign-1 A), never to the Patreon tally. With no charge reported it is saved as a seed with the reason, so it
 * waits for them and is not counted as a BAR (Wendell, 2026-12-12: a thing becomes a BAR when it reports a charge).
 * The guest save keeps 12 extra fields, so the most useful come first; the visitor's own words ride in the text.
 */
export function cardSheet(w: CampaignWalk): GuestBarSheet {
  const goal = goalText(w)
  const p = w.move && w.move !== 'not-today' ? practiceFor(w.move) : null
  const parts = [
    w.felt.length ? `Feelings: ${feltText(w)}.` : 'Feelings: not sure yet.',
    w.want ? `Want: ${stateName(w.want, 'satisfied')}.` : '',
    p ? `Move: ${p.name}.` : w.move === 'not-today' ? 'Move: not today.' : '',
    shiftText(w),
    w.named.trim() ? `Named: ${clip(w.named.trim(), 60)}` : '',
    w.act.trim() ? `Step: ${clip(w.act.trim(), 60)}` : '',
  ].filter(Boolean)
  const outcome = outcomeOf(w)
  const tags = [
    ...feltElements(w),
    ...(w.want ? [`want-${ELEMENT_OF[w.want]}`] : []),
    ...(p ? [p.id] : []),
    ...(outcome ? [outcome] : []),
  ].slice(0, 8)
  const charged = hasCharge(w)
  const extra: Record<string, string | number | boolean> = {
    walk: WALK_VERSION,
    campaign: 'personal',
    kind: charged ? 'bar' : 'seed',
    private: true,
    goal_source: goalSource(w),
  }
  if (!charged) extra.reason = 'no charge reported'
  if (p) {
    extra.move = p.id
    extra.charge = chargeVector(w)
    if (complete(w.before) && complete(w.after)) {
      extra.shift = `dissatisfaction ${w.before.hard} to ${w.after.hard}; satisfaction ${w.before.good} to ${w.after.good}`
      extra.counts = shiftCounts(w)
    }
    if (w.did) extra.step = w.did
  } else if (w.move === 'not-today') extra.move = 'not-today'
  if (outcome) extra.outcome = outcome
  if (w.about.trim()) extra.about = w.about.trim()
  if (w.reservations.length) extra.reservations = w.reservations.join('; ')
  return {
    title: (goal || 'A goal I will name later').slice(0, 80),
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
  url.searchParams.set('a1', `My coaching card: ${share.link}`)
  return url.toString()
}

export { BELIEFS, EXPERIENCES, DISSATISFACTIONS, SATISFACTIONS }
