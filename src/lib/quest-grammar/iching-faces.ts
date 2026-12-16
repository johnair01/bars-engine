/**
 * I Ching → Game Master Faces for lens choice.
 *
 * Derives available faces from hexagram trigrams.
 * No db/Prisma — safe for client bundle.
 * See .specify/specs/onboarding-quest-generation-unblock/spec.md Phase 3.
 */

import { getHexagramStructure, type Trigram } from '@/lib/iching-struct'
import type { GameMasterFace } from './types'

/**
 * Face → preferred trigram, used only to score hexagram alignment.
 * This is a face affinity, not a list of sects. Sects are trigram sects: Heaven
 * holds all six Elders (one per face, Wendell 2026-11-07), and the other
 * trigram sects (Earth, Thunder, Water, Mountain, Wind, Fire, Lake) are set by
 * council board row shv-sect-set-q-1 (Mountain = Mountain Passage sect,
 * Lake = Intimate Sect, his chat ruling 2026-12-08). See
 * .agent/context/game-master-sects.md. Consumers must import this rather than
 * re-declaring their own copy.
 */
export const FACE_TRIGRAM: Record<GameMasterFace, string> = {
  shaman: 'Earth',
  challenger: 'Fire',
  regent: 'Lake',
  architect: 'Heaven',
  diplomat: 'Wind',
  sage: 'Mountain',
}

const ALL_FACES: GameMasterFace[] = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage']

/**
 * Derive available Game Master faces for a hexagram.
 * Faces whose preferred trigram matches the hexagram's upper or lower trigram are "available."
 * When none match, returns all 6 faces.
 */
export function getFacesForHexagram(hexagramId: number): GameMasterFace[] {
  const structure = getHexagramStructure(hexagramId)
  const trigrams = [structure.upper, structure.lower]
  const available = ALL_FACES.filter((face) => {
    const preferred = FACE_TRIGRAM[face]
    return preferred && trigrams.includes(preferred as Trigram)
  })
  return available.length > 0 ? [...available] : [...ALL_FACES]
}
