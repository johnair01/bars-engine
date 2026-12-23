/**
 * Shadow Alchemy Inheritance 001: the Guardian's Adventure proof (spec `.specify/specs/shadow-alchemy-inheritance-001/`).
 *
 * These names mirror the shared BAR cultivation contract v0.1 (`store:records/shared-bar-cultivation-contract-v0-1`,
 * code in bars pull request #1103, `src/lib/cultivation/contract/index.ts`), which has not merged. When it merges,
 * replace the three mirrored types below with imports from `@/lib/cultivation/contract`; the values are identical.
 */

/** Mirrors contract `Element`. Lowercase, as the contract writes it (audit contradiction 8). */
export type Element = 'wood' | 'fire' | 'earth' | 'metal' | 'water'
/** Mirrors contract `ReservationId`: the six reservations of unpacking q6. */
export type ReservationId = 'not_good_enough' | 'not_worthy' | 'dont_belong' | 'insignificant' | 'not_ready' | 'not_capable'
/** Mirrors contract `OutcomeId`. `declined` is a valid answer at the return, not a failure. */
export type OutcomeId = 'shift_confirmed' | 'partial' | 'no_shift' | 'declined'

export const ELEMENTS: readonly Element[] = ['wood', 'fire', 'earth', 'metal', 'water']
export const RESERVATION_IDS: readonly ReservationId[] = ['not_good_enough', 'not_worthy', 'dont_belong', 'insignificant', 'not_ready', 'not_capable']
export const OUTCOME_IDS: readonly OutcomeId[] = ['shift_confirmed', 'partial', 'no_shift', 'declined']

/**
 * EA state. The word "altitude" is avoided on purpose: in this codebase it means both the face ladder and
 * dissatisfied/neutral/satisfied (audit contradiction 3). This field is only the second meaning.
 */
export type EaState = 'dissatisfied' | 'neutral' | 'satisfied'

/** The twelve steps of compassionate questcraft, in order (playbook, "COMPASSIONATE QUESTCRAFT"). */
export const STEPS = [
  'encounter',
  'permission',
  'function',
  'desire',
  'ecology',
  'compassion',
  'reservation',
  'evidence',
  'quest_choice',
  'enact',
  'return',
  'harvest',
] as const
export type StepName = (typeof STEPS)[number]

/** A step's tag in the allyship move library (`src/lib/allyship-deck/move-library.ts`). Design choice, overridable. */
export interface StepTag {
  move: 'wake_up' | 'open_up' | 'clean_up' | 'grow_up' | 'show_up'
  operation: 'shaman' | 'challenger' | 'regent' | 'architect' | 'diplomat' | 'sage'
}

/** One authored line the fixture offers at the compassion step, and the inhabitant's authored answer to it. */
export interface CompassionLine {
  id: string
  /** Registry 031: compassion receives or intervenes. */
  movement: 'receive' | 'intervene'
  player: string
  inhabitantAnswer: string
}

export interface QuestOption {
  id: string
  title: string
  /** The capacity the quest exercises (registry 037, "capacity without compulsion"). */
  capacity: string
  /** Bounded: a stated limit in time or scope. */
  bound: string
}

/** A fictional inhabitant. Every line is authored here; the system never voices the inhabitant. */
export interface InhabitantFixture {
  id: string
  name: string
  /** Roster key in `six-faces-council/council/daemons/daemons.yaml`. */
  roster: 'protector' | 'controller' | 'skeptic' | 'fixer' | 'victim' | 'damaged-self' | 'emotional-body'
  fictional: true
  greeting: string
  refusal: string
  compassion: CompassionLine[]
  quests: QuestOption[]
  tags: Record<StepName, StepTag>
  /** Research registry ids this fixture draws on (`store:records/shadow-alchemy-bar-registry-001`). */
  registry: string[]
}

/** Six outcome fields kept apart (playbook: "Separate recognition, permission, enactment, outcome, capacity..."). */
export interface Outcomes {
  recognition: 'recognized' | 'not_reached'
  permission: 'granted' | 'refused' | 'not_asked'
  enactment: 'enacted' | 'not_enacted' | 'not_reached'
  outcome: OutcomeId | 'not_reached'
  capacity: string | null
  /** Never assessed by this proof (playbook ruling: do not infer development from one run). */
  developmentalChange: 'not_assessed'
}

/** Player words and picks. Private; never leaves `publicView`. */
export interface Authored {
  function?: string
  desire?: string
  ecology?: { element: Element; state: EaState }
  compassionLineId?: string
  reservations?: ReservationId[] | 'none'
  /** Candidate referent, player-confirmed or declined (`store:records/unpacking-resolution-006-belief-referents`). */
  referent?: { id: ReservationId; status: 'proposed' | 'confirmed' | 'declined' }
  evidence?: string
  questId?: string
  enactNote?: string
}

export interface ShadowSession {
  v: 1
  fixtureId: string
  seed: number
  /** The step awaiting input; null once the run has ended. */
  at: StepName | null
  ended: null | 'complete' | 'declined' | 'stopped'
  authored: Authored
  outcomes: Outcomes
  /** Compassion line ids in the order offered; fixed by the seed. */
  offered: string[]
  barDraft: BarDraft | null
  /** Event ids already applied, so a retried event changes nothing (as in the contract). */
  seen: string[]
}

/** What a confirmed harvest would hand to a keep path. Nothing is written; no mint is implied. */
export interface BarDraft {
  title: string
  visibility: 'private'
  evidenceKind: 'self-named'
  /** The keep path to use when this graduates: private, idempotent, no mint. Never `createCustomBar`. */
  keepPath: 'src/actions/ontology-claim.ts#keepOntologyClaims'
  strandMetadata: { strand: 'shadow-alchemy'; registry: string[]; fixture: string; seed: number; outcome: OutcomeId }
}

export type ShadowEvent =
  | { id: string; type: 'ask' }
  | { id: string; type: 'permission'; granted: boolean }
  | { id: string; type: 'function'; text: string }
  | { id: string; type: 'desire'; text: string }
  | { id: string; type: 'ecology'; element: Element; state: EaState }
  | { id: string; type: 'compassion'; lineId: string }
  | { id: string; type: 'reservation'; reservations: ReservationId[] | 'none'; referent?: { id: ReservationId; status: 'proposed' | 'confirmed' | 'declined' } }
  | { id: string; type: 'evidence'; text: string }
  | { id: string; type: 'choose_quest'; questId: string }
  | { id: string; type: 'enact'; done: boolean; note?: string }
  | { id: string; type: 'return'; outcome: OutcomeId }
  | { id: string; type: 'harvest'; confirmBar: boolean }
  | { id: string; type: 'stop' }

export type Step = { ok: true; session: ShadowSession } | { ok: false; session: ShadowSession; refusal: string }
