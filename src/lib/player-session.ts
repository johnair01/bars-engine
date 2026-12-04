/**
 * Signed player sessions.
 *
 * The `bars_player_id` cookie used to hold a player's id as plain text. It now holds a signed value:
 *
 *   s1.<player id, base64url>.<expiry, unix seconds>.<HMAC-SHA256 of the first three parts, base64url>
 *
 * Every place that sets the cookie goes through `setPlayerSessionCookie` (or `playerSessionCookie` for a response
 * object). `src/proxy.ts` checks the signature on every request and hands the app the bare player id, so the many
 * readers of `cookies().get('bars_player_id')` keep working unchanged. A cookie that is unsigned, altered, expired or
 * signed with another key never reaches them: the proxy removes it from the request and clears it in the browser.
 *
 * The key: PLAYER_SESSION_SECRET when set; otherwise derived from a secret the deployment already holds
 * (MCP_OAUTH_SECRET, else COUNCIL_MENU_TOKEN), so production needs no new setting. Rotating the secret signs everyone
 * out. With no secret at all nothing verifies and signing throws: sign-in fails closed rather than trusting a cookie.
 *
 * Kept free of database and `next/headers` imports so the proxy can load it.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export const PLAYER_SESSION_COOKIE = 'bars_player_id'
export const PLAYER_SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days

const VERSION = 's1'
const MIN_SECRET_LENGTH = 16

function sessionKey(): Buffer | null {
  const base = process.env.PLAYER_SESSION_SECRET || process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  if (base.length < MIN_SECRET_LENGTH) return null
  return createHmac('sha256', base).update('bars-engine player-session v1').digest()
}

export const playerSessionConfigured = () => sessionKey() !== null

const nowSeconds = () => Math.floor(Date.now() / 1000)

function mac(key: Buffer, payload: string): string {
  return createHmac('sha256', key).update(payload).digest('base64url')
}

/** A signed session value for this player, good for `maxAgeSeconds`. Throws when no signing secret is configured. */
export function signPlayerSession(playerId: string, maxAgeSeconds = PLAYER_SESSION_MAX_AGE, now = nowSeconds()): string {
  const key = sessionKey()
  if (!key) throw new Error('Sign-in is not configured on this server (no session secret).')
  if (!playerId) throw new Error('signPlayerSession: empty player id')
  const payload = `${VERSION}.${Buffer.from(playerId, 'utf8').toString('base64url')}.${now + maxAgeSeconds}`
  return `${payload}.${mac(key, payload)}`
}

/** The player id a session value names, or null when it is unsigned, altered, expired or the key is missing. */
export function verifyPlayerSession(value: string | null | undefined, now = nowSeconds()): string | null {
  if (!value) return null
  const key = sessionKey()
  if (!key) return null
  const parts = value.split('.')
  if (parts.length !== 4 || parts[0] !== VERSION) return null
  const [version, encodedId, expiry, signature] = parts
  if (!/^\d{1,12}$/.test(expiry) || Number(expiry) <= now) return null
  const expected = Buffer.from(mac(key, `${version}.${encodedId}.${expiry}`))
  const given = Buffer.from(signature)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  const playerId = Buffer.from(encodedId, 'base64url').toString('utf8')
  return playerId && !/[;,\s]/.test(playerId) ? playerId : null
}

/**
 * The player id a `bars_player_id` value names, for code that reads the cookie itself. After the proxy the value is
 * the bare id; a signed value still seen here was set earlier in this same request (a sign-in action that goes on to
 * read the player), so it is verified rather than trusted.
 */
export function playerIdFromSessionValue(value: string | null | undefined): string | null {
  if (!value) return null
  return value.startsWith(`${VERSION}.`) ? verifyPlayerSession(value) : value
}

/** Cookie options shared by every place that signs a player in. */
export function playerSessionCookieOptions(maxAgeSeconds = PLAYER_SESSION_MAX_AGE) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  }
}

/** Name, signed value and options, ready for `cookies().set(...)` or `response.cookies.set(...)`. */
export function playerSessionCookie(playerId: string, maxAgeSeconds = PLAYER_SESSION_MAX_AGE) {
  return {
    name: PLAYER_SESSION_COOKIE,
    value: signPlayerSession(playerId, maxAgeSeconds),
    ...playerSessionCookieOptions(maxAgeSeconds),
  }
}

type CookieSetter = { set: (cookie: ReturnType<typeof playerSessionCookie>) => unknown }

/** Signs the player in on a cookie store (`await cookies()`) or a response's cookies. */
export function setPlayerSessionCookie(store: CookieSetter, playerId: string, maxAgeSeconds = PLAYER_SESSION_MAX_AGE) {
  store.set(playerSessionCookie(playerId, maxAgeSeconds))
}

/**
 * The request's Cookie header with every `bars_player_id` pair replaced by the verified player id, or removed when
 * none verifies. Returns whether a session cookie was present and the id that verified.
 */
export function rewriteSessionCookieHeader(header: string | null): { header: string; present: boolean; playerId: string | null } {
  if (!header) return { header: '', present: false, playerId: null }
  const kept: string[] = []
  const values: string[] = []
  for (const pair of header.split(';')) {
    const trimmed = pair.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    const name = eq === -1 ? trimmed : trimmed.slice(0, eq).trim()
    if (name === PLAYER_SESSION_COOKIE) {
      let raw = eq === -1 ? '' : trimmed.slice(eq + 1).trim()
      if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) raw = raw.slice(1, -1)
      values.push(raw)
    } else {
      kept.push(trimmed)
    }
  }
  if (values.length === 0) return { header, present: false, playerId: null }
  // A browser can hold more than one (an old unsigned cookie on a sub-path next to a new signed one). Unsigned ones are
  // ignored; signed ones must all name the same player, otherwise none is trusted.
  const ids = Array.from(new Set(values.map((v) => verifyPlayerSession(v)).filter((id): id is string => id !== null)))
  const playerId = ids.length === 1 ? ids[0] : null
  if (playerId) kept.push(`${PLAYER_SESSION_COOKIE}=${playerId}`)
  return { header: kept.join('; '), present: true, playerId }
}
