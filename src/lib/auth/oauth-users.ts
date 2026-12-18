import 'server-only'
import { db } from '@/lib/db'
import { acceptCouncilInviteForPlayer, normalizeEmail } from '@/lib/council/access'
import type { OAuthProfile } from './oauth-providers'

function deriveName(profile: OAuthProfile): string {
  const fromProfile = profile.name?.trim()
  if (fromProfile && fromProfile.length >= 2) return fromProfile.slice(0, 50)
  const local = profile.email.split('@')[0]?.trim() || ''
  return local.length >= 2 ? local.slice(0, 50) : 'Traveler'
}

/** A pre-registered password account may not be linked from a third-party sign-in unless its email is verified. */
function assertCanLinkExistingAccount(account: { passwordHash: string | null; emailVerifiedAt?: Date | null }): void {
  if (account.passwordHash && !account.emailVerifiedAt) {
    throw new Error('This email belongs to a password account whose email is not verified. Sign in with your password.')
  }
}

/** Find or create the bars-engine Player for a verified Google/GitHub identity, then accept any pending invite. */
export async function findOrCreateOAuthPlayer(profile: OAuthProfile): Promise<string> {
  const email = normalizeEmail(profile.email)
  if (!email) throw new Error('OAuth profile has no verified email.')

  const playerId = await db.$transaction(async (tx) => {
    const byProvider = await tx.oAuthIdentity.findUnique({
      where: { provider_providerAccountId: { provider: profile.provider, providerAccountId: profile.providerAccountId } },
    })
    if (byProvider) {
      const account = await tx.account.findUnique({ where: { id: byProvider.accountId }, include: { players: { orderBy: { createdAt: 'asc' } } } })
      if (!account) throw new Error('Linked account was not found.')
      if (account.players[0]) return account.players[0].id
      const invite = await tx.invite.create({
        data: {
          token: `oauth_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          status: 'used',
          usedAt: new Date(),
          players: {
            create: {
              accountId: account.id,
              name: deriveName(profile),
              contactType: 'email',
              contactValue: email,
              onboardingMode: 'oauth',
            },
          },
        },
        include: { players: true },
      })
      return invite.players[0].id
    }

    let account = await tx.account.findUnique({
      where: { email },
      include: { players: { orderBy: { createdAt: 'asc' } } },
    })
    if (account?.passwordHash && !account.emailVerifiedAt) {
      // A pending Council invite makes this email a known target. The provider verified its ownership, so an
      // unverified password account holding the address cannot keep the invitee out or keep a usable password.
      const pendingInvite = await tx.councilInvite.findFirst({
        where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      })
      if (!pendingInvite) assertCanLinkExistingAccount(account)
      else {
        // Retire the squatter's players and password. A fresh player keeps any existing signed-in session away
        // from the new account owner and frees the unique email contact for the OAuth-created player.
        for (const oldPlayer of account.players) {
          await tx.player.update({
            where: { id: oldPlayer.id },
            data: {
              accountId: null,
              contactValue: `${oldPlayer.contactValue}#unverified-${oldPlayer.id}`,
              passwordHash: null,
            },
          })
        }
        account = await tx.account.update({
          where: { id: account.id },
          data: { passwordHash: null, emailVerifiedAt: new Date() },
          include: { players: { orderBy: { createdAt: 'asc' } } },
        })
      }
    }
    let targetPlayer: { id: string } | undefined = account?.players[0]

    // A legacy email Player can exist without an Account. Link it instead of colliding on the email unique key.
    if (!targetPlayer) {
      const emailPlayer = await tx.player.findUnique({
        where: { contactType_contactValue: { contactType: 'email', contactValue: email } },
        select: { id: true, accountId: true },
      })
      if (emailPlayer) {
        if (!account && emailPlayer.accountId) {
          account = await tx.account.findUnique({
            where: { id: emailPlayer.accountId },
            include: { players: { orderBy: { createdAt: 'asc' } } },
          })
          if (account) assertCanLinkExistingAccount(account)
        }
        if (!account) {
          account = await tx.account.create({
            data: { email, passwordHash: null, emailVerifiedAt: new Date() },
            include: { players: true },
          })
        }
        if (emailPlayer.accountId !== account.id) {
          await tx.player.update({ where: { id: emailPlayer.id }, data: { accountId: account.id } })
        }
        targetPlayer = account.players[0] ?? { id: emailPlayer.id }
      }
    }

    if (!account) {
      account = await tx.account.create({
        data: { email, passwordHash: null, emailVerifiedAt: new Date() },
        include: { players: true },
      })
      targetPlayer = targetPlayer ?? account.players[0]
    } else if (!account.emailVerifiedAt) {
      // Only OAuth-created or already-verified accounts get here (password accounts were refused above).
      account = await tx.account.update({
        where: { id: account.id },
        data: { emailVerifiedAt: new Date() },
        include: { players: { orderBy: { createdAt: 'asc' } } },
      })
    }

    if (!targetPlayer) {
      const invite = await tx.invite.create({
        data: {
          token: `oauth_${Date.now()}_${Math.random().toString(36).slice(2)}`,
          status: 'used',
          usedAt: new Date(),
          players: {
            create: {
              accountId: account.id,
              name: deriveName(profile),
              contactType: 'email',
              contactValue: email,
              onboardingMode: 'oauth',
            },
          },
        },
        include: { players: true },
      })
      targetPlayer = invite.players[0]
    }

    const sameAccountProvider = await tx.oAuthIdentity.findUnique({
      where: { accountId_provider: { accountId: account.id, provider: profile.provider } },
    })
    if (sameAccountProvider) {
      if (sameAccountProvider.providerAccountId !== profile.providerAccountId) {
        await tx.oAuthIdentity.update({
          where: { id: sameAccountProvider.id },
          data: { providerAccountId: profile.providerAccountId, email, emailVerified: true },
        })
      }
    } else {
      await tx.oAuthIdentity.create({
        data: {
          accountId: account.id,
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
          email,
          emailVerified: true,
        },
      })
    }
    return targetPlayer.id
  })

  // The provider verified this email, so the pending invite for that address may be accepted.
  await acceptCouncilInviteForPlayer(playerId, email, { emailVerified: true }).catch(() => false)
  return playerId
}
