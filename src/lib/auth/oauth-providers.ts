import type { OAuthProvider } from './oauth-state'

export type OAuthProfile = {
  provider: OAuthProvider
  providerAccountId: string
  email: string
  name: string | null
}

export type ProviderConfig = { clientId: string; clientSecret: string }

export function providerConfig(provider: OAuthProvider): ProviderConfig | null {
  const clientId = provider === 'google' ? process.env.GOOGLE_CLIENT_ID : process.env.GITHUB_CLIENT_ID
  const clientSecret = provider === 'google' ? process.env.GOOGLE_CLIENT_SECRET : process.env.GITHUB_CLIENT_SECRET
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

export function oauthProvidersConfigured(): { google: boolean; github: boolean } {
  return { google: !!providerConfig('google'), github: !!providerConfig('github') }
}

export function isOAuthProvider(value: string): value is OAuthProvider {
  return value === 'google' || value === 'github'
}

export function providerAuthUrl(
  provider: OAuthProvider,
  input: { state: string; nonce?: string; codeChallenge: string; redirectUri: string },
): string | null {
  const config = providerConfig(provider)
  if (!config) return null
  if (provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.searchParams.set('client_id', config.clientId)
    url.searchParams.set('redirect_uri', input.redirectUri)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('scope', 'openid email profile')
    url.searchParams.set('state', input.state)
    url.searchParams.set('nonce', input.nonce ?? '')
    url.searchParams.set('code_challenge', input.codeChallenge)
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('access_type', 'online')
    url.searchParams.set('prompt', 'select_account')
    return url.toString()
  }
  const url = new URL('https://github.com/login/oauth/authorize')
  url.searchParams.set('client_id', config.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('scope', 'read:user user:email')
  url.searchParams.set('state', input.state)
  return url.toString()
}

type ExchangeResult = { ok: true; profile: OAuthProfile } | { ok: false; error: string }

function jwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1]
  if (!part) return null
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

async function exchangeGoogle(input: { code: string; codeVerifier: string; redirectUri: string; nonce?: string }): Promise<ExchangeResult> {
  const config = providerConfig('google')
  if (!config) return { ok: false, error: 'Google sign-in is not configured.' }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      code: input.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: input.codeVerifier,
    }),
    signal: AbortSignal.timeout(10000),
  })
  if (!tokenRes.ok) return { ok: false, error: 'Google did not accept the sign-in code.' }
  const token = (await tokenRes.json().catch(() => null)) as { id_token?: string } | null
  const idToken = token?.id_token
  if (!idToken) return { ok: false, error: 'Google returned no identity token.' }
  const infoRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  if (!infoRes.ok) return { ok: false, error: 'Google could not verify the identity token.' }
  const info = (await infoRes.json().catch(() => null)) as Record<string, unknown> | null
  if (!info) return { ok: false, error: 'Google returned an unreadable identity token.' }
  const iss = String(info.iss ?? '')
  const verifiedIssuer = iss === 'accounts.google.com' || iss === 'https://accounts.google.com'
  const aud = String(info.aud ?? '')
  const exp = Number(info.exp ?? 0)
  const email = String(info.email ?? '').trim().toLowerCase()
  const verified = info.email_verified === true || info.email_verified === 'true'
  const sub = String(info.sub ?? '')
  const payload = jwtPayload(idToken)
  const nonceOk = !input.nonce || (payload && payload.nonce === input.nonce)
  if (!verifiedIssuer || aud !== config.clientId || !Number.isFinite(exp) || exp * 1000 <= Date.now() || !verified || !email || !sub || !nonceOk) {
    return { ok: false, error: 'Google identity could not be verified.' }
  }
  return {
    ok: true,
    profile: {
      provider: 'google',
      providerAccountId: sub,
      email,
      name: typeof info.name === 'string' ? info.name : null,
    },
  }
}

async function exchangeGitHub(input: { code: string; redirectUri: string }): Promise<ExchangeResult> {
  const config = providerConfig('github')
  if (!config) return { ok: false, error: 'GitHub sign-in is not configured.' }
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      code: input.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: input.redirectUri,
    }),
    signal: AbortSignal.timeout(10000),
  })
  if (!tokenRes.ok) return { ok: false, error: 'GitHub did not accept the sign-in code.' }
  const token = (await tokenRes.json().catch(() => null)) as { access_token?: string } | null
  if (!token?.access_token) return { ok: false, error: 'GitHub returned no access token.' }
  const headers = {
    authorization: `Bearer ${token.access_token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'bars-engine',
  }
  const [userRes, emailRes] = await Promise.all([
    fetch('https://api.github.com/user', { headers, signal: AbortSignal.timeout(10000) }),
    fetch('https://api.github.com/user/emails', { headers, signal: AbortSignal.timeout(10000) }),
  ])
  if (!userRes.ok || !emailRes.ok) return { ok: false, error: 'GitHub could not read the account email.' }
  const user = (await userRes.json().catch(() => null)) as { id?: number; login?: string; name?: string | null } | null
  const emails = (await emailRes.json().catch(() => null)) as Array<{ email?: string; primary?: boolean; verified?: boolean }> | null
  const email = Array.isArray(emails)
    ? emails.find((e) => e.primary === true && e.verified === true && typeof e.email === 'string')
    : undefined
  if (!user?.id || !email?.email) return { ok: false, error: 'GitHub has no verified primary email for this account.' }
  return {
    ok: true,
    profile: {
      provider: 'github',
      providerAccountId: String(user.id),
      email: email.email.trim().toLowerCase(),
      name: user.name || user.login || null,
    },
  }
}

export async function exchangeProviderCode(
  provider: OAuthProvider,
  input: { code: string; codeVerifier: string; redirectUri: string; nonce?: string },
): Promise<ExchangeResult> {
  try {
    return provider === 'google' ? await exchangeGoogle(input) : await exchangeGitHub(input)
  } catch {
    return { ok: false, error: 'The sign-in provider did not answer.' }
  }
}
