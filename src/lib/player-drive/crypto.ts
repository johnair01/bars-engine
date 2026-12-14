/**
 * Sealing for a player's Google refresh token and signing for the OAuth state.
 * Key: PLAYER_DRIVE_TOKEN_KEY, 32 bytes as base64 (openssl rand -base64 32). Never in code.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export function loadKey(raw: string | undefined): Buffer {
  if (!raw) throw new Error('PLAYER_DRIVE_TOKEN_KEY is not set')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new Error('PLAYER_DRIVE_TOKEN_KEY must be 32 bytes, base64-encoded')
  return key
}

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext>, all base64url. */
export function sealToken(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv, c.getAuthTag(), ct].map((p, i) => (i === 0 ? p : (p as Buffer).toString('base64url'))).join('.')
}

export function openToken(sealed: string, key: Buffer): string {
  const [v, iv, tag, ct] = sealed.split('.')
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Unreadable sealed token')
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8')
}

const STATE_TTL_MS = 10 * 60 * 1000

function stateKey(key: Buffer): Buffer {
  return createHmac('sha256', key).update('player-drive-state-v1').digest()
}

/** state = <playerId>.<expiryMs>.<nonce>.<hmac>; binds the consent round trip to one player. */
export function signState(playerId: string, key: Buffer, now = Date.now()): string {
  const body = `${playerId}.${now + STATE_TTL_MS}.${randomBytes(8).toString('base64url')}`
  const mac = createHmac('sha256', stateKey(key)).update(body).digest('base64url')
  return `${body}.${mac}`
}

export function verifyState(state: string | null, playerId: string, key: Buffer, now = Date.now()): boolean {
  if (!state) return false
  const i = state.lastIndexOf('.')
  if (i < 0) return false
  const body = state.slice(0, i)
  const mac = Buffer.from(state.slice(i + 1))
  const want = Buffer.from(createHmac('sha256', stateKey(key)).update(body).digest('base64url'))
  if (mac.length !== want.length || !timingSafeEqual(mac, want)) return false
  const [pid, exp] = body.split('.')
  return pid === playerId && Number(exp) > now
}
