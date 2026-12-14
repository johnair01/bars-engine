import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { openToken } from '@/lib/player-drive/crypto'
import { accessTokenFor } from '@/lib/player-drive/google'

/** @route POST /api/player-drive/picker
 * @permissions signed-in grant owner. Only Google's short-lived Picker bearer reaches the host.
 */
export async function POST(req: Request) {
  const origin = new URL(req.url).origin
  if (req.headers.get('origin') !== origin || req.headers.get('x-picker') !== '1')
    return new Response(null, { status: 403 })
  const player = await getCurrentPlayer()
  if (!player) return new Response(null, { status: 401 })
  const key = process.env.GOOGLE_PICKER_API_KEY
  const appId = process.env.GOOGLE_PICKER_APP_ID
  if (!key || !appId) return Response.json({ error: 'Picker is not configured' }, { status: 503 })
  try {
    const d = liveDeps(origin)
    const grant = await d.store.grantFor(player.id)
    if (!grant || grant.revokedAt) return new Response(null, { status: 403 })
    const token = await accessTokenFor(d.fetch, d.cfg, openToken(grant.encryptedRefreshToken, d.key))
    return Response.json({ token, key, appId }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return Response.json({ error: 'Reconnect Drive' }, { status: 502 })
  }
}
