/**
 * @file Which campaigns a player belongs to. The one membership rule: a board read for an invited member, NPG-5's player
 * tickets and Quest 1b's own-board page all ask here, so nobody can belong to a campaign on one page and not on another.
 * @description A player belongs through a CampaignMembership row in a campaign an admin has reviewed (APPROVED or LIVE,
 * the statuses `joinCampaign` accepts). The status matters: `submitSuperpowerIntake` lets any signed-in player write their
 * own membership in any campaign it can name, and a draft's slug is typed by its author, so neither proves anything
 * before review. An InstanceMembership is not enough: one instance holds many campaigns. Whoever created a reviewed campaign
 * belongs to it too: `createCampaign` writes them no membership row, so an invited person would be in and its maker not.
 */
import { db as defaultDb } from '@/lib/db'

type Db = { campaign: Pick<typeof defaultDb.campaign, 'findMany'> }

/** The id and slug of each campaign the player belongs to. A board record names a campaign by either one. */
export async function playerCampaignRefs(playerId: string, db: Db = defaultDb): Promise<string[]> {
  if (!playerId) return []
  const rows = await db.campaign.findMany({
    where: { status: { in: ['APPROVED', 'LIVE'] }, OR: [{ createdById: playerId }, { memberships: { some: { playerId } } }] },
    select: { id: true, slug: true },
  })
  return [...new Set(rows.flatMap((c) => [c.id, c.slug]).filter(Boolean))]
}
