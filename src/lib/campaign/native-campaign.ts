/**
 * @file Read the native `Campaign` behind a campaign record, or say there is none and who may open it.
 * @description A campaign record on the council board is intent; a `Campaign` row is the campaign players join. A ticket's
 * `serves` edge to a LensGoal is neither. This file reads the native side for `bar_alignment` (tickets
 * cmxur6oz102119o993ngup4ns and cmxxubfpw040e9o99urdqaqi6). Rules:
 *   - The binding is exact: the row's id or slug is the record's id. A near match by name is not a binding.
 *   - Nothing is written. A campaign is opened behind /admin/campaigns/create, or by the MCP tool open_campaign, as a signed-in
 *     admin or steward. An agent on a person's own OAuth sign-in acts as that person; a shared key has no person behind it.
 *   - A campaign that is not LIVE, and the instances open to a steward, are shown only to a council caller. A member reads
 *     the same answer for a hidden campaign as for one that does not exist, as `getCampaign` does.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { stewardInstances } from './steward-instances'

type Db = PrismaClient | Prisma.TransactionClient
const MAX_LISTED = 50
export const ADMISSION_PATH = '/admin/campaigns/create'

/** `council` true: a council key or grant. `playerId`: whose steward rights the instance options are read from. */
export interface NativeReader { council: boolean; playerId?: string | null }

export async function readNativeCampaign(db: Db, recordId: string, reader: NativeReader) {
  const row = await db.campaign.findFirst({
    where: { OR: [{ id: recordId }, { slug: recordId }], ...(reader.council ? {} : { status: 'LIVE' as const }) },
    select: { id: true, slug: true, name: true, status: true, allyshipDomain: true, parentCampaignId: true, createdById: true,
      instance: { select: { id: true, slug: true, name: true, campaignRef: true } }, _count: { select: { memberships: true } } },
  })
  if (!row) {
    if (!reader.council) return { status: 'missing' as const }
    const offer = reader.playerId ? await stewardInstances(db, reader.playerId) : { authority: 'none' as const, instances: [] }
    return {
      status: 'missing' as const,
      admission: {
        by: 'a signed-in admin, or an owner or steward of the instance', at: ADMISSION_PATH, tool: 'open_campaign', slug: recordId,
        authority: offer.authority,
        instances: offer.instances.slice(0, MAX_LISTED).map(i => ({ id: i.id, slug: i.slug, name: i.name, campaigns: i.campaigns.map(c => ({ id: c.id, slug: c.slug, name: c.name, status: c.status })) })),
        ...(offer.instances.length > MAX_LISTED ? { more: offer.instances.length - MAX_LISTED } : {}),
      },
    }
  }
  const refs = [row.id, row.slug]
  const [milestones, quests] = await Promise.all([
    db.campaignMilestone.findMany({ where: { campaignRef: { in: refs }, ...(reader.council ? {} : { status: { in: ['active', 'complete'] } }) },
      orderBy: { createdAt: 'asc' }, take: MAX_LISTED, select: { id: true, title: true, status: true, targetValue: true, currentValue: true } }),
    // A private BAR is its owner's: it is never listed here, for any caller.
    db.customBar.findMany({ where: { campaignRef: { in: refs }, type: 'quest', archivedAt: null, visibility: { in: reader.council ? ['public', 'campaign'] : ['public'] } },
      orderBy: { createdAt: 'asc' }, take: MAX_LISTED, select: { id: true, title: true, status: true } }),
  ])
  const { _count, instance, createdById, ...campaign } = row
  // The milestone page and `proposeMilestone` find a campaign through its instance's slug or campaignRef, not Campaign.slug.
  const milestonePage = refs.includes(instance.slug) || (!!instance.campaignRef && refs.includes(instance.campaignRef))
  return {
    status: 'resolved' as const, campaign, instance: { id: instance.id, slug: instance.slug, name: instance.name },
    ...(reader.council ? { createdById, members: _count.memberships } : {}), milestones, quests,
    ...(reader.council && !milestonePage ? { milestoneAuthoring: 'refused: no instance has this campaign as its slug or campaignRef' } : {}),
  }
}
