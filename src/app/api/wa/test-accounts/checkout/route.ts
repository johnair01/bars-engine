/**
 * @route GET /api/wa/test-accounts/checkout
 * @entity PLAYER
 * @description Confirms that the current browser session belongs to a disposable WA test player before an agent
 *   reports a signed-in playtest. Does not create a player, grant inventory or perform a game move.
 * @permissions Signed player cookie for a wa-test-<hex>@test.invalid account; no Admin API token shortcut.
 * @agentDiscoverable false
 */
import { cookies } from 'next/headers'
import { db } from '@/lib/db'
import { PLAYER_SESSION_COOKIE, playerIdFromSessionValue } from '@/lib/player-session'
import { isTestAccountEmail } from '@/lib/wa/test-accounts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const cookieStore = await cookies()
  const playerId = playerIdFromSessionValue(cookieStore.get(PLAYER_SESSION_COOKIE)?.value)
  if (!playerId) return Response.json({ ok: false, error: 'sign in as a disposable test player' }, { status: 401 })

  const player = await db.player.findUnique({
    where: { id: playerId },
    select: { id: true, name: true, contactType: true, account: { select: { email: true } } },
  })
  const email = player?.account?.email ?? ''
  if (!player || player.contactType !== 'email' || !isTestAccountEmail(email)) {
    return Response.json({ ok: false, error: 'current session is not a disposable test player' }, { status: 403 })
  }

  return Response.json(
    { ok: true, playerId: player.id, name: player.name, email },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
