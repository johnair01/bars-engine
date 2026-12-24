/**
 * @route GET /board/look/[id]
 * @entity SYSTEM
 * @description One Council Board look as its own phone-sized page, a stack of 5:7 cards holding the picture, the ask and the moves, so a link lands him ready to answer
 * @permissions owner (BOARD_OWNER_PLAYER_ID); a visitor with no sign-in is sent to /login and back
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { lookViewById } from '@/lib/board/look-app/look'
import { lookPageHtml, notFoundPage, validLookId } from '@/lib/board/look-app/link'

export const dynamic = 'force-dynamic'
const HTML = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }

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
