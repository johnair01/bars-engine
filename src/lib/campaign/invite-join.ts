/**
 * @file What a campaign invite link does, in one place: its address, whether it still has room, and what using it writes.
 * The join page's form, the token action and the link maker all ask here. Before, the link pointed at a page that did not
 * exist, a link with no limit (maxUses 0) refused its first person, and nobody who joined became a campaign member.
 */
import type { Prisma } from '@prisma/client'
import { HelperLinkError, helperLinkOf, resolveCouncilAccess, takeHelperInvite } from '@/lib/council/access'
import { JOINED } from './player-campaigns'

type Uses = { uses: number; maxUses: number }

/** The page a campaign invite opens: src/app/campaign/[ref]/join. */
export const campaignInvitePath = (slug: string, token: string): string =>
  `/campaign/${encodeURIComponent(slug)}/join?invite=${encodeURIComponent(token)}`

/** maxUses 0 means no limit. */
export const inviteIsFull = (i: Uses): boolean => i.maxUses > 0 && i.uses >= i.maxUses

export class InviteFullError extends Error {}

/**
 * Join through an invite: the instance membership and the campaign membership, whichever is missing, and one use of the
 * link. Someone already in the instance, or holding only a quiz result, still joins the campaign. A second use by the same
 * person takes no use.
 * Only an invite made for this campaign grants the campaign membership, because that opens the campaign's board: an invite
 * tied to no campaign (the site-wide PUBLIC one is such an invite) joins the instance alone.
 * A helper link also gives its Council role, all in the one transaction. The invite's own row says whether it is one, so no
 * caller can forget to ask. The owner or an admin opening it to look is refused and the link stays unused.
 */
export async function joinThroughInvite(
  tx: Prisma.TransactionClient,
  a: { playerId: string; campaignId: string; instanceId: string; invite: Uses & { id: string; campaignId: string | null; preassignedRoleKey: string | null } },
): Promise<{ alreadyMember: boolean }> {
  const { playerId, campaignId, instanceId, invite } = a
  const forCampaign = invite.campaignId === campaignId
  const instance = { instanceId_playerId: { instanceId, playerId } }
  const inInstance = await tx.instanceMembership.findUnique({ where: instance, select: { id: true } })
  const inCampaign = !forCampaign || await tx.campaignMembership.findFirst({ where: { campaignId, playerId, ...JOINED }, select: { id: true } })
  const row = await tx.invite.findUniqueOrThrow({ where: { id: invite.id }, select: { token: true, invitationTargetType: true, invitationTargetId: true } })
  const helper = await helperLinkOf(row, tx)
  const takesRole = !!helper && helper.acceptedByPlayerId !== playerId
  if (helper && takesRole) {
    if (!forCampaign) throw new HelperLinkError('This helper link is for a different campaign.')
    if (!helper.usable) throw new HelperLinkError('This helper link has expired or was already used. Ask for a new one.')
    const access = await resolveCouncilAccess(playerId, tx)
    if (access && access.kind !== 'member') throw new HelperLinkError('You already have full access, so this link is still unused. Send it to the person it is for.')
  }
  if (inInstance && inCampaign && !takesRole) return { alreadyMember: true }
  // One statement takes a use only while there is room, so two people cannot both take the last place.
  const took = await tx.invite.updateMany({
    where: { id: invite.id, status: 'active', ...(invite.maxUses > 0 ? { uses: { lt: invite.maxUses } } : {}) },
    data: { uses: { increment: 1 } },
  })
  if (!took.count) throw new InviteFullError()
  if (invite.maxUses > 0)
    await tx.invite.updateMany({ where: { id: invite.id, uses: { gte: invite.maxUses } }, data: { status: 'used', usedAt: new Date() } })
  await tx.instanceMembership.upsert({
    where: instance,
    create: { instanceId, playerId, roleKey: invite.preassignedRoleKey },
    update: {},
  })
  if (helper && takesRole) await takeHelperInvite(tx, playerId, helper)
  if (forCampaign && !inCampaign) {
    const joinedAt = new Date()
    await tx.campaignMembership.upsert({
      where: { campaignId_playerId: { campaignId, playerId } },
      create: { campaignId, playerId, role: 'MEMBER', joinedAt },
      update: { joinedAt },
    })
  }
  return { alreadyMember: false }
}
