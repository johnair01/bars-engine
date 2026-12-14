/**
 * @route POST /api/player-drive/revoke
 * @description Player withdraws consent: revokes the token at Google and marks the grant revoked.
 * @permissions authenticated player
 */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { openToken } from '@/lib/player-drive/crypto'
import { revokeToken } from '@/lib/player-drive/google'

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return new Response(null, { status: 403 })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  let d
  try {
    d = liveDeps(new URL(request.url).origin)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 })
  }
  const grant = await db.playerDriveGrant.findUnique({ where: { playerId: player.id } })
  if (!grant || grant.revokedAt) return NextResponse.json({ revoked: true })
  try {
    await revokeToken(d.fetch, openToken(grant.encryptedRefreshToken, d.key))
  } catch {
    /* still mark revoked locally: the player's intent wins */
  }
  await db.playerDriveGrant.update({ where: { playerId: player.id }, data: { revokedAt: new Date(), encryptedRefreshToken: '' } })
  return NextResponse.json({ revoked: true })
}
