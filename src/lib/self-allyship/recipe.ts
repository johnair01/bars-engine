/**
 * Self-Allyship campaign recipe v0.1.0 (Self-Allyship Foundry 001).
 *
 * One recipe, no parallel ontology: elements, feelings, aliases, Q5 logics and the six reservations come from the shared
 * BAR cultivation contract (bar-cultivation.json); the four Allyship domains and the 120 authored move cards come from
 * the Allyship deck (public/allyship-deck/allyship-deck.json). This file only orders them for a new player and names
 * which source each step reads. Self-Allyship is cultivation; life lenses say where, Allyship domains say how.
 * Spec: store path .specify/specs/self-allyship-foundry-001/spec.md. Synthetic fixtures only.
 */
import contractJson from '../cultivation/contract/bar-cultivation.json'

export const RECIPE_VERSION = '0.1.0'
export const CONTRACT_RECORD = contractJson.record
export const CONTRACT_VERSION = contractJson.version

export type Element = 'wood' | 'fire' | 'earth' | 'metal' | 'water'
export type FeelingState = 'satisfied' | 'dissatisfied'
export type ReservationId = 'not_good_enough' | 'not_worthy' | 'dont_belong' | 'insignificant' | 'not_ready' | 'not_capable'
export type AllyshipDomainKey = 'GATHERING_RESOURCES' | 'RAISE_AWARENESS' | 'DIRECT_ACTION' | 'SKILLFUL_ORGANIZING'

/** The four identifiers verified in shared-bar-cultivation-contract-v0-2-allyship-domains. Order is the deck's. */
export const DOMAIN_KEYS: readonly AllyshipDomainKey[] = ['GATHERING_RESOURCES', 'RAISE_AWARENESS', 'DIRECT_ACTION', 'SKILLFUL_ORGANIZING']
export const DOMAIN_LABELS: Record<AllyshipDomainKey, string> = {
  GATHERING_RESOURCES: 'Gather Resources',
  RAISE_AWARENESS: 'Raise Awareness',
  DIRECT_ACTION: 'Take Direct Action',
  SKILLFUL_ORGANIZING: 'Organize Skillfully',
}
export const MOVE_ORDER = ['wake_up', 'open_up', 'clean_up', 'grow_up', 'show_up'] as const
export const FACE_ORDER = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const

export interface FeelingWord {
  element: Element
  state: FeelingState
  /** The contract's canonical name, e.g. "Peace". */
  name: string
}

/** Every canonical feeling word, satisfied then dissatisfied for each element, in contract order. */
export const FEELING_WORDS: readonly FeelingWord[] = contractJson.elements.flatMap((e) => [
  { element: e.element as Element, state: 'satisfied' as const, name: e.satisfied.name },
  { element: e.element as Element, state: 'dissatisfied' as const, name: e.dissatisfied.name },
])

export interface Q5Meaning {
  element: Element
  feeling: string
  satisfied: string
  dissatisfied: string
  object: string
  askSatisfied: string
  askDissatisfied: string
  /** 'record' = Wendell's confirmed words; 'agent-draft' = wording an agent supplied (contract provenance). */
  askSource: string
}

/** Canonical Q5 meaning per element, read from the contract unchanged. Neutrality/Earth reads as detachment (Peace / Apathy). */
export const Q5_MEANINGS: Record<Element, Q5Meaning> = Object.fromEntries(
  contractJson.elements.map((e) => [
    e.element,
    {
      element: e.element as Element,
      feeling: e.feeling,
      satisfied: e.satisfied.name,
      dissatisfied: e.dissatisfied.name,
      object: e.logic.object,
      askSatisfied: e.logic.ask_satisfied.text,
      askDissatisfied: e.logic.ask_dissatisfied.text,
      askSource: `${e.logic.source}; asks ${e.logic.ask_satisfied.source}`,
    },
  ]),
) as Record<Element, Q5Meaning>

/** The six belief reservations, exactly as the contract states them. */
export const RESERVATIONS: readonly { id: ReservationId; says: string }[] = contractJson.reservations as { id: ReservationId; says: string }[]

export interface RecipeStep {
  step: string
  move: 'wake_up' | 'open_up' | 'clean_up' | 'grow_up' | 'show_up'
  reads: string
  output: string
}

/** The ordered, versioned flow. `reads` names the source of record; nothing here is a new taxonomy. */
export const RECIPE_STEPS: readonly RecipeStep[] = [
  { step: 'desire', move: 'wake_up', reads: 'contract q1/q2; unknown goal allowed', output: 'creation (text or "not yet known") and desired satisfactions' },
  { step: 'wave-wake', move: 'wake_up', reads: 'contract elements (satisfied and dissatisfied names)', output: 'multi-select feelings the player names now' },
  { step: 'wave-express', move: 'wake_up', reads: 'player words, kept exactly', output: 'root BAR with its emotional origin' },
  { step: 'q1-q6', move: 'open_up', reads: 'contract questions q1..q6', output: 'tended answers; each skippable, editable, declinable' },
  { step: 'baseline', move: 'open_up', reads: 'player numbers 0..10', output: 'life baseline and desired rating; gap = desired - baseline, never a score of the player' },
  { step: 'q5', move: 'open_up', reads: 'contract element logic', output: 'one object per chosen feeling, bound to the creation' },
  { step: 'q6', move: 'open_up', reads: 'contract reservations', output: 'six belief sub-BARs linked to the root and the creation' },
  { step: 'domains', move: 'open_up', reads: 'Allyship deck domains (v0.2 amendment)', output: 'selected Allyship domains and optional reservation-domain edges' },
  { step: 'deck', move: 'show_up', reads: 'Allyship deck v0.1.0 move cards', output: '30 authored cards per selected domain, union by id' },
  { step: 'practice', move: 'show_up', reads: 'player claim only', output: 'performed move, observable evidence, satisfaction, each separate' },
]
