import { NextRequest, NextResponse } from 'next/server'
import { safeReturnUrl } from '@/lib/safe-return-to'
import { playerSessionCookie } from '@/lib/player-session'
import { readOAuthState, OAUTH_STATE_COOKIE, oauthStateCookieOptions, type OAuthProvider } from '@/lib/auth/oauth-state'
import { exchangeProviderCode, isOAuthProvider } from '@/lib/auth/oauth-providers'
import { findOrCreateOAuthPlayer } from '@/lib/auth/oauth-users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function signInFailed(origin: string, code: string): NextResponse {
  const url = new URL('/login', origin)
  url.searchParams.set('error', code)
  const response = NextResponse.redirect(url, 302)
  response.cookies.set(OAUTH_STATE_COOKIE, '', { ...oauthStateCookieOptions(0), maxAge: 0 })
  return response
}

/** Finish Google or GitHub sign-in: verify state, exchange the code, link the account, and set the session cookie. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  const origin = req.nextUrl.origin
  if (!isOAuthProvider(provider)) return NextResponse.json({ error: 'Unknown sign-in provider.' }, { status: 404 })
  const p: OAuthProvider = provider

  const cookie = req.cookies.get(OAUTH_STATE_COOKIE)?.value
  const state = readOAuthState(cookie, p, req.nextUrl.searchParams.get('state'))
  if (!state) return signInFailed(origin, 'oauth_state')
  if (req.nextUrl.searchParams.get('error')) return signInFailed(origin, 'oauth_denied')
  const code = req.nextUrl.searchParams.get('code')
  if (!code) return signInFailed(origin, 'oauth_failed')

  const redirectUri = new URL(`/api/auth/oauth/${p}/callback`, origin).toString()
  const exchanged = await exchangeProviderCode(p, {
    code,
    codeVerifier: state.codeVerifier,
    redirectUri,
    nonce: state.nonce,
  })
  if (!exchanged.ok) return signInFailed(origin, 'oauth_failed')

  let playerId: string
  try {
    playerId = await findOrCreateOAuthPlayer(exchanged.profile)
  } catch {
    return signInFailed(origin, 'oauth_account')
  }

  const response = NextResponse.redirect(safeReturnUrl(state.returnTo, origin), 302)
  response.cookies.set(playerSessionCookie(playerId))
  response.cookies.set(OAUTH_STATE_COOKIE, '', { ...oauthStateCookieOptions(0), maxAge: 0 })
  return response
}
