/**
 * @route GET /board/look/[id]
 * @entity SYSTEM
 * @description One Council Board look as its own phone-sized page, a stack of 5:7 cards holding the picture, the ask and the moves, so a link lands him ready to answer
 * @permissions owner (BOARD_OWNER_PLAYER_ID); a visitor with no sign-in is sent to /login and back
 * @agentDiscoverable false
 * @route POST /board/look/[id]
 * @description Fold this duplicate look into a chosen canonical look and compost the extra: the canonical look's `supersedes` names this one and this one is saved as composted, so both leave decision_queue and the store keeps the state
 * @permissions owner (BOARD_OWNER_PLAYER_ID), same-origin
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { foldLookInto, lookViewById } from '@/lib/board/look-app/look'
import { lookPageHtml, notFoundPage, validLookId } from '@/lib/board/look-app/link'

export const dynamic = 'force-dynamic'
const HTML = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }
const JSON_NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!(await isBoardOwner())) {
    if (await getCurrentPlayer())
      return new NextResponse('You are signed in as a different account from the board\'s owner.', { status: 403, headers: HTML })
    return NextResponse.redirect(new URL(`/login?returnTo=${encodeURIComponent(`/board/look/${id}`)}`, req.url))
  }
  if (!validLookId(id)) return new NextResponse(notFoundPage(id, 'That is not a look id.'), { status: 404, headers: HTML })
  const v = await lookViewById(id)
  if ('error' in v) return new NextResponse(notFoundPage(id, v.error), { status: 404, headers: HTML })
  return new NextResponse(lookPageHtml(v), { headers: HTML })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!(await isBoardOwner()))
    return NextResponse.json({ error: 'Sign in as the board owner to fold a look.' }, { status: 401, headers: JSON_NO_STORE })
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== req.nextUrl.host)
    return NextResponse.json({ error: 'Cross-site fold' }, { status: 403, headers: JSON_NO_STORE })
  if (!validLookId(id)) return NextResponse.json({ error: 'That is not a look id.' }, { status: 404, headers: JSON_NO_STORE })
  let body: { action?: unknown; into?: unknown } | null = null
  try { body = await req.json() } catch { /* refused below */ }
  if (!body || body.action !== 'fold')
    return NextResponse.json({ error: 'Expected {action: "fold", into: "<look id>"}' }, { status: 400, headers: JSON_NO_STORE })
  const into = typeof body.into === 'string' ? body.into.trim() : ''
  if (!validLookId(into))
    return NextResponse.json({ error: 'Choose the look to fold this one into.' }, { status: 400, headers: JSON_NO_STORE })
  const r = await foldLookInto(id, into)
  if (r.error) return NextResponse.json({ error: r.error }, { status: r.status ?? 400, headers: JSON_NO_STORE })
  return NextResponse.json({ ok: true, line: r.line, into }, { headers: JSON_NO_STORE })
}
