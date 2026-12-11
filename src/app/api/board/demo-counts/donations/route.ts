/**
 * @route GET /api/board/demo-counts/donations
 * @entity SYSTEM
 * @description Donation count and sum (cents) per instance per day. Counts only, grouped by UTC day; no names, notes or player ids.
 *   Optional `since` and `until` (YYYY-MM-DD, until inclusive). Feeds SourceCred Foundry 002's collect.py.
 * @permissions COUNCIL_MENU_TOKEN only
 * @example GET /api/board/demo-counts/donations?since=2026-12-09
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { councilCaller } from '@/lib/work/lanes'
import { donationCounts, parseRange } from '@/lib/patreon-demo/counts'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req))
    return NextResponse.json({ error: 'Use the Council menu token' }, { status: 401, headers: NO_STORE })
  const range = parseRange(req.nextUrl.searchParams)
  if (!range) return NextResponse.json({ error: 'since and until are dates, YYYY-MM-DD' }, { status: 400, headers: NO_STORE })
  try {
    return NextResponse.json({ counts: await donationCounts(range.since, range.until) }, { headers: NO_STORE })
  } catch {
    return NextResponse.json({ error: 'The counts are not open on this deployment yet' }, { status: 503, headers: NO_STORE })
  }
}
