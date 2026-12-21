/**
 * Two rolls fill an agent's Open Up charges (Wendell, board row ou-roll-to-vectors-1, 2026-12-18: "Two rolls").
 *
 *   desired roll: the face's destination emotion is q2, the desired satisfied feeling.
 *   present roll: the face's source emotion names a channel; that channel's dissatisfied state is q4, the present feeling.
 *
 * Pure: no database, no dice. The module takes faces that were already rolled and maps them; it mints nothing.
 * NPG-15's `checkMove` calls it to refuse an Open Up whose q2 or q4 does not match its two rolls.
 */
import { STATE, type Channel } from '@/lib/lantern/engine'

/** The five words an Emotional Alchemy die writes in a grammar (qualified faces, PR #1323). */
export type DieWord = 'Bliss' | 'Triumph' | 'Peace' | 'Wonder' | 'Poignance'

/** A die word's channel. Satisfied state is STATE[channel][2]; dissatisfied state is STATE[channel][0]. */
export const CHANNEL_OF_WORD: Record<DieWord, Channel> = {
  Triumph: 'fire',
  Bliss: 'wood',
  Poignance: 'water',
  Wonder: 'metal',
  Peace: 'earth',
}

/** The cultivation contract names metal's satisfied feeling Excitement and lists Wonder as an alias. The die keeps its word. */
const CONTRACT_NAME: Partial<Record<DieWord, string>> = { Wonder: 'Excitement' }

/** Grammar order on a face: source, mediator, destination. */
export interface RolledFace {
  grammar: readonly [DieWord, DieWord, DieWord]
}

export interface Charge {
  /** The feeling as written. */
  feeling: string
  channel: Channel
  /** The cultivation contract's canonical name when it differs from the die's word. */
  contractName?: string
  /** The die word the feeling came from. */
  fromWord: DieWord
}

export interface RolledCharges {
  /** q2, the desired satisfied feeling: the desired roll's destination. */
  q2: Charge
  /** q4, the present dissatisfied feeling: the dissatisfied state of the present roll's source channel. */
  q4: Charge
}

function channelOf(word: DieWord): Channel {
  const ch = CHANNEL_OF_WORD[word]
  if (!ch) throw new Error(`die word "${word}" has no channel`)
  return ch
}

export function chargesFromRolls(desired: RolledFace, present: RolledFace): RolledCharges {
  const dest = desired.grammar[2]
  const src = present.grammar[0]
  const destCh = channelOf(dest)
  const srcCh = channelOf(src)
  const q2: Charge = { feeling: dest, channel: destCh, fromWord: dest }
  if (CONTRACT_NAME[dest]) q2.contractName = CONTRACT_NAME[dest]
  const q4: Charge = { feeling: STATE[srcCh][0], channel: srcCh, fromWord: src }
  return { q2, q4 }
}

/** Does a claimed q2 and q4 (feeling words, case-insensitive) equal what the two rolls give? */
export function chargesMatchRolls(
  claimed: { q2: string; q4: string },
  desired: RolledFace,
  present: RolledFace,
): boolean {
  const { q2, q4 } = chargesFromRolls(desired, present)
  const eq = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase()
  return eq(claimed.q2, q2.feeling) && eq(claimed.q4, q4.feeling)
}
