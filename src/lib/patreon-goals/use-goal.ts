'use client'

import { useSearchParams } from 'next/navigation'
import { goalKeyOf, type GoalKey } from './tally'

const STORE_KEY = 'bars:patreon-goal'

/**
 * The Patreon goal the player picked on the demo link (`?goal=hours|books|tour`, or the goal title).
 * A valid goal in the URL is remembered for the tab session, so a player who follows the link and
 * then moves between the garden and Tap the Vein still plants to the same goal.
 * Returns null when no goal was chosen; plant actions then behave as before.
 */
export function usePatreonGoal(): GoalKey | null {
  const fromUrl = goalKeyOf(useSearchParams()?.get('goal'))
  if (typeof window === 'undefined') return fromUrl
  try {
    if (fromUrl) {
      window.sessionStorage.setItem(STORE_KEY, fromUrl)
      return fromUrl
    }
    return goalKeyOf(window.sessionStorage.getItem(STORE_KEY))
  } catch {
    return fromUrl
  }
}
