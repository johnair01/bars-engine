/**
 * Emotional Alchemy Move Engine
 *
 * 15 canonical moves: 5 Transcend, 5 Generative translate, 5 Control translate.
 * The old per-family numbers (+2 / +1 / -1) are gone. They were an unvalidated placeholder that kept being read as charge,
 * energy, price and reward (Wendell, 2026-12-20: "The “canonical” charge keeps proliferating even touch that was just made
 * up as a placeholder. All the charges."). A move carries its family and its channels; what it did to a player is only
 * ever what that player reports. State steps come from move-table.json, where Transcend is two steps and Control raises
 * one state toward satisfaction. The move table's family costs are proposals: control costs more than generative
 * (Wendell, 2026-12-23).
 *
 * See: .agent/context/emotional-alchemy-ontology.md
 */

import type { ElementKey } from './elements'
import type { MoveFamily, PersonalMoveType } from './types'

export interface CanonicalMove {
  id: string
  name: string
  category: 'Transcend' | 'Generative' | 'Control'
  element?: ElementKey
  fromElement?: ElementKey
  toElement?: ElementKey
  primaryWaveStage?: PersonalMoveType
  narrative: string
}

/** 5 Transcend moves (vertical completion) */
export const TRANSCEND_MOVES: CanonicalMove[] = [
  { id: 'metal_transcend', name: 'Step Through (Wonder-Excitement)', category: 'Transcend', element: 'metal', primaryWaveStage: 'showUp', narrative: 'Fear → opportunity' },
  { id: 'water_transcend', name: 'Reclaim Meaning', category: 'Transcend', element: 'water', primaryWaveStage: 'cleanUp', narrative: 'Sadness → value restored' },
  { id: 'wood_transcend', name: 'Commit to Growth', category: 'Transcend', element: 'wood', primaryWaveStage: 'growUp', narrative: 'Joy → sustained vitality' },
  { id: 'fire_transcend', name: 'Achieve Breakthrough (Triumph)', category: 'Transcend', element: 'fire', primaryWaveStage: 'showUp', narrative: 'Anger → boundary honored' },
  { id: 'earth_transcend', name: 'Stabilize Coherence', category: 'Transcend', element: 'earth', primaryWaveStage: 'cleanUp', narrative: 'Neutrality → system clarity' },
]

/** 5 Generative translate moves (flow cycle) */
export const GENERATIVE_MOVES: CanonicalMove[] = [
  { id: 'wood_fire', name: 'Declare Intention', category: 'Generative', fromElement: 'wood', toElement: 'fire', primaryWaveStage: 'showUp', narrative: 'Momentum into action' },
  { id: 'fire_earth', name: 'Integrate Gains', category: 'Generative', fromElement: 'fire', toElement: 'earth', primaryWaveStage: 'growUp', narrative: 'Action into structure' },
  { id: 'earth_metal', name: 'Reveal Stakes', category: 'Generative', fromElement: 'earth', toElement: 'metal', primaryWaveStage: 'wakeUp', narrative: 'Structure into clarity' },
  { id: 'metal_water', name: 'Deepen Value', category: 'Generative', fromElement: 'metal', toElement: 'water', primaryWaveStage: 'growUp', narrative: 'Clarity into meaning' },
  { id: 'water_wood', name: 'Renew Vitality', category: 'Generative', fromElement: 'water', toElement: 'wood', primaryWaveStage: 'wakeUp', narrative: 'Meaning into vitality' },
]

/** 5 Control translate moves (high-cost precision) */
export const CONTROL_MOVES: CanonicalMove[] = [
  { id: 'wood_earth', name: 'Consolidate Energy', category: 'Control', fromElement: 'wood', toElement: 'earth', primaryWaveStage: 'cleanUp', narrative: 'Ground enthusiasm; prevent overextension' },
  { id: 'fire_metal', name: 'Temper Action', category: 'Control', fromElement: 'fire', toElement: 'metal', primaryWaveStage: 'cleanUp', narrative: 'Reassess risk after bold action' },
  { id: 'earth_water', name: 'Reopen Sensitivity', category: 'Control', fromElement: 'earth', toElement: 'water', primaryWaveStage: 'cleanUp', narrative: 'Soften rigid structure; reconnect meaning' },
  { id: 'metal_wood', name: 'Activate Hope', category: 'Control', fromElement: 'metal', toElement: 'wood', primaryWaveStage: 'wakeUp', narrative: 'Convert fear into forward momentum' },
  { id: 'water_fire', name: 'Mobilize Grief', category: 'Control', fromElement: 'water', toElement: 'fire', primaryWaveStage: 'cleanUp', narrative: 'Turn sadness into boundary-setting' },
]

export const ALL_CANONICAL_MOVES: CanonicalMove[] = [
  ...TRANSCEND_MOVES,
  ...GENERATIVE_MOVES,
  ...CONTROL_MOVES,
]

export function getMoveById(id: string): CanonicalMove | undefined {
  return ALL_CANONICAL_MOVES.find((m) => m.id === id)
}

/** Return Transcend if same-element (altitude within channel); Translate if fromElement→toElement (channel-to-channel). */
export function getMoveFamily(move: CanonicalMove): MoveFamily {
  if (move.element != null && move.fromElement == null && move.toElement == null) {
    return 'Transcend'
  }
  if (move.fromElement != null && move.toElement != null) {
    return 'Translate'
  }
  return 'Transcend'
}
