/**
 * @route GET /api/player-drive/callback
 * @description Google redirects here after consent. Verifies the signed state against the signed-in
 *   player, exchanges the code, and stores the refresh token sealed (AES-256-GCM).
 * @permissions authenticated player
 */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { sealToken, verifyState } from '@/lib/player-drive/crypto'
import { exchangeCode } from '@/lib/player-drive/google'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  let d
  try {
    d = liveDeps(url.origin)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 })
  }
  if (url.searchParams.get('error')) {
    return NextResponse.redirect(new URL('/player-drive?drive=declined', url.origin))
  }
  if (!verifyState(url.searchParams.get('state'), player.id, d.key)) {
    return NextResponse.json({ error: 'Consent state did not match this player' }, { status: 400 })
  }
  const code = url.searchParams.get('code')
  if (!code) return NextResponse.json({ error: 'No code from Google' }, { status: 400 })
  try {
    const { refreshToken, scope } = await exchangeCode(d.fetch, d.cfg, code)
    const encryptedRefreshToken = sealToken(refreshToken, d.key)
    await db.playerDriveGrant.upsert({
      where: { playerId: player.id },
      create: { playerId: player.id, encryptedRefreshToken, scope },
      update: { encryptedRefreshToken, scope, revokedAt: null },
    })
  } catch (e) {
    return NextResponse.json({ error: 'Drive connection failed' }, { status: 502 })
  }
  return NextResponse.redirect(new URL('/player-drive?drive=connected', url.origin))
}
