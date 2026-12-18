/** Account-scoped Commons projection. The shared place ID is not a fabricated
 * database ID. Resolve existing rows; never create a campaign, membership,
 * adventure, progress, unlock or reward in this read.
 */
import type { PrismaClient } from '@prisma/client'

export const COMMONS_PLACE = 'commons-village'
const SHARED_GAME_SLUGS = ['friendcraft', 'allyship'] as const
export type CommonsContextDb = Pick<PrismaClient, 'instance' | 'instanceMembership' | 'campaign' | 'playerAdventureProgress'>

export async function readCommonsAccountContext(db: CommonsContextDb, playerId: string) {
  // Only the authenticated caller's memberships and progress are read.
  // The two native game slugs are the existing Between enrollment identities.
  const [candidateRoot, games] = await Promise.all([
    db.instance.findUnique({
      where: { slug: COMMONS_PLACE },
      select: { id: true, slug: true, sourceInstanceId: true, portalAdventureId: true },
    }),
    db.instance.findMany({
      where: { slug: { in: [...SHARED_GAME_SLUGS] } },
      select: { id: true, slug: true, name: true,
        memberships: { where: { playerId }, select: { id: true }, take: 1 } },
    }),
  ])
  // The canonical shared source cannot itself be a copied personal instance.
  const root = candidateRoot && !candidateRoot.sourceInstanceId ? candidateRoot : null
  const sharedGames = SHARED_GAME_SLUGS.map(slug => {
    const game = games.find(g => g.slug === slug)
    return { slug, instanceId: game?.id ?? null, name: game?.name ?? null,
      enrolled: !!game?.memberships.length }
  })
  if (!root) return {
    source: { placeId: COMMONS_PLACE, status: 'unbound' as const, instanceId: null },
    sharedGames, campaigns: [], personalInstances: [], storyProgress: [],
  }

  // An explicit source link and owner membership are both required. The
  // source link is the existing copy lineage, not a name/appearance match;
  // parentInstanceId describes a subcampaign, not a personal copy.
  const [campaignRows, owners] = await Promise.all([
    db.campaign.findMany({
      where: { instanceId: root.id, status: 'LIVE', suspendedAt: null },
      select: { id: true, slug: true, name: true,
        memberships: { where: { playerId }, select: { id: true }, take: 1 } },
      orderBy: { slug: 'asc' },
    }),
    db.instanceMembership.findMany({
      where: { playerId, roleKey: 'owner', instance: { sourceInstanceId: root.id } },
      select: { instance: { select: { id: true, slug: true, name: true, portalAdventureId: true } } },
      orderBy: { instanceId: 'asc' },
    }),
  ])
  const campaigns = campaignRows.map(c => ({
    id: c.id, slug: c.slug, name: c.name, enrolled: c.memberships.length > 0,
  }))
  const personalInstances = owners.map(({ instance }) => ({
    ...instance, sourceInstanceId: root.id,
  }))
  // Story progress is the native PlayerAdventureProgress row, not the URL
  // hash or a new storage model. The projection intentionally omits stateData
  // (which may contain private practice content), and never accepts IDs from
  // clients. Campaign access is not granted by mere inheritance.
  const adventureIds = [...new Set([root.portalAdventureId, ...personalInstances.map(i => i.portalAdventureId)]
    .filter((id): id is string => !!id))]
  const progress = adventureIds.length ? await db.playerAdventureProgress.findMany({
    where: { playerId, adventureId: { in: adventureIds } },
    select: { adventureId: true, currentNodeId: true, updatedAt: true },
    orderBy: { adventureId: 'asc' },
  }) : []
  return {
    source: { placeId: COMMONS_PLACE, status: 'resolved' as const, instanceId: root.id },
    sharedGames, campaigns, personalInstances,
    storyProgress: progress.map(p => ({ adventureId: p.adventureId,
      currentNodeId: p.currentNodeId, updatedAt: p.updatedAt.toISOString() })),
  }
}
export type CommonsAccountContext = Awaited<ReturnType<typeof readCommonsAccountContext>>
