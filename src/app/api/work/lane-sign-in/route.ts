/**
 * @route POST /api/work/lane-sign-in
 * @entity SYSTEM
 * @description The lane access card sends one lane's board sign-in as one work ticket in that lane's queue.
 *   The ticket names its goal (sign in through the board as test-admin), its files (the shared access receipt and the
 *   lane access card guide) and the exact board sign-in command. Its key names only the lane, so a second press of the
 *   card returns the ticket already in the queue: deterministic and one per lane. The lane's own claim picks the ticket
 *   up. Nothing runs from the card, and no token is shown or stored.
 *   The card is a sandboxed `/live` page (opaque origin), so the answer carries `Access-Control-Allow-Origin: *`: a lane
 *   name, a state and whether the ticket is new, and no credential.
 * @permissions none
 * @example POST /api/work/lane-sign-in {"lane":"claude"}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isLane, type Lane } from '@/lib/work/lanes'
import { pushTicket } from '@/lib/work/queue-admit'
import { SIGN_IN_LANES, ticketFromLaneSignIn } from '@/lib/work/lane-sign-in'

export const dynamic = 'force-dynamic'

const CORS = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: { ...CORS, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' },
  })
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null)) as { lane?: unknown } | null
  const lane = typeof b?.lane === 'string' ? b.lane.trim() : ''
  if (!isLane(lane) || !SIGN_IN_LANES.includes(lane as Lane)) {
    return NextResponse.json(
      { error: `Expected {lane} naming a lane whose card carries a board sign-in: ${SIGN_IN_LANES.join(', ')}` },
      { status: 400, headers: CORS })
  }
  const r = await pushTicket(db, ticketFromLaneSignIn(lane as Lane))
  return NextResponse.json(
    { created: r.created, ticket: { lane: r.ticket.lane, state: r.ticket.state } },
    { status: r.created ? 201 : 200, headers: CORS })
}
