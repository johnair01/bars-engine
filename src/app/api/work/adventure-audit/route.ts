/**
 * @route GET /api/work/adventure-audit
 * @entity SYSTEM
 * @description Read-only counts of adventures and quest threads, unresolved campaign refs and disagreeing quest lists
 *   (task T1 of the adventure type spec). Returns ids-free totals, plus adventure slugs where lists disagree.
 * @permissions COUNCIL_MENU_TOKEN or the board owner's session
 * @example GET /api/work/adventure-audit
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { adventureAudit } from '@/lib/adventure-audit'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req) && !(await isBoardOwner())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  }
  return NextResponse.json(await adventureAudit(db), { headers: NO_STORE })
}
