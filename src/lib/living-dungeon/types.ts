/**
 * Living Dungeon, Step 1: one headless dungeon run. Spec:
 * `.specify/specs/shadow-alchemy-inheritance-001/spec-stage1-dungeon-run.md` (approved on board row `ld-stage-review`, A).
 * Pure and versioned. No I/O, no database, no mint, no developmental reading of any kind.
 */
import type { Element, InhabitantFixture, ShadowEvent, ShadowSession } from '@/lib/shadow-alchemy/types'

export type ChamberId = 'gate' | 'wall' | 'keep'

/** Three operations from the combat research (MC record); `guard` and `interrupt` come only from a summoned ally. */
export type Operation = 'strike' | 'guard' | 'evade' | 'interrupt'
export const PLAYER_OPERATIONS: readonly Operation[] = ['strike', 'evade']
export const ALLY_OPERATIONS: readonly Operation[] = ['guard', 'interrupt']

/** The six BAR verbs this step names. `transmit` is refused here (spec FR5). */
export type Verb = 'keep' | 'work' | 'plant' | 'equip' | 'compose_quest' | 'install' | 'transmit'

/** The existing function each verb would call. Named only; nothing is called or written. */
export const VERB_PATHS: Record<Exclude<Verb, 'transmit'>, string> = {
  keep: 'src/actions/ontology-claim.ts#keepOntologyClaims',
  work: 'src/actions/dojo-practice.ts#startPractice',
  plant: 'src/lib/between/farm.ts#plant',
  equip: 'src/actions/hand.ts#addBarToHand',
  compose_quest: 'src/actions/bars.ts#growQuestFromBar',
  install: 'src/actions/bars.ts#growArtifactFromBar',
}

/** A monster is an authored fictional pattern. It is never read from the player. */
export interface Monster {
  id: string
  /** Shown to players: "monster" or "creature", never the research word (spec FR11). */
  name: string
  /** The roster aim it plays out, as fiction. */
  pattern: string
  element: Element
  /** The warning it gives before it acts; Step 2 animates this. */
  telegraph: string
  /** Authored candidate BAR titles; the seed picks one. */
  drops: string[]
}

export interface DungeonFixture {
  id: string
  /** The inhabitant who owns the dungeon; its Step 0 fixture runs the audience. */
  owner: InhabitantFixture
  monsters: Record<string, Monster>
  /** The order the run walks, after sprout's lesson-chamber path (`sprout/docs/decisions/dungeon-length.md`). */
  path: { id: ChamberId; monster: string | null }[]
  /** The owner's authored answer when asked to join, after a completed audience. */
  joins: boolean
  /** How many chambers a summoned ally stays for (mirrors `DaemonSummon.expiresAt` as a chamber count). */
  summonChambers: number
  registry: string[]
}

/** What one run starts from. A later run gets these from the earlier run's `next`. */
export interface RunInputs {
  gateOpen: boolean
  /** The owner joined in an earlier run and can be summoned. */
  allyId: string | null
}

export interface Chamber {
  id: ChamberId
  monster: string | null
  door: 'shut' | 'open'
  /** What a player sees past the door. Changes only when the gate opens (spec FR8). */
  beyond: 'wall' | 'garden'
}

/** A candidate BAR: never confirmed, never minted, private (spec FR4). */
export interface CandidateBar {
  id: string
  title: string
  status: 'seed'
  visibility: 'private'
  minted: false
  strandMetadata: { strand: 'living-dungeon'; registry: string[]; fixture: string; seed: number; chamber: ChamberId; monster: string }
}

export type Phase = 'encounter' | 'loot' | 'audience_offer' | 'audience' | 'join_offer'

export interface DungeonSession {
  v: 1
  fixtureId: string
  seed: number
  inputs: RunInputs
  chambers: Chamber[]
  /** Index into `chambers`; null once the run has ended. */
  at: number | null
  phase: Phase | null
  ended: null | 'complete' | 'stopped'
  /** Per chamber: what happened in the fight, recorded and never scored. */
  log: { chamber: ChamberId; result: 'subdued' | 'fled'; ops: Operation[]; ally: boolean }[]
  ops: Operation[]
  summon: { allyId: string; chambersLeft: number } | null
  satchel: CandidateBar[]
  /** A drop waiting for take or leave. */
  pending: CandidateBar | null
  /** Verb routes chosen for satchel items; names only. */
  routes: { barId: string; verb: Exclude<Verb, 'transmit'>; path: string }[]
  audience: ShadowSession | null
  audienceAvailable: boolean
  joined: boolean
  seen: string[]
}

export type DungeonEvent =
  | { id: string; type: 'summon' }
  | { id: string; type: 'use'; op: Operation }
  | { id: string; type: 'resolve'; result: 'subdued' | 'fled' }
  | { id: string; type: 'take_drop' }
  | { id: string; type: 'leave_drop' }
  | { id: string; type: 'audience'; choice: 'open' | 'skip' }
  | { id: string; type: 'audience_event'; event: ShadowEvent }
  | { id: string; type: 'join'; choice: 'ask' | 'not_now' }
  | { id: string; type: 'metabolize'; barId: string; verb: Verb }
  | { id: string; type: 'stop' }

export type DungeonStep = { ok: true; session: DungeonSession } | { ok: false; session: DungeonSession; refusal: string }
