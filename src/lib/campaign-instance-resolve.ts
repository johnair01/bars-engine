/**
 * Resolve `Instance` for campaign hub / Kotter flows (ref or slug; the active instance answers only for the unnamed default campaign).
 */

import { db } from '@/lib/db'
import { getActiveInstance } from '@/actions/instance'
import type { AllyshipDomain } from '@/lib/kotter'

export const CAMPAIGN_INSTANCE_HUB_SELECT = {
  campaignRef: true,
  slug: true,
  kotterStage: true,
  allyshipDomain: true,
} as const

export type CampaignInstanceHubRow = {
  campaignRef: string | null
  slug: string | null
  kotterStage: number | null
  allyshipDomain: string | null
}

const VALID_DOMAINS: readonly AllyshipDomain[] = [
  'GATHERING_RESOURCES',
  'SKILLFUL_ORGANIZING',
  'RAISE_AWARENESS',
  'DIRECT_ACTION',
]

export function clampCampaignAllyshipDomain(d: string | null | undefined): AllyshipDomain {
  const x = d as AllyshipDomain
  return VALID_DOMAINS.includes(x) ? x : 'GATHERING_RESOURCES'
}

export async function resolveCampaignInstanceForRef(
  campaignRef: string,
): Promise<CampaignInstanceHubRow | null> {
  const ref = campaignRef.trim()
  let inst = await db.instance.findFirst({
    where: { OR: [{ campaignRef: ref }, { slug: ref }] },
    select: CAMPAIGN_INSTANCE_HUB_SELECT,
  })
  if (!inst) {
    // A campaign opened inside a shared instance: its instance's clock, under its own ref, so what a player makes stays in it.
    const campaign = await db.campaign.findFirst({
      where: { OR: [{ slug: ref }, { id: ref }] },
      select: { slug: true, instance: { select: CAMPAIGN_INSTANCE_HUB_SELECT } },
    })
    if (campaign) return { ...campaign.instance, campaignRef: campaign.slug }
  }
  // An unknown ref answers nothing: the active instance would file this player's work under another campaign.
  if (!inst && ref === 'bruised-banana') {
    const active = await getActiveInstance()
    if (active && !active.campaignRef) {
      inst = await db.instance.findUnique({
        where: { id: active.id },
        select: CAMPAIGN_INSTANCE_HUB_SELECT,
      })
    }
  }
  return inst
}

export function resolvedCampaignRefFromRow(
  row: CampaignInstanceHubRow,
  fallbackInput: string,
): string {
  return (row.campaignRef ?? row.slug ?? fallbackInput).trim()
}
