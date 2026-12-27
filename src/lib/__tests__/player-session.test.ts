import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { NextRequest } from 'next/server'

// Safe fixtures only: made-up player ids and a throwaway test secret.
const SECRET = 'unit-test-session-secret-0123456789'
const state = { cookie: undefined as string | undefined }

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (k: string) => (k === 'bars_player_id' && state.cookie !== undefined ? { value: state.cookie } : undefined) }),
}))
vi.mock('@/lib/db', () => ({
  db: {
    player: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id === 'fixture-admin') return { id: 'fixture-admin', roles: [{ role: { key: 'admin' } }] }
        if (where.id === 'fixture-member') return { id: 'fixture-member', roles: [] }
        return null
      },
    },
  },
}))

import {
  playerIdFromSessionValue,
  playerSessionCookie,
  rewriteSessionCookieHeader,
  signPlayerSession,
  verifyPlayerSession,
} from '@/lib/player-session'
import { proxy } from '@/proxy'
import { getCurrentPlayer } from '@/lib/auth'

const ENV_KEYS = ['PLAYER_SESSION_SECRET', 'MCP_OAUTH_SECRET', 'COUNCIL_MENU_TOKEN'] as const
const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k] }
  process.env.PLAYER_SESSION_SECRET = SECRET
  state.cookie = undefined
})
afterEach(() => {
  for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
})

/** What the app sees after the proxy: the cookie value a reader of `bars_player_id` gets. */
function afterProxy(cookieHeader: string) {
  const res = proxy(new NextRequest('http://localhost/somewhere', { headers: { cookie: cookieHeader } }))
  const override = res.headers.get('x-middleware-request-cookie') ?? ''
  const match = /(?:^|;\s*)bars_player_id=([^;]*)/.exec(override)
  return { value: match ? match[1] : undefined, cleared: /bars_player_id=;/.test(res.headers.get('set-cookie') ?? ''), override }
}

describe('signed player sessions', () => {
  it('accepts a valid session and returns its player id', () => {
    expect(verifyPlayerSession(signPlayerSession('fixture-member'))).toBe('fixture-member')
  })

  it('rejects an unsigned raw player id (the old cookie format)', () => {
    expect(verifyPlayerSession('fixture-admin')).toBeNull()
  })

  it('rejects a session whose player id was swapped', () => {
    const [v, , exp, sig] = signPlayerSession('fixture-member').split('.')
    const swapped = `${v}.${Buffer.from('fixture-admin').toString('base64url')}.${exp}.${sig}`
    expect(verifyPlayerSession(swapped)).toBeNull()
  })

  it('rejects a session whose expiry or signature was altered', () => {
    const [v, id, exp, sig] = signPlayerSession('fixture-member').split('.')
    expect(verifyPlayerSession(`${v}.${id}.${Number(exp) + 999999}.${sig}`)).toBeNull()
    const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A')
    expect(verifyPlayerSession(`${v}.${id}.${exp}.${flipped}`)).toBeNull()
    expect(verifyPlayerSession(`${v}.${id}.${exp}`)).toBeNull()
  })

  it('rejects a session signed with a different key', () => {
    const key = createHmac('sha256', 'some-other-secret-0123456789').update('bars-engine player-session v1').digest()
    const payload = `s1.${Buffer.from('fixture-admin').toString('base64url')}.${Math.floor(Date.now() / 1000) + 3600}`
    const forged = `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`
    expect(verifyPlayerSession(forged)).toBeNull()
  })

  it('rejects an expired session', () => {
    const now = Math.floor(Date.now() / 1000)
    const value = signPlayerSession('fixture-member', 60, now - 120)
    expect(verifyPlayerSession(value, now)).toBeNull()
    expect(verifyPlayerSession(signPlayerSession('fixture-member', 60, now), now + 30)).toBe('fixture-member')
  })

  it('fails closed with no secret: signing throws and nothing verifies', () => {
    const value = signPlayerSession('fixture-member')
    delete process.env.PLAYER_SESSION_SECRET
    expect(() => signPlayerSession('fixture-member')).toThrow()
    expect(verifyPlayerSession(value)).toBeNull()
    process.env.COUNCIL_MENU_TOKEN = 'short'
    expect(verifyPlayerSession(value)).toBeNull()
  })

  it('derives its key from an existing deployment secret when no session secret is set', () => {
    delete process.env.PLAYER_SESSION_SECRET
    process.env.COUNCIL_MENU_TOKEN = 'existing-deployment-secret-0123456789'
    const value = signPlayerSession('fixture-member')
    expect(verifyPlayerSession(value)).toBe('fixture-member')
    process.env.COUNCIL_MENU_TOKEN = 'rotated-deployment-secret-0123456789'
    expect(verifyPlayerSession(value)).toBeNull()
  })

  it('sets an httpOnly, root-path cookie with a signed value', () => {
    const c = playerSessionCookie('fixture-member')
    expect(c).toMatchObject({ name: 'bars_player_id', httpOnly: true, path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 })
    expect(verifyPlayerSession(c.value)).toBe('fixture-member')
  })
})

describe('the request proxy', () => {
  it('hands the app the bare player id for a valid session and keeps other cookies', () => {
    const r = afterProxy(`theme=dark; bars_player_id=${signPlayerSession('fixture-member')}; other=1`)
    expect(r.value).toBe('fixture-member')
    expect(r.cleared).toBe(false)
    expect(r.override).toContain('theme=dark')
    expect(r.override).toContain('other=1')
  })

  it('removes a forged unsigned cookie from the request and clears it in the browser', () => {
    const r = afterProxy('theme=dark; bars_player_id=fixture-admin')
    expect(r.value).toBeUndefined()
    expect(r.cleared).toBe(true)
    expect(r.override).toContain('theme=dark')
  })

  it('removes a tampered cookie', () => {
    const [v, , exp, sig] = signPlayerSession('fixture-member').split('.')
    const r = afterProxy(`bars_player_id=${v}.${Buffer.from('fixture-admin').toString('base64url')}.${exp}.${sig}`)
    expect(r.value).toBeUndefined()
    expect(r.cleared).toBe(true)
  })

  it('ignores an unsigned duplicate next to a valid session, and refuses two different signed players', () => {
    expect(rewriteSessionCookieHeader(`bars_player_id=fixture-admin; bars_player_id=${signPlayerSession('fixture-member')}`).playerId).toBe('fixture-member')
    expect(rewriteSessionCookieHeader(`bars_player_id=${signPlayerSession('fixture-admin')}; bars_player_id=${signPlayerSession('fixture-member')}`).playerId).toBeNull()
  })

  it('leaves requests with no session cookie untouched', () => {
    const res = proxy(new NextRequest('http://localhost/', { headers: { cookie: 'theme=dark' } }))
    expect(res.headers.get('x-middleware-request-cookie')).toBeNull()
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('roles follow the signed session', () => {
  it('a valid admin session resolves to the admin with the admin role', async () => {
    state.cookie = afterProxy(`bars_player_id=${signPlayerSession('fixture-admin')}`).value
    const player = await getCurrentPlayer()
    expect(player?.id).toBe('fixture-admin')
    expect(player?.roles.some((r: { role: { key: string } }) => r.role.key === 'admin')).toBe(true)
  })

  it('a forged admin cookie reaches the app as signed out', async () => {
    state.cookie = afterProxy('bars_player_id=fixture-admin').value
    expect(state.cookie).toBeUndefined()
    expect(await getCurrentPlayer()).toBeNull()
  })

  it('a member session never carries the admin role', async () => {
    state.cookie = afterProxy(`bars_player_id=${signPlayerSession('fixture-member')}`).value
    const player = await getCurrentPlayer()
    expect(player?.id).toBe('fixture-member')
    expect(player?.roles.some((r: { role: { key: string } }) => r.role.key === 'admin')).toBe(false)
  })

  it('a signed value set earlier in the same request is verified, a raw-looking forged one is not upgraded', () => {
    expect(playerIdFromSessionValue(signPlayerSession('fixture-member'))).toBe('fixture-member')
    expect(playerIdFromSessionValue('s1.Zm9v.9999999999.bad')).toBeNull()
  })
})
