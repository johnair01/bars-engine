/**
 * First Hearth recipe BAR -> real BAR (council ticket cmxi1nbjx029v2oehn5bpck7j). The live page /live/first-hearth keeps a guest's
 * recipe BAR as one line in the guest save (field rbar). /api/patreon/goals counts CustomBar rows, so when the guest signs in and
 * claims the return code, that line becomes one CustomBar tagged campaignRef patreon with the goal the guest chose. Pure parsing here.
 */
import { createHash } from 'node:crypto'
import { PATREON_GOALS, PATREON_REF, type GoalKey } from '@/lib/patreon-goals/tally'

export type ParsedRecipeBar = { title: string; description: string; goalKey: GoalKey; goalTitle: string }

/** Reads "Recipe BAR: <title> | stirred: ... | goal: <goal title>"; null unless it names a recipe and one of the three goals. */
export function parseRecipeBar(rbar: string | null | undefined): ParsedRecipeBar | null {
  const line = (rbar ?? '').trim()
  if (!/^Recipe BAR:/i.test(line)) return null
  const parts = line.split('|').map(p => p.trim())
  const title = parts[0].replace(/^Recipe BAR:\s*/i, '').trim().slice(0, 120)
  if (!title) return null
  // The page cuts the line at 280 characters, so a long recipe can clip the goal: match any title prefix at the end too.
  const goalPart = parts.find(p => /^goal:/i.test(p))?.replace(/^goal:\s*/i, '').toLowerCase() ?? ''
  const goal = goalPart ? PATREON_GOALS.find(g => g.title.toLowerCase() === goalPart || g.key === goalPart) : undefined
  if (!goal) return null
  return { title, description: line, goalKey: goal.key, goalTitle: goal.title }
}

/** One BAR per return code: the id comes from the code, so claiming twice upserts the same row. */
export function recipeBarId(guest: string): string {
  return 'rbar_' + createHash('sha256').update('first-hearth:' + guest).digest('hex').slice(0, 24)
}

export const RECIPE_BAR_REF = PATREON_REF
