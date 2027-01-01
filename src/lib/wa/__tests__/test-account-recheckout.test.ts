import { beforeEach, describe, expect, it, vi } from 'vitest'

const stubs = vi.hoisted(() => ({
  account: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn(), delete: vi.fn() },
  auditLog: { create: vi.fn() },
  player: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  invite: { create: vi.fn(), delete: vi.fn() },
  starterPack: { create: vi.fn() },
  transaction: vi.fn(),
  hashPassword: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db: { $transaction: stubs.transaction } }))
vi.mock('@/lib/auth-utils', () => ({ hashPassword: stubs.hashPassword }))
vi.mock('@/lib/wa/config', () => ({ WA_ADMIN_API_TOKEN: 'test-secret' }))
import { reissueDisposableTestPlayer } from '../test-account-checkout'
import { checkSignInToken, makeSignInToken } from '../test-signin'

const email = 'wa-test-aabbccddeeff@test.invalid'
const playerId = 'retained-player'
const ownerId = 'board-owner'
const origin = 'https://bars.example.test'
const issue = () => reissueDisposableTestPlayer(origin, email, playerId, ownerId)

describe('retained disposable recheckout', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubs.transaction.mockImplementation(async (fn) => fn(stubs))
    stubs.account.findFirst.mockResolvedValue({ id: 'retained-account', passwordHash: 'old-hash' })
    stubs.account.updateMany.mockResolvedValue({ count: 1 })
    stubs.hashPassword.mockResolvedValue('new-hash')
  })
  it('requires the exact unverified, single factory-generated player and invite binding at read and write', async () => {
    const result = await issue()
    const player = {
      id: playerId, creatorType: 'human', contactType: 'email', contactValue: email,
      invite: { is: { token: 'wa-test-aabbccddeeff', status: 'used', uses: 1, maxUses: 1, preassignedRoleKey: null, forgerId: null } },
    }
    const binding = { email, emailVerifiedAt: null, players: { some: player, every: player } }
    expect(stubs.account.findFirst).toHaveBeenCalledWith({ where: binding, select: { id: true, passwordHash: true } })
    expect(stubs.account.updateMany).toHaveBeenCalledWith({
      where: { ...binding, id: 'retained-account', passwordHash: 'old-hash' },
      data: { passwordHash: 'new-hash' },
    })
    expect(stubs.auditLog.create).toHaveBeenCalledWith({ data: {
      actorAdminId: ownerId, action: 'WA_TEST_PLAYER_RECHECKOUT', targetType: 'wa-test-player', targetId: playerId,
      payloadJson: JSON.stringify({ email, expiresInSeconds: 300 }),
    } })
    expect(result).toMatchObject({ email, playerId })
    expect(result).not.toHaveProperty('password')
    const token = new URL(result!.signInUrl).searchParams.get('token')!
    expect(checkSignInToken(token, 'test-secret', () => 'new-hash')).toEqual({ ok: true, email, playerId })
    expect(checkSignInToken(makeSignInToken(email, 'old-hash', 'test-secret'), 'test-secret', () => 'new-hash'))
      .toEqual({ ok: false, reason: 'already-used' })
    for (const call of [stubs.player.create, stubs.player.update, stubs.player.delete, stubs.invite.create, stubs.invite.delete, stubs.account.create, stubs.account.delete, stubs.starterPack.create]) {
      expect(call).not.toHaveBeenCalled()
    }
    expect(JSON.stringify(stubs.auditLog.create.mock.calls)).not.toContain(token)
  })
  it('refuses non-test/ambiguous email, targeting the owner, missing identity or absent factory binding', async () => {
    for (const [e, p] of [['person@example.test', playerId], ['wa-test-pretend@test.invalid', playerId], [email, ownerId], [email, '']]) {
      expect(await reissueDisposableTestPlayer(origin, e, p, ownerId)).toBeNull()
    }
    expect(stubs.transaction).not.toHaveBeenCalled()
    stubs.account.findFirst.mockResolvedValue(null)
    expect(await issue()).toBeNull()
    expect(stubs.account.updateMany).not.toHaveBeenCalled()
    expect(stubs.auditLog.create).not.toHaveBeenCalled()
  })
  it('fails closed when another reissue or redemption wins the account hash fence', async () => {
    stubs.account.updateMany.mockResolvedValue({ count: 0 })
    expect(await issue()).toBeNull()
    expect(stubs.auditLog.create).not.toHaveBeenCalled()
  })
  it('propagates an audit failure out of the transaction rather than returning a link', async () => {
    stubs.auditLog.create.mockRejectedValue(new Error('audit storage unavailable'))
    await expect(issue()).rejects.toThrow('audit storage unavailable')
    expect(stubs.transaction).toHaveBeenCalledTimes(1)
  })
})
