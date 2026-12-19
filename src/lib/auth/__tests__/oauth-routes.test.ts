import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))

const found = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  playerId: 'p-oauth',
}))
vi.mock('@/lib/auth/oauth-users', () => ({
  findOrCreateOAuthPlayer: async (profile: Record<string, unknown>) => {
    found.calls.push(profile)
    return found.playerId
  },
}))

import { GET as start } from '@/app/api/auth/oauth/[provider]/route'
import { GET as callback } from '@/app/api/auth/oauth/[provider]/callback/route'
import { OAUTH_STATE_COOKIE } from '@/lib/auth/oauth-state'

const ORIGIN = 'https://board.test'
const ctx = (provider: string) => ({ params: Promise.resolve({ provider }) })

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function fakeIdToken(payload: Record<string, unknown>): string {
  return `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(payload)}.fake-signature`
}

function responseJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function startFlow(provider: 'google' | 'github', returnTo = '/connect/council') {
  const url = new URL(`/api/auth/oauth/${provider}`, ORIGIN)
  if (returnTo) url.searchParams.set('returnTo', returnTo)
  const res = await start(new NextRequest(url), ctx(provider))
  expect(res.status).toBe(302)
  const location = new URL(res.headers.get('location')!)
  const cookie = res.cookies.get(OAUTH_STATE_COOKIE)?.value
  expect(cookie).toBeTruthy()
  return { res, location, cookie: cookie! }
}

function callbackRequest(
  provider: 'google' | 'github',
  input: { code?: string; state?: string; cookie?: string; error?: string },
) {
  const url = new URL(`/api/auth/oauth/${provider}/callback`, ORIGIN)
  if (input.code) url.searchParams.set('code', input.code)
  if (input.state) url.searchParams.set('state', input.state)
  if (input.error) url.searchParams.set('error', input.error)
  return new NextRequest(url, {
    headers: input.cookie ? { cookie: `${OAUTH_STATE_COOKIE}=${input.cookie}` } : {},
  })
}

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = 'google-client'
  process.env.GOOGLE_CLIENT_SECRET = 'google-secret'
  process.env.GITHUB_CLIENT_ID = 'github-client'
  process.env.GITHUB_CLIENT_SECRET = 'github-secret'
  process.env.MCP_OAUTH_SECRET = 'oauth-test-secret-at-least-16-chars'
  delete process.env.PLAYER_SESSION_SECRET
  found.calls.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('OAuth start routes', () => {
  it('starts Google with PKCE, state, nonce and a short-lived state cookie', async () => {
    const { res, location, cookie } = await startFlow('google', '/connect/council')
    expect(location.origin).toBe('https://accounts.google.com')
    expect(location.pathname).toBe('/o/oauth2/v2/auth')
    expect(location.searchParams.get('client_id')).toBe('google-client')
    expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/oauth/google/callback`)
    expect(location.searchParams.get('response_type')).toBe('code')
    expect(location.searchParams.get('scope')).toBe('openid email profile')
    expect(location.searchParams.get('code_challenge_method')).toBe('S256')
    expect(location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(location.searchParams.get('state')).toBeTruthy()
    expect(location.searchParams.get('nonce')).toBeTruthy()
    expect(cookie.split('.')).toHaveLength(3)
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/SameSite=lax/i)
    expect(setCookie).toMatch(/Path=\/api\/auth\/oauth/i)
    expect(setCookie).toMatch(/Max-Age=600/i)
  })

  it('starts GitHub with read:user user:email and no nonce', async () => {
    const { location } = await startFlow('github', '/board/council/access')
    expect(location.origin).toBe('https://github.com')
    expect(location.pathname).toBe('/login/oauth/authorize')
    expect(location.searchParams.get('client_id')).toBe('github-client')
    expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/oauth/github/callback`)
    expect(location.searchParams.get('scope')).toBe('read:user user:email')
    expect(location.searchParams.get('state')).toBeTruthy()
    expect(location.searchParams.get('nonce')).toBeNull()
  })

  it('falls back to / for an unsafe returnTo and refuses unknown or unconfigured providers', async () => {
    const { location } = await startFlow('google', '//evil.example/steal')
    expect(location.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/oauth/google/callback`)
    const unknown = await start(new NextRequest(`${ORIGIN}/api/auth/oauth/nope`), ctx('nope'))
    expect(unknown.status).toBe(404)
    delete process.env.GITHUB_CLIENT_ID
    const off = await start(new NextRequest(`${ORIGIN}/api/auth/oauth/github`), ctx('github'))
    expect(off.status).toBe(503)
  })
})

describe('Google callback', () => {
  async function googleFlow(over: { claims?: Record<string, unknown>; nonce?: string; returnTo?: string } = {}) {
    const { location, cookie } = await startFlow('google', over.returnTo ?? '/connect/council')
    const state = location.searchParams.get('state')!
    const nonce = location.searchParams.get('nonce')!
    const tokenCalls: Array<{ url: string; body: string }> = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls.push({ url, body: String(init?.body ?? '') })
        return responseJson({ id_token: fakeIdToken({ nonce: over.nonce ?? nonce, sub: 'google-123' }) })
      }
      if (url.startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
        return responseJson({
          iss: 'https://accounts.google.com',
          aud: 'google-client',
          exp: Math.floor(Date.now() / 1000) + 3600,
          email: 'Invited@Example.com',
          email_verified: 'true',
          sub: 'google-123',
          name: 'Invited Person',
          ...over.claims,
        })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    return { state, cookie, tokenCalls }
  }

  it('verifies the code and identity, links the player, sets the session and clears state', async () => {
    const { state, cookie, tokenCalls } = await googleFlow()
    const res = await callback(callbackRequest('google', { code: 'google-code', state, cookie }), ctx('google'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/connect/council`)
    expect(found.calls).toEqual([{
      provider: 'google',
      providerAccountId: 'google-123',
      email: 'invited@example.com',
      name: 'Invited Person',
    }])
    expect(tokenCalls).toHaveLength(1)
    expect(tokenCalls[0].body).toContain('code=google-code')
    expect(tokenCalls[0].body).toContain('code_verifier=')
    expect(tokenCalls[0].body).toContain('client_secret=google-secret')
    expect(res.cookies.get('bars_player_id')?.value).toMatch(/^s1\./)
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/bars_player_id=s1\./)
    expect(setCookie).toMatch(/bars_oauth_state=;/)
    expect(setCookie).toMatch(/Max-Age=0/i)
  })

  it('refuses a mismatched state before calling the provider', async () => {
    const { cookie } = await googleFlow()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const res = await callback(callbackRequest('google', { code: 'google-code', state: 'wrong', cookie }), ctx('google'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_state`)
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/bars_oauth_state=;/)
    expect(setCookie).toMatch(/Max-Age=0/i)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(found.calls).toHaveLength(0)
  })

  it('refuses an unverified Google email', async () => {
    const { state, cookie } = await googleFlow({ claims: { email_verified: false } })
    const res = await callback(callbackRequest('google', { code: 'google-code', state, cookie }), ctx('google'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_failed`)
    expect(found.calls).toHaveLength(0)
  })

  it('refuses a Google identity with the wrong nonce', async () => {
    const { state, cookie } = await googleFlow({ nonce: 'not-the-start-nonce' })
    const res = await callback(callbackRequest('google', { code: 'google-code', state, cookie }), ctx('google'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_failed`)
    expect(found.calls).toHaveLength(0)
  })

  it('drops an unsafe returnTo and lands on /', async () => {
    const { state, cookie } = await googleFlow({ returnTo: '//evil.example/steal' })
    const res = await callback(callbackRequest('google', { code: 'google-code', state, cookie }), ctx('google'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`)
  })

  it('rejects a backslash returnTo through /\\evil.example and lands on /', async () => {
    const { state, cookie } = await googleFlow({ returnTo: '/\\evil.example/steal' })
    const res = await callback(callbackRequest('google', { code: 'google-code', state, cookie }), ctx('google'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`)
  })

  it('sends a provider denial back to login and keeps safe returnTo for signed-in flow', async () => {
    const started = await startFlow('google')
    const state = started.location.searchParams.get('state')!
    const denied = await callback(callbackRequest('google', { error: 'access_denied', state, cookie: started.cookie }), ctx('google'))
    expect(denied.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_denied`)

    const second = await googleFlow()
    const res = await callback(callbackRequest('google', { code: 'google-code', state: second.state, cookie: second.cookie }), ctx('google'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/connect/council`)
  })
})

describe('GitHub callback', () => {
  async function githubFlow(emails: Array<Record<string, unknown>>) {
    const { location, cookie } = await startFlow('github')
    const state = location.searchParams.get('state')!
    const calls: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url === 'https://github.com/login/oauth/access_token') return responseJson({ access_token: 'gh-token' })
      if (url === 'https://api.github.com/user') return responseJson({ id: 4242, login: 'octo', name: null })
      if (url === 'https://api.github.com/user/emails') return responseJson(emails)
      throw new Error(`unexpected fetch ${url}`)
    })
    return { state, cookie, calls }
  }

  it('uses the verified primary GitHub email and rejects an unverified primary', async () => {
    const { state, cookie, calls } = await githubFlow([
      { email: 'unverified@example.com', primary: true, verified: false },
      { email: 'verified@example.com', primary: false, verified: true },
      { email: 'primary@example.com', primary: true, verified: true },
    ])
    const res = await callback(callbackRequest('github', { code: 'gh-code', state, cookie }), ctx('github'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/connect/council`)
    expect(found.calls).toEqual([{
      provider: 'github',
      providerAccountId: '4242',
      email: 'primary@example.com',
      name: 'octo',
    }])
    expect(calls).toContain('https://api.github.com/user/emails')
    expect(res.cookies.get('bars_player_id')?.value).toMatch(/^s1\./)

    const bad = await githubFlow([{ email: 'unverified@example.com', primary: true, verified: false }])
    const badRes = await callback(callbackRequest('github', { code: 'gh-code', state: bad.state, cookie: bad.cookie }), ctx('github'))
    expect(badRes.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_failed`)
    expect(found.calls).toHaveLength(1)
  })

  it('refuses a callback without the state cookie', async () => {
    const res = await callback(callbackRequest('github', { code: 'gh-code', state: 'some-state' }), ctx('github'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?error=oauth_state`)
    expect(found.calls).toHaveLength(0)
  })
})
