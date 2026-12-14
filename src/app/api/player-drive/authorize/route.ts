/**
 * @route GET /api/player-drive/authorize
 * @description Sends the signed-in player to Google's consent screen (drive.file only).
 * @permissions authenticated player
 */
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { signState } from '@/lib/player-drive/crypto'
import { consentUrl } from '@/lib/player-drive/google'

export async function GET(request: Request) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  let d
  try {
    d = liveDeps(new URL(request.url).origin)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 })
  }
  return NextResponse.redirect(consentUrl(d.cfg, signState(player.id, d.key)))
}
