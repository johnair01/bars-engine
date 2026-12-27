import { NextRequest, NextResponse } from 'next/server'
import { safeReturnUrl } from '@/lib/safe-return-to'
import { createOAuthState, OAUTH_STATE_COOKIE, oauthStateCookieOptions, oauthStateConfigured } from '@/lib/auth/oauth-state'
import { isOAuthProvider, providerAuthUrl, providerConfig } from '@/lib/auth/oauth-providers'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Start Google or GitHub sign-in. Sets a short-lived signed state cookie and redirects to the provider. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params
  if (!isOAuthProvider(provider)) return NextResponse.json({ error: 'Unknown sign-in provider.' }, { status: 404 })
  if (!providerConfig(provider)) return NextResponse.json({ error: `${provider} sign-in is not configured.` }, { status: 503 })
  if (!oauthStateConfigured()) return NextResponse.json({ error: 'Sign-in is not configured on this server.' }, { status: 503 })

  const rawReturnTo = req.nextUrl.searchParams.get('returnTo') || '/'
  const safe = safeReturnUrl(rawReturnTo, req.nextUrl.origin)
  const returnTo = safe.pathname + safe.search
  const { payload, cookie, codeChallenge, nonce } = createOAuthState(provider, returnTo)
  const redirectUri = new URL(`/api/auth/oauth/${provider}/callback`, req.nextUrl.origin).toString()
  const target = providerAuthUrl(provider, { state: payload.state, nonce, codeChallenge, redirectUri })
  if (!target) return NextResponse.json({ error: `${provider} sign-in is not configured.` }, { status: 503 })

  const response = NextResponse.redirect(target, 302)
  response.cookies.set(OAUTH_STATE_COOKIE, cookie, oauthStateCookieOptions())
  return response
}
