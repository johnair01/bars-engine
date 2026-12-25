/**
 * Allyship Quest Recipe Foundry 001.
 * A recipe is a composable graph of subquests. Each subquest has its own domain and, where
 * the deck supports it, the exact authored move ID. Nothing here posts, completes or mints.
 * Reuses the deck's ontology (moves, operations, domains, capabilities); adds no new one.
 */
import type { AllyshipDomain, BasicMove, Capability, Operation, OutputBar } from '../allyship-deck/types'

/** authored = evidence in the deck card; proposed = a mapping awaiting human review. */
export type MappingStatus = 'authored' | 'proposed'
export type EvidenceKind = 'evidence' | 'draft'

export interface SourceRef {
  cardId: string
  num: string
  title: string
  /** Verbatim source wording copied from the card. */
  sourceWording: { primaryQuestion: string; campaignQuestion: string; action: string }
}

export interface Subquest {
  /** Local id, unique inside the recipe. */
  key: string
  label: string
  domain: AllyshipDomain
  /** Exact authored card id, or null when no card is supported by evidence. */
  moveId: string | null
  mapping: MappingStatus
  /** Why this mapping is held: the evidence for authored, the review ask for proposed. */
  basis: string
  /** Typed inputs the player supplies. */
  inputs: { name: string; type: 'text' | 'choice' | 'person' | 'link'; required: boolean; private: boolean }[]
  playerContext: string
  requiredCapabilities: Capability[]
  outputs: { kind: OutputBar | 'draft'; name: string }[]
  /** Evidence (something the player did) versus draft (words not yet used). Never auto-promoted. */
  evidenceKind: EvidenceKind
}

export interface Dependency {
  from: string // subquest key that depends
  to: string // subquest key depended on
  required: boolean
}

export interface Recipe {
  recipeId: string
  version: string
  originMoveId: string
  originDomain: AllyshipDomain
  originMove: BasicMove
  originOperation: Operation
  source: SourceRef
  subquests: Subquest[]
  dependencies: Dependency[]
  provenance: { deckVersion: string; deckSha256: string; builder: string; synthetic: boolean }
  /** Player agency: the player confirms each step. */
  agency: { autoPost: false; autoComplete: false; playerConfirms: true }
}

export interface CompiledQuest {
  questId: string
  recipeId: string
  subquestKey: string
  domain: AllyshipDomain
  /** Domain the recipe started from; differs from `domain` on descendants. */
  originDomain: AllyshipDomain
  originMoveId: string
  moveId: string | null
  mapping: MappingStatus
  title: string
  dependsOn: { questId: string; required: boolean }[]
  status: 'offered'
  evidenceKind: EvidenceKind
}
