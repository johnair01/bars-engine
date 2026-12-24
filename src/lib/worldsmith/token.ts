/**
 * Worldsmith submit key: the credential a sandboxed /live workshop page holds so an author can file a Council ticket.
 *
 * A /live page runs in an opaque origin and cannot send the player's sign-in cookie (src/lib/live/store.ts, LIVE_CSP),
 * and it must never hold a Council or MCP token in public JS. So a signed-in admin or board owner mints this key on a
 * normal bars-engine page (/worldsmith/key), and it reaches the workshop in a URL fragment, which no server ever sees.
 * The key names the player, expires in 7 days, and the only thing it opens is /api/worldsmith/tickets.
 *
 *   ws1.<player id, base64url>.<expiry, unix seconds>.<HMAC-SHA256 of the first three parts, base64url>
 *
 * It is signed with a key derived apart from the session key, so a submit key is never a session cookie. Rotating the
 * deployment secret retires every key. With no secret configured nothing verifies and minting throws.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const VERSION = 'ws1'
export const WORLDSMITH_KEY_MAX_AGE = 60 * 60 * 24 * 7

function key(): Buffer | null {
  const base = process.env.PLAYER_SESSION_SECRET || process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  return base.length < 16 ? null : createHmac('sha256', base).update('bars-engine worldsmith-submit v1').digest()
}
const mac = (k: Buffer, payload: string) => createHmac('sha256', k).update(payload).digest('base64url')
const nowSeconds = () => Math.floor(Date.now() / 1000)

export function signWorldsmithKey(playerId: string, maxAge = WORLDSMITH_KEY_MAX_AGE, now = nowSeconds()): string {
  const k = key()
  if (!k) throw new Error('No signing secret is configured on this server.')
  if (!playerId) throw new Error('signWorldsmithKey: empty player id')
  const payload = `${VERSION}.${Buffer.from(playerId, 'utf8').toString('base64url')}.${now + maxAge}`
  return `${payload}.${mac(k, payload)}`
}

/** The player id a key names, or null when it is malformed, altered, expired or the secret is missing. */
export function verifyWorldsmithKey(value: string | null | undefined, now = nowSeconds()): string | null {
  const k = key()
  if (!value || !k) return null
  const parts = value.split('.')
  if (parts.length !== 4 || parts[0] !== VERSION) return null
  const [version, encodedId, expiry, signature] = parts
  if (!/^\d{1,12}$/.test(expiry) || Number(expiry) <= now) return null
  const expected = Buffer.from(mac(k, `${version}.${encodedId}.${expiry}`))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  const id = Buffer.from(encodedId, 'base64url').toString('utf8')
  return id || null
}
