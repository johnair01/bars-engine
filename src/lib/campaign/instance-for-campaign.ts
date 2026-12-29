/**
 * @file The Instance that holds a campaign.
 * @description Same order as the hub (`hubInstance`, src/actions/campaign-portals.ts): the instance that carries this ref, else
 * the instance of the campaign with this slug or id. A campaign opened inside a shared instance is found only by the second
 * step. The active instance is never answered in its place.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

export async function resolveInstanceForCampaign(
  db: PrismaClient | Prisma.TransactionClient,
  ref: string,
): Promise<{ id: string; name: string } | null> {
  const key = ref.trim()
  if (!key) return null
  const named = await db.instance.findFirst({
    where: { OR: [{ campaignRef: key }, { slug: key }] },
    select: { id: true, name: true },
  })
  if (named) return named
  const campaign = await db.campaign.findFirst({
    where: { OR: [{ slug: key }, { id: key }] },
    select: { name: true, instanceId: true },
  })
  return campaign ? { id: campaign.instanceId, name: campaign.name } : null
}
