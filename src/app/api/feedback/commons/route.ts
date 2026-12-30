/** Read only the current player's latest report status for this Commons object. */
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { authorStamp } from '@/lib/board/author'
import { commonsTarget } from '@/lib/live/commons-account-bridge'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }

export async function GET(req: Request) {
  const actor = await getCurrentPlayer()
  if (!actor) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  const target = new URL(req.url).searchParams.get('target')
  if (!commonsTarget(target)) return NextResponse.json({ error: 'Unknown exhibit' }, { status: 400, headers })
  const who = authorStamp({ via: 'oauth', playerId: actor.id, clientId: 'browser-session' })
  const ticket = await db.workTicket.findFirst({
    where: { AND: [
      { basis: { path: ['postedAs'], equals: who } },
      { basis: { path: ['surface'], equals: 'commons-' + target } },
      { basis: { path: ['basis'], equals: 'feedback' } },
    ] },
    orderBy: { createdAt: 'desc' }, select: { id: true, state: true, updatedAt: true },
  })
  return NextResponse.json({ ok: true, ticket }, { headers })
}
