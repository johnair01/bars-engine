// A signed `bars_player_id` value for a local browser run (shot.mjs, tools/foundry/ops/browser_verify.mjs). Same
// format and key derivation as src/lib/player-session.ts. Local only: it refuses any host but localhost / 127.0.0.1,
// and its default secret is the one scripts/local/dev.sh gives the local server.
import { createHmac } from 'node:crypto'

export const LOCAL_SESSION_SECRET = 'bars-engine-local-session-secret-not-for-production'

export function localSessionCookieValue(playerId, baseUrl, maxAgeSeconds = 60 * 60 * 24) {
  const host = new URL(baseUrl).hostname
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) && !host.endsWith('.localhost')) {
    throw new Error(`refusing to sign a session for ${host}: local runs only`)
  }
  const base = process.env.PLAYER_SESSION_SECRET || LOCAL_SESSION_SECRET
  const key = createHmac('sha256', base).update('bars-engine player-session v1').digest()
  const payload = `s1.${Buffer.from(playerId, 'utf8').toString('base64url')}.${Math.floor(Date.now() / 1000) + maxAgeSeconds}`
  return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`
}
