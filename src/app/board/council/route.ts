/**
 * @route GET /board/council
 * @entity SYSTEM
 * @description The Council Board, pushed from six-faces-council main and saving to bars-engine as board=council
 * @permissions owner (BOARD_OWNER_PLAYER_ID); others are sent to /login
 * @agentDiscoverable false
 */
import { NextRequest } from 'next/server'
import { serveBoard } from '../serve'
import { NextResponse } from 'next/server'
import { validLookId } from '@/lib/board/look-app/link'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  // /board/council?look=<id> lands on that look's own page, ready to answer.
  const look = req.nextUrl.searchParams.get('look')
  if (look && validLookId(look)) return NextResponse.redirect(new URL(`/board/look/${encodeURIComponent(look)}`, req.url))
  return serveBoard(req, 'council')
}
