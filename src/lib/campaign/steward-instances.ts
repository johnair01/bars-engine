/**
 * @file The instances a player may open a campaign in: every instance for a global admin, else those where the player is
 * owner or steward. One rule, read by the create-campaign wizard (`listStewardInstances`) and by the board's native
 * campaign readback (native-campaign.ts). It reads only.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

const CAMPAIGN_PICK = { orderBy: { name: 'asc' }, select: { id: true, slug: true, name: true, parentCampaignId: true, status: true } } as const
const INSTANCE_PICK = { id: true, slug: true, name: true, _count: { select: { campaigns: true } }, campaigns: CAMPAIGN_PICK } as const

export type StewardAuthority = 'admin' | 'steward' | 'none'

export async function stewardInstances(db: Db, playerId: string) {
  const admin = !!(await db.playerRole.findFirst({ where: { playerId, role: { key: 'admin' } }, select: { id: true } }))
  const rows = await db.instance.findMany({
    where: admin ? undefined : { memberships: { some: { playerId, roleKey: { in: ['owner', 'steward'] } } } },
    orderBy: { name: 'asc' }, select: INSTANCE_PICK,
  })
  const instances = rows.map(i => ({ id: i.id, slug: i.slug, name: i.name, campaignCount: i._count.campaigns, campaigns: i.campaigns }))
  const authority: StewardAuthority = admin ? 'admin' : instances.length ? 'steward' : 'none'
  return { authority, instances }
}
