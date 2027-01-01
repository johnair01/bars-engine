import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const stubs = vi.hoisted(() => ({
  findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn(), hashPassword: vi.fn(), cookies: vi.fn(), setCookie: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db: { account: { findUnique: stubs.findUnique, updateMany: stubs.updateMany, update: stubs.update } } }))
vi.mock('@/lib/auth-utils', () => ({ hashPassword: stubs.hashPassword }))
vi.mock('@/lib/wa/config', () => ({ WA_ADMIN_API_TOKEN: 'test-secret' }))
vi.mock('next/headers', () => ({ cookies: stubs.cookies }))
vi.mock('@/lib/player-session', () => ({ setPlayerSessionCookie: stubs.setCookie }))
import { GET } from '@/app/api/wa/test-accounts/sign-in/route'
import { makeSignInToken, SIGNIN_TTL_MS } from '../test-signin'

const email = 'wa-test-aabbccddeeff@test.invalid'
const playerId = 'retained-player'
const req = (token: string) => ({ nextUrl: new URL('https://bars.example.test/api/wa/test-accounts/sign-in?token=' + encodeURIComponent(token) + '&returnTo=%2Fboard%2Fhomestead') }) as NextRequest
const signed = (p = playerId, hash = 'old-hash') => makeSignInToken(email, hash, 'test-secret', Date.now(), p)

describe('test sign-in link redemption', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubs.findUnique.mockResolvedValue({ id: 'account', passwordHash: 'old-hash', players: [{ id: playerId }] })
    stubs.updateMany.mockResolvedValue({ count: 1 })
    stubs.update.mockResolvedValue({})
    stubs.hashPassword.mockResolvedValue('rotated-hash')
    stubs.cookies.mockResolvedValue('cookie-store')
  })
  it('mints a cookie only for the exact retained actor and a successful compare-and-swap', async () => {
    const response = await GET(req(signed()))
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://bars.example.test/board/homestead')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(stubs.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'account', email, passwordHash: 'old-hash', emailVerifiedAt: null,
        players: {
          some: expect.objectContaining({ id: playerId, contactValue: email }),
          every: expect.objectContaining({ id: playerId, contactValue: email }),
        },
      }), data: { passwordHash: 'rotated-hash' },
    }))
    expect(stubs.setCookie).toHaveBeenCalledWith('cookie-store', playerId, 7200)
  })
  it('cannot use an old, expired, mismatched or multiple-actor link', async () => {
    for (const token of [signed('wrong-player'), signed(playerId, 'previous-hash'), makeSignInToken(email, 'old-hash', 'test-secret', Date.now() - SIGNIN_TTL_MS, playerId)]) {
      expect((await GET(req(token))).status).toBe(404)
    }
    stubs.findUnique.mockResolvedValue({ id: 'account', passwordHash: 'old-hash', players: [{ id: playerId }, { id: 'other' }] })
    expect((await GET(req(signed()))).status).toBe(404)
    expect(stubs.updateMany).not.toHaveBeenCalled()
    expect(stubs.setCookie).not.toHaveBeenCalled()
  })
  it('simultaneous use of the same link can mint only one cookie', async () => {
    let hash = 'old-hash'
    stubs.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.passwordHash !== hash) return { count: 0 }
      hash = data.passwordHash
      return { count: 1 }
    })
    const token = signed()
    const results = await Promise.all([GET(req(token)), GET(req(token))])
    expect(results.map(r => r.status).sort()).toEqual([303, 404])
    expect(stubs.setCookie).toHaveBeenCalledTimes(1)
    expect(stubs.updateMany).toHaveBeenCalledTimes(2)
    expect(stubs.update).not.toHaveBeenCalled()
  })
})
