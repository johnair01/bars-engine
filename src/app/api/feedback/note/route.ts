/**
 * @route POST /api/feedback/note
 * @entity SYSTEM
 * @description The signed-in bridge for the in-game feedback note. When the page holds the board owner's session
 *   cookie (the Council Board, or any bars-engine page he is signed in on; never a sandboxed /live page, whose origin
 *   is opaque and sends no cookie), the note runs the same postFeedback call as the MCP tool post_feedback, so no
 *   token ever sits in the browser. Any other caller gets 401 or 403 and the widget falls back to its page token.
 * @permissions board owner sign-in (BOARD_OWNER_PLAYER_ID)
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { postFeedback } from '@/lib/feedback/note'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Not signed in' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  if (!(await isBoardOwner())) {
    return NextResponse.json({ error: 'This account cannot send feedback notes.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Body is not JSON' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Body must be one JSON object' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
  const r = await postFeedback(body as Record<string, unknown>, {
    via: 'oauth', playerId: player.id, clientId: 'browser-session',
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
