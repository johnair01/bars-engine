import { beforeEach, describe, expect, it, vi } from 'vitest'

const owner = vi.hoisted(() => ({ boardOwnerId: vi.fn() }))
const factory = vi.hoisted(() => ({ createDisposableTestPlayer: vi.fn(), deleteDisposableTestPlayer: vi.fn(), disposablePlayerId: vi.fn(), reissueDisposableTestPlayer: vi.fn() }))
vi.mock('@/lib/board/owner', () => owner)
vi.mock('@/lib/wa/test-account-checkout', () => factory)
vi.mock('@/lib/wa/config', () => ({ WA_ADMIN_API_TOKEN: 'test-token', WA_ADMIN_API_URL: 'https://bars.example.test' }))

import { checkoutTestPlayer, mayCheckoutTestPlayer, playAsTestPlayer, recheckoutTestPlayer, releaseTestPlayer } from '../test-player-checkout'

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

  it('rechecks out only the exact retained disposable actor, with no fresh identity or password', async () => {
    const email = 'wa-test-abcdef@test.invalid'
    const playerId = 'wa-player-1'
    factory.reissueDisposableTestPlayer.mockResolvedValue({ email, playerId, signInUrl: 'https://bars.example.test/once' })
    for (const who of [
      { via: 'council-token' as const }, { ...ownerGrant, playerId: 'other' },
      { ...ownerGrant, scope: 'council:read' as const }, { ...ownerGrant, access: 'member' as const },
    ]) expect((await recheckoutTestPlayer(who, email, playerId)).ok).toBe(false)
    expect((await recheckoutTestPlayer(ownerGrant, 'walter@example.com', playerId)).ok).toBe(false)
    expect((await recheckoutTestPlayer(ownerGrant, 'wa-test-nothex@test.invalid', playerId)).ok).toBe(false)
    expect((await recheckoutTestPlayer(ownerGrant, email, '')).ok).toBe(false)
    expect((await recheckoutTestPlayer(ownerGrant, email, ownerGrant.playerId)).ok).toBe(false)
    expect(factory.reissueDisposableTestPlayer).not.toHaveBeenCalled()
    const result = await recheckoutTestPlayer(ownerGrant, email, playerId)
    expect(result).toEqual({ ok: true, email, playerId, signInUrl: 'https://bars.example.test/once', expiresInSeconds: 300 })
    expect(factory.reissueDisposableTestPlayer).toHaveBeenCalledWith('https://bars.example.test', email, playerId, ownerGrant.playerId)
    expect(factory.createDisposableTestPlayer).not.toHaveBeenCalled()
    expect(factory.deleteDisposableTestPlayer).not.toHaveBeenCalled()
    factory.reissueDisposableTestPlayer.mockResolvedValue(null)
    expect(await recheckoutTestPlayer(ownerGrant, email, 'wrong-id')).toMatchObject({ ok: false })
  })

  it('only releases a disposable account for the owner', async () => {
    expect((await releaseTestPlayer({ ...ownerGrant, playerId: 'other' }, 'wa-test-abcdef@test.invalid')).ok).toBe(false)
    expect((await releaseTestPlayer(ownerGrant, 'real@example.com')).ok).toBe(false)
    expect(factory.deleteDisposableTestPlayer).not.toHaveBeenCalled()
    expect(await releaseTestPlayer(ownerGrant, 'wa-test-abcdef@test.invalid')).toMatchObject({ ok: true, result: 'deleted' })
    expect(factory.deleteDisposableTestPlayer).toHaveBeenCalledWith('wa-test-abcdef@test.invalid')
  })

  describe('play_as_test_player', () => {
    const newcomer = (playerId: string) => ({ via: 'oauth' as const, playerId, clientId: 'test-player', scope: 'newcomer' as const, access: 'newcomer' as const })
    const deps = () => ({
      newcomerOf: vi.fn(async (id: string) => newcomer(id)),
      allowed: vi.fn((_who: unknown, tool: string) => ['whoami', 'orientation_status', 'orientation_walk', 'create_custom_bar'].includes(tool)),
      run: vi.fn(async () => ({ content: [{ type: 'text' as const, text: JSON.stringify({ step: 'commons' }) }], isError: false })),
    })

    it('runs an open tool as the newcomer and answers what it said', async () => {
      factory.disposablePlayerId.mockResolvedValue('wa-player-1')
      const d = deps()
      const r = await playAsTestPlayer(ownerGrant, { email: 'WA-TEST-abcdef@test.invalid', tool: 'orientation_status', args: { a: 1 } }, d)
      expect(r).toEqual({ ok: true, as: 'wa-player-1', tool: 'orientation_status', refused: false, isError: false, answer: { step: 'commons' } })
      expect(d.run).toHaveBeenCalledWith('orientation_status', { a: 1 }, newcomer('wa-player-1'))
      expect(factory.disposablePlayerId).toHaveBeenCalledWith('wa-test-abcdef@test.invalid')
    })

    it('answers a refusal and runs nothing for a tool the newcomer grant does not reach', async () => {
      factory.disposablePlayerId.mockResolvedValue('wa-player-1')
      const d = deps()
      expect(await playAsTestPlayer(ownerGrant, { email: 'wa-test-abcdef@test.invalid', tool: 'list_tickets' }, d)).toMatchObject({ ok: true, refused: true })
      expect(d.run).not.toHaveBeenCalled()
    })

    it('refuses anyone but the owner, a real email, an owner test tool, and an unknown player', async () => {
      const d = deps()
      expect((await playAsTestPlayer({ ...ownerGrant, access: 'member' as const }, { email: 'wa-test-abcdef@test.invalid', tool: 'whoami' }, d)).ok).toBe(false)
      expect((await playAsTestPlayer(ownerGrant, { email: 'real@example.com', tool: 'whoami' }, d)).ok).toBe(false)
      for (const tool of ['checkout_test_player', 'recheckout_test_player', 'release_test_player', 'play_as_test_player'])
        expect((await playAsTestPlayer(ownerGrant, { email: 'wa-test-abcdef@test.invalid', tool }, d)).ok).toBe(false)
      factory.disposablePlayerId.mockResolvedValue(null)
      expect((await playAsTestPlayer(ownerGrant, { email: 'wa-test-abcdef@test.invalid', tool: 'whoami' }, d)).ok).toBe(false)
      expect(d.run).not.toHaveBeenCalled()
    })
  })
})
