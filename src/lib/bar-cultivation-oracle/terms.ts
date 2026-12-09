/**
 * Terminology: Wonder vs Excitement.
 *
 * The prototype printed "Wonder"; the shared cultivation contract (v0.1) names Metal's satisfied state
 * "Excitement" with "wonder" as an alias; the move table (ruling mn-gold-names) says "Metal's satisfied name is
 * Wonder-Excitement". Resolution used here: ONE stored value (the element key `metal`), shown as the move
 * table's canonical "Wonder-Excitement". "Wonder" and "Excitement" stay accepted as input aliases. No new
 * state is created. Nothing here edits the contract, the move table or the ontology.
 */
import type { ElementKey } from '@/lib/quest-grammar/elements'

export const SATISFIED_NAME: Record<ElementKey, string> = {
  earth: 'Peace',
  metal: 'Wonder-Excitement',
  water: 'Poignance',
  wood: 'Bliss',
  fire: 'Triumph',
}

const ALIASES: Record<string, ElementKey> = {
  peace: 'earth',
  wonder: 'metal',
  excitement: 'metal',
  'wonder-excitement': 'metal',
  poignance: 'water',
  bliss: 'wood',
  triumph: 'fire',
}

/** Element for a satisfied-state word as the prototype, the contract or the move table spells it. */
export function elementForSatisfiedName(word: string): ElementKey | undefined {
  return ALIASES[word.trim().toLowerCase()]
}
