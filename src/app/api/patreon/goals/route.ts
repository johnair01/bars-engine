/**
 * @route GET /api/patreon/goals
 * @entity CAMPAIGN
 * @description Read-only totals for the three Patreon goals (100 Hours of Cultivation, Deliver the Books, Book Tour):
 *   how many real BARs are planted and harvested for each, counted from CustomBar rows with campaignRef "patreon".
 *   The plant-goal page and the Patreon bar read the same totals. No payment data is touched or returned.
 * @permissions public (counts only, no player ids)
 * @example GET /api/patreon/goals -> {"goals":[{"key":"hours","title":"100 Hours of Cultivation","target":100,"planted":3,"harvested":1}],"total":{"planted":3,"harvested":1}}
 */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { PATREON_REF, tally } from '@/lib/patreon-goals/tally'

export const dynamic = 'force-dynamic'
const HEADERS = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }

export async function GET() {
  const rows = await db.customBar.findMany({
    where: { campaignRef: PATREON_REF, campaignGoal: { not: null } },
    select: { campaignGoal: true, status: true, archivedAt: true },
  })
  const goals = tally(rows)
  const total = goals.reduce((a, g) => ({ planted: a.planted + g.planted, harvested: a.harvested + g.harvested }), { planted: 0, harvested: 0 })
  return NextResponse.json({ goals, total }, { headers: HEADERS })
}
