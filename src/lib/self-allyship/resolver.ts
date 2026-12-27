/**
 * Self-Allyship resolver: pure, deterministic, no database, no clock, no randomness, no language model.
 * Same state in, same answer out. Reads the real deck file and the real contract; invents no card and no mapping.
 */
import deckJson from '../../../public/allyship-deck/allyship-deck.json'
import {
  DOMAIN_KEYS,
  FEELING_WORDS,
  Q5_MEANINGS,
  RECIPE_STEPS,
  RECIPE_VERSION,
  RESERVATIONS,
  FACE_ORDER,
  MOVE_ORDER,
  type AllyshipDomainKey,
  type Element,
  type FeelingState,
  type ReservationId,
} from './recipe'

export interface DeckMoveCard {
  id: string
  num: string
  kind: 'move'
  move: string
  operation: string
  domain: AllyshipDomainKey
  outputBar: string
  title: string
  submovePrompt: string
  primaryQuestion: string
  campaignQuestion: string
  defaultSubject: 'self' | 'other' | 'collective'
  status: string
  [k: string]: unknown
}
export interface DeckInstructionCard {
  id: string
  kind: 'instruction'
  topic: string
  title: string
  body: string
}
export interface DeckFile {
  version: string
  counts: { move: number; instruction: number; authored: number; total: number }
  cards: (DeckMoveCard | DeckInstructionCard)[]
}
export const DECK = deckJson as unknown as DeckFile

/** A player answer that may be a value, honestly unknown, or declined. Never inferred. */
export type Answer<T> = { kind: 'value'; value: T } | { kind: 'unknown' } | { kind: 'declined' }
export const unknown = <T>(): Answer<T> => ({ kind: 'unknown' })
export const declined = <T>(): Answer<T> => ({ kind: 'declined' })
export const value = <T>(v: T): Answer<T> => ({ kind: 'value', value: v })

export type Beneficiary = 'self' | 'other' | 'collective'

export interface SelfAllyshipState {
  /** Id of the root BAR the player expressed. Sub-BAR ids derive from it. */
  rootId: string
  /** Id of the creation the root BAR points at. */
  creationId: string
  /** Q1 / desired creation. "unknown" is a real answer: goal discovery starts there. */
  creation: Answer<string>
  /** WAVE Wake Up: feelings the player picked now (multi-select, any mix of states). */
  wake: { element: Element; state: FeelingState }[]
  /** WAVE Express: the player's exact words for the root BAR. */
  express: Answer<string>
  desiredSatisfactions: Element[]
  currentReality: Answer<string>
  currentDissatisfactions: Element[]
  /** Life baseline and desired rating, 0..10, the player's own numbers. */
  baseline: Answer<number>
  desiredRating: Answer<number>
  /** Q5: one object per feeling chosen in Q2 and Q4. */
  q5: { element: Element; state: FeelingState; object: Answer<string> }[]
  /** Q6: reservations the player holds. 'none' is an answer. */
  q6: Answer<ReservationId[]>
  domains: AllyshipDomainKey[]
  /** Optional: reservation attached to a domain. Practical constraints stay separate (see practical). */
  reservationEdges: { reservation: ReservationId; domain: AllyshipDomainKey }[]
  /** Practical constraints (time, money, health) are kept apart from belief sub-BARs. */
  practical: string[]
  beneficiary: Beneficiary
}

/* ------------------------------ deck exposure ------------------------------ */

const DECK_INDEX = new Map(DECK.cards.map((c, i) => [c.id, i]))
export const MOVE_CARDS: readonly DeckMoveCard[] = DECK.cards.filter((c): c is DeckMoveCard => c.kind === 'move')
export const INSTRUCTION_CARDS: readonly DeckInstructionCard[] = DECK.cards.filter((c): c is DeckInstructionCard => c.kind === 'instruction')

/** All authored move cards of one domain, in deck order. 5 moves x 6 faces = 30. */
export function domainCards(domain: AllyshipDomainKey): DeckMoveCard[] {
  return MOVE_CARDS.filter((c) => c.domain === domain && c.status === 'authored')
}

/** Union of the selected domains' cards by id, in deck order, each card exactly once. Unknown domains are ignored, not guessed. */
export function unionCards(domains: readonly AllyshipDomainKey[]): DeckMoveCard[] {
  const seen = new Set<string>()
  const out: DeckMoveCard[] = []
  for (const d of DOMAIN_KEYS) {
    if (!domains.includes(d)) continue
    for (const c of domainCards(d)) {
      if (!seen.has(c.id)) {
        seen.add(c.id)
        out.push(c)
      }
    }
  }
  return out.sort((a, b) => (DECK_INDEX.get(a.id) ?? 0) - (DECK_INDEX.get(b.id) ?? 0))
}

export interface CardFilter {
  moves?: string[]
  faces?: string[]
  text?: string
}

/** True when the card matches every filter that is set. An empty filter matches all. */
export function matchesFilter(c: DeckMoveCard, f: CardFilter): boolean {
  if (f.moves?.length && !f.moves.includes(c.move)) return false
  if (f.faces?.length && !f.faces.includes(c.operation)) return false
  const t = f.text?.trim().toLowerCase()
  if (t && !`${c.title} ${c.primaryQuestion} ${c.campaignQuestion}`.toLowerCase().includes(t)) return false
  return true
}

/**
 * A filter never removes a card by itself. `shown` is always every card; `matching` marks the ones that match;
 * a caller that hides non-matching cards must show `hiddenCount` and offer the whole set back.
 */
export function applyFilter(cards: readonly DeckMoveCard[], f: CardFilter, hideNonMatching = false) {
  const matching = cards.filter((c) => matchesFilter(c, f)).map((c) => c.id)
  const set = new Set(matching)
  const shown = hideNonMatching ? cards.filter((c) => set.has(c.id)) : [...cards]
  return { shown, matching, hiddenCount: cards.length - shown.length }
}

/* ------------------------------ readings ------------------------------ */

/** The question a card asks for this beneficiary. Wording is the card's own; self reads primary, other and collective read campaign. */
export function cardReading(c: DeckMoveCard, beneficiary: Beneficiary) {
  return {
    cardId: c.id,
    beneficiary,
    cardDefault: c.defaultSubject,
    question: beneficiary === 'self' ? c.primaryQuestion : c.campaignQuestion,
    otherReading: beneficiary === 'self' ? c.campaignQuestion : c.primaryQuestion,
  }
}

/* ------------------------------ sub-BARs and Q5 ------------------------------ */

export interface SubBar {
  id: string
  kind: 'belief_reservation'
  reservation: ReservationId
  says: string
  rootId: string
  creationId: string
  /** Domains the player linked this reservation to. The sub-BAR is one identity however many domains link to it. */
  domains: AllyshipDomainKey[]
  held: boolean
  provenance: 'contract:q6'
}

/** Six sub-BARs, one per reservation, ids derived from the root, so the same reservation is the same sub-BAR in every domain. */
export function subBars(s: SelfAllyshipState): SubBar[] {
  const heldIds = s.q6.kind === 'value' ? s.q6.value : []
  return RESERVATIONS.map((r) => ({
    id: `${s.rootId}.q6.${r.id}`,
    kind: 'belief_reservation' as const,
    reservation: r.id,
    says: r.says,
    rootId: s.rootId,
    creationId: s.creationId,
    domains: DOMAIN_KEYS.filter((d) => s.reservationEdges.some((e) => e.reservation === r.id && e.domain === d)),
    held: heldIds.includes(r.id),
    provenance: 'contract:q6' as const,
  }))
}

export interface Q5Binding {
  id: string
  element: Element
  state: FeelingState
  feelingName: string
  /** The contract's canonical meaning of the feeling, shown beside the player's own object. */
  canonicalObject: string
  ask: string
  playerObject: Answer<string>
  creationId: string
  rootId: string
}

/** Q5 answers bound to this creation. The meaning comes from the contract; the object is the player's words, kept exactly. */
export function q5Bindings(s: SelfAllyshipState): Q5Binding[] {
  return s.q5.map((q) => {
    const m = Q5_MEANINGS[q.element]
    const w = FEELING_WORDS.find((f) => f.element === q.element && f.state === q.state)
    return {
      id: `${s.rootId}.q5.${q.state}.${q.element}`,
      element: q.element,
      state: q.state,
      feelingName: w ? w.name : '',
      canonicalObject: m.object,
      ask: q.state === 'satisfied' ? m.askSatisfied : m.askDissatisfied,
      playerObject: q.object,
      creationId: s.creationId,
      rootId: s.rootId,
    }
  })
}

/** Gap between the player's own two numbers. Null when either is unknown or declined. Never a judgment of the player. */
export function baselineGap(s: SelfAllyshipState): number | null {
  if (s.baseline.kind !== 'value' || s.desiredRating.kind !== 'value') return null
  return s.desiredRating.value - s.baseline.value
}

/* ------------------------------ the campaign ------------------------------ */

export interface Campaign {
  recipeVersion: string
  deckVersion: string
  rootId: string
  creationId: string
  domains: AllyshipDomainKey[]
  perDomainCounts: Record<string, number>
  cardIds: string[]
  instructionCardIds: string[]
  subBars: SubBar[]
  q5: Q5Binding[]
  baselineGap: number | null
  steps: { step: string; move: string; reads: string; output: string }[]
}

/** Resolve a state into the versioned campaign. Domains outside the four are dropped; an empty selection yields an empty deck, not a default. */
export function resolveCampaign(s: SelfAllyshipState): Campaign {
  const domains = DOMAIN_KEYS.filter((d) => s.domains.includes(d))
  const cards = unionCards(domains)
  return {
    recipeVersion: RECIPE_VERSION,
    deckVersion: DECK.version,
    rootId: s.rootId,
    creationId: s.creationId,
    domains,
    perDomainCounts: Object.fromEntries(domains.map((d) => [d, domainCards(d).length])),
    cardIds: cards.map((c) => c.id),
    instructionCardIds: INSTRUCTION_CARDS.map((c) => c.id),
    subBars: subBars(s),
    q5: q5Bindings(s),
    baselineGap: baselineGap(s),
    steps: RECIPE_STEPS.map((r) => ({ ...r })),
  }
}

/** The 5 x 6 grid of one domain: rows are moves, columns are faces, in the deck's order. */
export function domainGrid(domain: AllyshipDomainKey): (DeckMoveCard | null)[][] {
  const cards = domainCards(domain)
  return MOVE_ORDER.map((m) => FACE_ORDER.map((f) => cards.find((c) => c.move === m && c.operation === f) ?? null))
}

/* ------------------------------ synthetic fixture ------------------------------ */

/** Synthetic fixture. It is not the author's private playtest data and names no real person. */
export function syntheticFixture(): SelfAllyshipState {
  return {
    rootId: 'fixture-root-001',
    creationId: 'fixture-creation-001',
    creation: value('Run a weekly neighborhood repair night'),
    wake: [
      { element: 'fire', state: 'dissatisfied' },
      { element: 'wood', state: 'satisfied' },
    ],
    express: value('I want people to show up with tools and leave proud.'),
    desiredSatisfactions: ['fire', 'wood'],
    currentReality: value('Two people come. I do most of it.'),
    currentDissatisfactions: ['fire'],
    baseline: value(3),
    desiredRating: value(8),
    q5: [
      { element: 'fire', state: 'satisfied', object: value('The unfinished repair list') },
      { element: 'earth', state: 'dissatisfied', object: unknown() },
    ],
    q6: value(['not_ready', 'dont_belong']),
    domains: ['DIRECT_ACTION', 'RAISE_AWARENESS'],
    reservationEdges: [
      { reservation: 'not_ready', domain: 'DIRECT_ACTION' },
      { reservation: 'not_ready', domain: 'RAISE_AWARENESS' },
    ],
    practical: ['Evenings only'],
    beneficiary: 'self',
  }
}
