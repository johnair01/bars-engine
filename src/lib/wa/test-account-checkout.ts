/** Create the same disposable player for the WA Admin API and the owner-scoped Council checkout. */
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth-utils'
import { WA_ADMIN_API_TOKEN } from '@/lib/wa/config'
import { newTestAccount } from '@/lib/wa/test-accounts'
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
