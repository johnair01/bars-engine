/**
 * @file Which campaigns a player belongs to. The one membership rule: a board read for an invited member, NPG-5's player
 * tickets and Quest 1b's own-board page all ask here, so nobody can belong to a campaign on one page and not on another.
 * @description A player belongs through a CampaignMembership that joined (JOINED, below) in a campaign an admin has reviewed
 * (APPROVED or LIVE, the statuses `joinCampaign` accepts). A row alone proves nothing: `submitSuperpowerIntake` writes one for
 * any signed-in player in any campaign it can name, to keep their quiz result. Only an invite made for the campaign sets
 * `joinedAt`. An InstanceMembership is not enough: one instance holds many campaigns. Whoever created a reviewed campaign
 * belongs to it too: `createCampaign` writes them no membership row, so an invited person would be in and its maker not.
 */
import type { Prisma } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'

type Db = { campaign: Pick<typeof defaultDb.campaign, 'findMany'> }

/** A membership that joined: through an invite, or given a role above MEMBER. A quiz result alone is neither. */
export const JOINED = { OR: [{ joinedAt: { not: null } }, { role: { in: ['STEWARD', 'OWNER'] } }] } satisfies Prisma.CampaignMembershipWhereInput

/** The id and slug of each campaign the player belongs to. A board record names a campaign by either one. */
export async function playerCampaignRefs(playerId: string, db: Db = defaultDb): Promise<string[]> {
  if (!playerId) return []
  const rows = await db.campaign.findMany({
    where: { status: { in: ['APPROVED', 'LIVE'] }, OR: [{ createdById: playerId }, { memberships: { some: { playerId, ...JOINED } } }] },
    select: { id: true, slug: true },
  })
  return [...new Set(rows.flatMap((c) => [c.id, c.slug]).filter(Boolean))]
}
