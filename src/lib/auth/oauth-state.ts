import { createHmac, randomBytes } from 'node:crypto'
import { signJwt, verifyJwt, type JwtPayload } from '@/lib/wa/jwt'
import { pkceChallenge } from '@/lib/wa/jwt'

export const OAUTH_STATE_COOKIE = 'bars_oauth_state'
export const OAUTH_STATE_TTL_SECONDS = 10 * 60

export type OAuthProvider = 'google' | 'github'
export type OAuthState = {
  provider: OAuthProvider
  state: string
  nonce?: string
  codeVerifier: string
  returnTo: string
}

function stateKey(): string {
  const base = process.env.PLAYER_SESSION_SECRET || process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  if (base.length < 16) return ''
  return createHmac('sha256', base).update('bars-engine oauth-state v1').digest('base64url')
}

export const oauthStateConfigured = () => stateKey() !== ''

export function oauthStateCookieOptions(maxAge = OAUTH_STATE_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/api/auth/oauth',
    maxAge,
  }
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export function createOAuthState(provider: OAuthProvider, returnTo: string): { payload: OAuthState; cookie: string; codeChallenge: string; nonce?: string } {
  const key = stateKey()
  if (!key) throw new Error('OAuth state signing is not configured.')
  const codeVerifier = randomToken(48)
  const nonce = provider === 'google' ? randomToken(24) : undefined
  const payload: OAuthState = { provider, state: randomToken(24), nonce, codeVerifier, returnTo }
  const jwt = signJwt({ ...payload, typ: 'state', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + OAUTH_STATE_TTL_SECONDS }, key)
  return { payload, cookie: jwt, codeChallenge: pkceChallenge(codeVerifier), nonce }
}

export function readOAuthState(cookieValue: string | undefined, provider: OAuthProvider, returnedState: string | null): OAuthState | null {
  const key = stateKey()
  if (!key || !cookieValue || !returnedState) return null
  const result = verifyJwt(cookieValue, key, { clockToleranceSeconds: 0 })
  if (!result.ok) return null
  const p = result.payload as JwtPayload & Partial<OAuthState> & { typ?: string }
  if (p.typ !== 'state' || p.provider !== provider || p.state !== returnedState || typeof p.codeVerifier !== 'string' || typeof p.returnTo !== 'string') return null
  return {
    provider,
    state: p.state,
    nonce: typeof p.nonce === 'string' ? p.nonce : undefined,
    codeVerifier: p.codeVerifier,
    returnTo: p.returnTo,
  }
}
