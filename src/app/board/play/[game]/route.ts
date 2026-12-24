/**
 * @route GET /board/play/[game]
 * @entity SYSTEM
 * @description One private chat-played BAR as its own durable card page, for a chat host that prints no MCP App: the exact state text, the legal moves, and the same digest guard
 * @permissions signed-in player (the BAR belongs to that player's own private row); a visitor with no sign-in is sent to /login and back
 * @energyCost 0 (the BAR's own state, no model call)
 * @dimensions WHO:playerId, WHAT:SYSTEM, WHERE:board play card, ENERGY:0
 * @relationships SYSTEM (player BetweenPrivate play row), BAR (the private BAR being played)
 * @example GET /board/play/dinner
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { GAME_ID } from '@/lib/cultivation/chat/play'
import { playReadFor, playSayFor } from '@/lib/cultivation/chat/store'
import { playCardView } from '@/lib/cultivation/chat/card'
import { playPageHtml, playPageMessage } from '@/lib/cultivation/chat/card-html'

export const dynamic = 'force-dynamic'

const HTML = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
const BAD_GAME = 'A BAR name is lowercase letters, digits and dashes, up to 48, e.g. dinner.'

export async function GET(req: NextRequest, ctx: { params: Promise<{ game: string }> }) {
  const { game } = await ctx.params
  if (!GAME_ID.test(game))
    return new NextResponse(playPageMessage('Not a BAR name', BAD_GAME), { status: 400, headers: HTML })
  const player = await getCurrentPlayer()
  if (!player)
    return NextResponse.redirect(new URL(`/login?returnTo=${encodeURIComponent(`/board/play/${game}`)}`, req.url))
  const a = await playReadFor(player.id, game)
  if ('error' in a)
    return new NextResponse(playPageMessage('This BAR could not be opened', a.error), { status: 200, headers: HTML })
  return new NextResponse(playPageHtml(playCardView(a)), { headers: HTML })
}

/** One pick from the durable page: same playSayFor and digest guard as play_say. A refusal saves nothing. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ game: string }> }) {
  const { game } = await ctx.params
  if (!GAME_ID.test(game))
    return NextResponse.json({ error: BAD_GAME }, { status: 400, headers: JSON_HEADERS })
  const player = await getCurrentPlayer()
  if (!player)
    return NextResponse.json({ error: 'Sign in to play your BAR.' }, { status: 401, headers: JSON_HEADERS })
  let body: unknown
  try { body = await req.json() } catch { body = null }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return NextResponse.json({ error: 'The body is not a JSON object.' }, { status: 400, headers: JSON_HEADERS })
  const b = body as Record<string, unknown>
  if (typeof b.say !== 'string')
    return NextResponse.json({ error: 'say needs the move number, with your words after it if the move asks.' }, { status: 400, headers: JSON_HEADERS })
  if (typeof b.digest !== 'string')
    return NextResponse.json({ error: 'digest needs the state the card showed.' }, { status: 400, headers: JSON_HEADERS })
  const a = await playSayFor(player.id, game, b.say, b.digest.trim(), 'board-play-page')
  if ('error' in a)
    return NextResponse.json({ error: a.error }, { status: 400, headers: JSON_HEADERS })
  return NextResponse.json({ view: playCardView(a), isError: !!a.refused }, { headers: JSON_HEADERS })
}
