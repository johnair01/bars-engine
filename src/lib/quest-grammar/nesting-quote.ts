/**
 * What it costs to put a quest under another, and what finishing one of these pays.
 *
 * Wendell, 2026-12-14 (record personal-abundance-arcade-economy-author-ruling-001): "Aligned action is free. Everything else
 * costs vibeulons." He has set no price for the rest, so a quest that makes none of the five basic moves has an unknown
 * price. An unknown price is refused before anything is spent. It is never read as 0, and never as the old hardcoded 1.
 *
 * A sub-quest made for free also pays nothing by itself, or making and finishing them would mint vibeulons without end.
 */
export const BASIC_MOVE_CHOICES = [
  { id: 'wakeUp', label: 'Wake Up: learn more' },
  { id: 'openUp', label: 'Open Up: say what you want and feel' },
  { id: 'cleanUp', label: 'Clean Up: clear what blocks you' },
  { id: 'growUp', label: 'Grow Up: build a skill' },
  { id: 'showUp', label: 'Show Up: do the thing' },
] as const

export type NestingQuote = { known: true; price: 0 } | { known: false; price: null; refusal: string }

export function quoteNesting(moveType: string | null | undefined): NestingQuote {
  if (BASIC_MOVE_CHOICES.some((m) => m.id === moveType)) return { known: true, price: 0 }
  return {
    known: false,
    price: null,
    refusal: 'This quest has no basic move, and quests without one have no agreed price yet. Nothing was spent. Pick one of the five basic moves to add it for free.',
  }
}

/** Marks a sub-quest that was made for free, in the JSON the quest engine already reads for a quest's source. */
export const FREE_NESTED_SOURCE = 'free_nested_move'
export const FREE_NESTED_EFFECTS = JSON.stringify({ questSource: FREE_NESTED_SOURCE })

/** The vibeulons finishing a quest pays before bonuses. Every quest made before this rule keeps its old reading, 0 as 1. */
export function baseReward(quest: { reward?: number | null; completionEffects?: string | null } | null | undefined): number {
  if (quest?.completionEffects) {
    try {
      if ((JSON.parse(quest.completionEffects) as { questSource?: unknown } | null)?.questSource === FREE_NESTED_SOURCE) return 0
    } catch { /* not JSON: an older quest */ }
  }
  return quest?.reward || 1
}
