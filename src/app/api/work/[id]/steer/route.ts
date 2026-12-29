/**
 * @route POST /api/work/:id/steer
 * @entity SYSTEM
 * @description Steer a ticket to another lane, or hold it back. The write lands in the store at once: the harbour page's
 *   lantern drag and the board MCP server's `steer_ticket` tool both come here (src/lib/work/queue.ts steerTicket). Only
 *   a ready or held ticket can be steered; a claimed ticket is its crew's until it releases it, and a lane whose lamp is
 *   out is refused (the ticket would wait there with nothing said). A steer to a lane
 *   resets the ticket's lease and puts the lane first in the ticket's order; a steer to calrunian makes it the only lane.
 *   A steer to a lane, or a release from a hold, also answers `followup`: the Hero Block, what the lane that handed the
 *   work on may do for it (src/lib/work/hero-block.ts). It is an offer; nothing is claimed or dispatched.
 * @permissions COUNCIL_MENU_TOKEN, or the board owner's sign-in
 * @example POST /api/work/ckx123/steer {"lane":"freebuff"}   (or "calrunian", "chatgpt", {"lane":"hold","waitsOn":"record:<id>"} or {"lane":"hold","holdReason":"no-worker"}, {"lane":"split"}: a concept ticket in the image lane, this ticket kept as the build; {"lane":"breakdown"}: five quests, one per basic move; {"lane":"unbounce"}: read why it bounced and make the move that calls for)
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller } from '@/lib/work/lanes'
import { steerTicket } from '@/lib/work/queue'
import { holdCause } from '@/lib/work/waits-on'
import { heroBlockFor } from '@/lib/work/hero-block-db'
import { unauthorizedBoundary } from '@/lib/work/recovery'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const council = councilCaller(req)
  if (!council && !(await isBoardOwner())) {
    const boundary = unauthorizedBoundary('steer a ticket')
    return NextResponse.json({ error: 'Unauthorized', cause: boundary.cause, boundary }, { status: 401 })
  }
  const b = (await req.json().catch(() => ({}))) as { lane?: unknown; waitsOn?: unknown; holdReason?: unknown }
  const lane = typeof b.lane === 'string' ? b.lane : ''
  // A hold says what the ticket waits on, or why it rests without waiting (waits-on.ts). His own drag on the harbour
  // page is a choice to wait, so it needs to say nothing.
  const cause = lane === 'hold' ? await holdCause(db, id, b, council ? null : 'owner-choice') : null
  if (cause && 'error' in cause) return NextResponse.json({ error: cause.error }, { status: 400 })
  const r = await steerTicket(db, id, lane, council ? 'council' : 'owner', new Date(), cause)
  if (!r.ok) return NextResponse.json({ error: r.error, cause: r.cause, boundary: r.boundary }, { status: r.status })
  const followup = await heroBlockFor(db, r.ticket)
  return NextResponse.json({ ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes,
    attempts: r.ticket.attempts }, recovered: !!r.recovery, recovery: r.recovery, boundary: r.boundary, ...(followup ? { followup } : {}), ...('split' in r && r.split ? { split: r.split } : {}), ...('quests' in r && r.quests ? { quests: r.quests } : {}), ...('bounce' in r && r.bounce ? { bounce: r.bounce } : {}) },
    { headers: { 'Cache-Control': 'no-store' } })
}
