/**
 * @file The Instance that holds a campaign.
 * @description Same order as the hub (`hubInstance`, src/actions/campaign-portals.ts): the instance that carries this ref, else
 * the instance of the campaign with this slug or id. A campaign opened inside a shared instance is found only by the second
 * step. The active instance is never answered in its place.
 *
 * `shared` says the instance only holds the campaign. Its stage, portal draw, money goal and pay links then belong to every
 * campaign inside it: a caller may use the instance for place and permission, never to show or change those as this campaign's.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

export type CampaignInstance = {
  id: string
  name: string
  /** What to file this campaign's rows under: its slug when it was asked for by id. */
  ref: string
  shared: boolean
}

export async function resolveInstanceForCampaign(
  db: PrismaClient | Prisma.TransactionClient,
  ref: string,
): Promise<CampaignInstance | null> {
  const key = ref.trim()
  if (!key) return null
  const named = await db.instance.findFirst({
    where: { OR: [{ campaignRef: key }, { slug: key }] },
    select: { id: true, name: true },
  })
  if (named) return { ...named, ref: key, shared: false }
  const campaign = await db.campaign.findFirst({
    where: { OR: [{ slug: key }, { id: key }] },
    select: { slug: true, name: true, instanceId: true },
  })
  return campaign ? { id: campaign.instanceId, name: campaign.name, ref: campaign.slug, shared: true } : null
}
