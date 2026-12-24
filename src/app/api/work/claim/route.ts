/**
 * @route POST /api/work/claim
 * @entity SYSTEM
 * @description A lane pulls its next piece of work: the oldest ready ticket in that lane, held for the lane's lease (six
 *   hours, four in Freebuff), at most four live claims per lane (heartbeat extends it). The ticket carries the brief and his
 *   answer itself. 204 when the lane's deck is empty.
 *   Work queues, slice 1 (six-faces-council council/callsheets/work-queues.md, docs/work-queues.md).
 * @permissions the lane's own token (WORK_TOKEN_CLAUDE, WORK_TOKEN_FREEBUFF) or COUNCIL_MENU_TOKEN, as a bearer token
 *   The Freebuff lane is pulled only by its own environment (2026-12-02, lanePullRefusal): a council-token session gets
 *   403 and cannot take work it can only do while Freebuff is open.
 *   With `&id=<ticket id>` it takes that ticket only, if it is ready in the lane (204 otherwise), so a brief can say
 *   "claim ticket X".
 * @example POST /api/work/claim?lane=claude {"by":"thread: Run gate wq-look-3"}
 * @example POST /api/work/claim?lane=claude&id=cmvylg6eu004fxpmgh6h6zcsd {"by":"thread: tea music"}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isLane, laneCaller, lanePullRefusal, LANES } from '@/lib/work/lanes'
import { claimRefusal, claimTicket } from '@/lib/work/queue'
import { recordClaimShadow } from '@/lib/work/shadow'
import { ticketBoundary } from '@/lib/work/recovery'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  const lane = req.nextUrl.searchParams.get('lane')
  if (!isLane(lane)) return NextResponse.json({ error: `lane must be one of ${LANES.join(', ')}` }, { status: 400 })
  const who = laneCaller(req, lane)
  if (!who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const refused = lanePullRefusal(lane, who)
  if (refused) return NextResponse.json({ error: refused }, { status: 403 })
  const b = (await req.json().catch(() => ({}))) as { by?: unknown }
  const by = typeof b.by === 'string' && b.by.trim() ? b.by.trim().slice(0, 200) : lane
  const id = req.nextUrl.searchParams.get('id')?.trim() || undefined
  const now = new Date()
  const ticket = await claimTicket(db, lane, by, now, id)
  if (!ticket) {
    if (id) {
      const refusal = await claimRefusal(db, lane, id, now)
      if (refusal) return NextResponse.json({ error: refusal.error, cause: refusal.cause, boundary: refusal.boundary },
        { status: refusal.status, headers: NO_STORE })
    }
    return new NextResponse(null, { status: 204, headers: NO_STORE })
  }
  // Shadow check (pipeline-discipline-gates-1): record what a game-work ticket lacks; never refuses.
  await recordClaimShadow(db, ticket)
  return NextResponse.json({ ticket, boundary: ticketBoundary(ticket, { now }) }, { headers: NO_STORE })
}
