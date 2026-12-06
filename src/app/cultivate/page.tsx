import type { Metadata } from 'next'
import { CultivatePlay } from './CultivatePlay'

/**
 * @page /cultivate
 * @entity BAR
 * @description The shared BAR cultivation contract, played: plant an inspiration BAR, tend it through the six unpacking
 *   questions, choose an Emotional Alchemy move the player's own feelings allow, practice it and say whether anything
 *   moved. Opens on the sanitized Workshop fixture (.specify/specs/shared-bar-cultivation). Nothing is saved or minted.
 * @permissions anyone; nothing is stored
 * @relationships BAR (inspiration seed, not persisted)
 * @energyCost 0
 * @dimensions WHO:player, WHAT:inspiration BAR, WHERE:any surface, ENERGY:move energy (no vibeulons)
 * @agentDiscoverable false
 */
export const metadata: Metadata = { title: 'Cultivate a BAR' }

export default function CultivatePage() {
  return <CultivatePlay />
}
