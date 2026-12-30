import { beforeEach, describe, expect, it, vi } from 'vitest'

const owner = vi.hoisted(() => ({ boardOwnerId: vi.fn() }))
const factory = vi.hoisted(() => ({ createDisposableTestPlayer: vi.fn(), deleteDisposableTestPlayer: vi.fn() }))
vi.mock('@/lib/board/owner', () => owner)
vi.mock('@/lib/wa/test-account-checkout', () => factory)
vi.mock('@/lib/wa/config', () => ({ WA_ADMIN_API_TOKEN: 'test-token', WA_ADMIN_API_URL: 'https://bars.example.test' }))

import { checkoutTestPlayer, mayCheckoutTestPlayer, releaseTestPlayer } from '../test-player-checkout'

const ownerGrant = { via: 'oauth' as const, playerId: 'owner-1', clientId: 'agent', scope: 'council' as const, access: 'admin' as const }

describe('owner-scoped disposable test player checkout', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    owner.boardOwnerId.mockReturnValue('owner-1')
    factory.createDisposableTestPlayer.mockResolvedValue({
      playerId: 'wa-player-1', email: 'wa-test-abcdef@test.invalid', password: 'never-expose',
      signInUrl: 'https://bars.example.test/api/wa/test-accounts/sign-in?token=once',
    })
    factory.deleteDisposableTestPlayer.mockResolvedValue('deleted')
  })

  it('refuses a Council token, another player, a read grant, and a member without creating an account', async () => {
    const refused = [
      { via: 'council-token' as const },
      { ...ownerGrant, playerId: 'other' },
      { ...ownerGrant, scope: 'council:read' as const },
      { ...ownerGrant, access: 'member' as const },
    ]
    for (const who of refused) {
      expect(mayCheckoutTestPlayer(who)).toBe(false)
      expect((await checkoutTestPlayer(who)).ok).toBe(false)
    }
    expect(factory.createDisposableTestPlayer).not.toHaveBeenCalled()
  })

  it('returns one player and a one-use sign-in link without exposing the generated password', async () => {
    const result = await checkoutTestPlayer(ownerGrant)
    expect(result).toMatchObject({ ok: true, playerId: 'wa-player-1', expiresInSeconds: 300 })
    expect(result).not.toHaveProperty('password')
    expect(factory.createDisposableTestPlayer).toHaveBeenCalledOnce()
  })

  it('only releases a disposable account for the owner', async () => {
    expect((await releaseTestPlayer({ ...ownerGrant, playerId: 'other' }, 'wa-test-abcdef@test.invalid')).ok).toBe(false)
    expect((await releaseTestPlayer(ownerGrant, 'real@example.com')).ok).toBe(false)
    expect(factory.deleteDisposableTestPlayer).not.toHaveBeenCalled()
    expect(await releaseTestPlayer(ownerGrant, 'wa-test-abcdef@test.invalid')).toMatchObject({ ok: true, result: 'deleted' })
    expect(factory.deleteDisposableTestPlayer).toHaveBeenCalledWith('wa-test-abcdef@test.invalid')
  })
})
