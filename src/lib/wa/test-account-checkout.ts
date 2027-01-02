/** Create the same disposable player for the WA Admin API and the owner-scoped Council checkout. */
import { randomBytes } from 'node:crypto'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth-utils'
import { WA_ADMIN_API_TOKEN } from '@/lib/wa/config'
import { generatedTestPlayerBinding, isTestAccountEmail, newTestAccount, type NewTestAccount, TEST_EMAIL_DOMAIN, TEST_EMAIL_PREFIX } from '@/lib/wa/test-accounts'
import { makeSignInToken, SIGNIN_TTL_MS } from '@/lib/wa/test-signin'

/** A named worker passes its own account (src/lib/wa/worker-accounts.ts); everyone else gets a fresh random one. */
export async function createDisposableTestPlayer(origin: string, account: NewTestAccount = newTestAccount()) {
  if (!WA_ADMIN_API_TOKEN) throw new Error('WA test account sign-in is not configured')
  if (!isTestAccountEmail(account.email)) throw new Error('only a wa-test account can be made here')
  const passwordHash = await hashPassword(account.password)

  const player = await db.$transaction(async (tx) => {
    const invite = await tx.invite.create({
      data: { token: account.inviteToken, status: 'used', maxUses: 1, uses: 1, usedAt: new Date() },
    })
    const created = await tx.account.create({ data: { email: account.email, passwordHash } })
    const p = await tx.player.create({
      data: {
        accountId: created.id,
        name: account.name,
        contactType: 'email',
        contactValue: account.email,
        inviteId: invite.id,
      },
    })
    await tx.starterPack.create({
      data: { playerId: p.id, data: JSON.stringify({ completedBars: [] }), initialVibeulons: 0 },
    })
    return p
  })

  const token = makeSignInToken(account.email, passwordHash, WA_ADMIN_API_TOKEN, Date.now(), player.id)
  const signInUrl = `${origin}/api/wa/test-accounts/sign-in?token=${encodeURIComponent(token)}`
  return { email: account.email, password: account.password, playerId: player.id, signInUrl }
}

/**
 * Reissue a five-minute, one-use browser link for the same retained disposable actor.
 * The Council entry point authenticates the full-scope Board owner before calling this.
 * No new player, invite, starter pack, roles, inventory or game rows are written.
 */
export async function reissueDisposableTestPlayer(origin: string, email: string, playerId: string, ownerId: string) {
  if (!WA_ADMIN_API_TOKEN) throw new Error('WA test account sign-in is not configured')
  if (!isTestAccountEmail(email) || email !== email.trim().toLowerCase() || !playerId || playerId === ownerId) return null
  const playerBinding = generatedTestPlayerBinding(email, playerId)
  const accountBinding = { email, emailVerifiedAt: null, players: { some: playerBinding, every: playerBinding } }
  const passwordHash = await hashPassword(randomBytes(18).toString('base64url'))

  return db.$transaction(async (tx) => {
    const account = await tx.account.findFirst({
      where: accountBinding,
      select: { id: true, passwordHash: true },
    })
    if (!account?.passwordHash) return null
    // Same-account fence: another reissue or redemption may have changed the hash after our read.
    // Re-check all identity bindings at the write; losing this CAS must not mint a usable link.
    const rotated = await tx.account.updateMany({
      where: { ...accountBinding, id: account.id, passwordHash: account.passwordHash },
      data: { passwordHash },
    })
    if (rotated.count !== 1) return null
    await tx.auditLog.create({
      data: {
        actorAdminId: ownerId,
        action: 'WA_TEST_PLAYER_RECHECKOUT',
        targetType: 'wa-test-player',
        targetId: playerId,
        payloadJson: JSON.stringify({ email, expiresInSeconds: SIGNIN_TTL_MS / 1000 }),
      },
    })
    const token = makeSignInToken(email, passwordHash, WA_ADMIN_API_TOKEN, Date.now(), playerId)
    return { email, playerId, signInUrl: `${origin}/api/wa/test-accounts/sign-in?token=${encodeURIComponent(token)}` }
  })
}

/** Never touches a non-disposable email; retained game rows make deletion fail rather than cascade. */
export async function deleteDisposableTestPlayer(email: string): Promise<'deleted' | 'not found'> {
  if (!isTestAccountEmail(email)) throw new Error(`only ${TEST_EMAIL_PREFIX}<hex>${TEST_EMAIL_DOMAIN} accounts can be deleted`)
  const account = await db.account.findUnique({ where: { email }, include: { players: { select: { id: true } } } })
  if (!account) return 'not found'
  const playerIds = account.players.map((p) => p.id)
  await db.$transaction(async (tx) => {
    const players = await tx.player.findMany({ where: { id: { in: playerIds } }, select: { inviteId: true } })
    await tx.starterPack.deleteMany({ where: { playerId: { in: playerIds } } })
    await tx.playerRole.deleteMany({ where: { playerId: { in: playerIds } } })
    await tx.player.deleteMany({ where: { id: { in: playerIds } } })
    await tx.account.delete({ where: { id: account.id } })
    const tokens = players.map((p) => p.inviteId)
    await tx.invite.deleteMany({ where: { id: { in: tokens }, token: { startsWith: TEST_EMAIL_PREFIX } } })
  })
  return 'deleted'
}

/** The player of a disposable account, or null. Never answers for an email outside the disposable domain. */
export async function disposablePlayerId(email: string): Promise<string | null> {
  if (!isTestAccountEmail(email)) return null
  const account = await db.account.findUnique({ where: { email }, select: { players: { select: { id: true }, take: 1 } } })
  return account?.players[0]?.id ?? null
}
