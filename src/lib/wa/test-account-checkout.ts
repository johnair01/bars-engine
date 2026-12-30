/** Create the same disposable player for the WA Admin API and the owner-scoped Council checkout. */
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth-utils'
import { WA_ADMIN_API_TOKEN } from '@/lib/wa/config'
import { isTestAccountEmail, newTestAccount, TEST_EMAIL_DOMAIN, TEST_EMAIL_PREFIX } from '@/lib/wa/test-accounts'
import { makeSignInToken } from '@/lib/wa/test-signin'

export async function createDisposableTestPlayer(origin: string) {
  if (!WA_ADMIN_API_TOKEN) throw new Error('WA test account sign-in is not configured')
  const account = newTestAccount()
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

  const token = makeSignInToken(account.email, passwordHash, WA_ADMIN_API_TOKEN)
  const signInUrl = `${origin}/api/wa/test-accounts/sign-in?token=${encodeURIComponent(token)}`
  return { email: account.email, password: account.password, playerId: player.id, signInUrl }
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
