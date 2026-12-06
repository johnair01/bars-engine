/**
 * Patreon goal tally: counts real BARs tagged to each Patreon campaign goal.
 * A BAR counts when its campaignRef is PATREON_REF and its campaignGoal names one of the three goals
 * (by key or by title, any case). Planted = not archived. Harvested = status completed or harvested.
 */
export const PATREON_REF = 'patreon'
export const PATREON_GOALS = [
  { key: 'hours', title: '100 Hours of Cultivation' },
  { key: 'books', title: 'Deliver the Books' },
  { key: 'tour', title: 'Book Tour' },
] as const

export type GoalKey = (typeof PATREON_GOALS)[number]['key']
export type GoalCount = { key: GoalKey; title: string; planted: number; harvested: number }
export type TallyRow = { campaignGoal: string | null; status: string; archivedAt: Date | null }

export function goalKeyOf(raw: string | null | undefined): GoalKey | null {
  const t = (raw ?? '').trim().toLowerCase()
  if (!t) return null
  const hit = PATREON_GOALS.find(g => g.key === t || g.title.toLowerCase() === t)
  return hit ? hit.key : null
}

/** The display title of a goal key, for screens that name the goal the player chose. */
export function goalTitleOf(key: GoalKey | null | undefined): string | null {
  return PATREON_GOALS.find(g => g.key === key)?.title ?? null
}

export function tally(rows: TallyRow[]): GoalCount[] {
  const out: GoalCount[] = PATREON_GOALS.map(g => ({ key: g.key, title: g.title, planted: 0, harvested: 0 }))
  for (const r of rows) {
    const k = goalKeyOf(r.campaignGoal)
    if (!k || r.archivedAt) continue
    const c = out.find(o => o.key === k)!
    c.planted++
    if (r.status === 'completed' || r.status === 'harvested') c.harvested++
  }
  return out
}
