/**
 * Resolve the place a campaign's work is filed under, by ref or slug. The active instance answers only for the unnamed
 * default campaign.
 */

import { db } from '@/lib/db'
import { getActiveInstance } from '@/actions/instance'
import type { AllyshipDomain } from '@/lib/kotter'

export const CAMPAIGN_INSTANCE_HUB_SELECT = {
  id: true,
  campaignRef: true,
  slug: true,
  kotterStage: true,
  allyshipDomain: true,
  targetDescription: true,
  narrativeKernel: true,
} as const

export type CampaignInstanceHubRow = {
  id: string
  campaignRef: string | null
  slug: string | null
  /** For a shared instance this is the place's stage, the same for every campaign in it. Read it; never advance it. */
  kotterStage: number | null
  allyshipDomain: string | null
  targetDescription: string | null
  narrativeKernel: string | null
  /** The campaign inside a shared instance, or null when the instance is the campaign. */
  campaignId: string | null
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
  if (!ref) return null
  const named = await db.instance.findFirst({
    where: { OR: [{ campaignRef: ref }, { slug: ref }] },
    select: CAMPAIGN_INSTANCE_HUB_SELECT,
  })
  if (named) return { ...named, campaignId: null }

  // A campaign opened inside a shared instance: the instance's id and stage, and everything else the campaign's own.
  const campaign = await db.campaign.findFirst({
    where: { OR: [{ slug: ref }, { id: ref }] },
    select: {
      id: true, slug: true, description: true, allyshipDomain: true, campaignFlavorLayers: true,
      instance: { select: CAMPAIGN_INSTANCE_HUB_SELECT },
    },
  })
  if (campaign) {
    return {
      ...campaign.instance,
      campaignId: campaign.id,
      campaignRef: campaign.slug,
      allyshipDomain: campaign.allyshipDomain ?? campaign.instance.allyshipDomain,
      targetDescription: campaign.description,
      narrativeKernel: kernelOfLayers(campaign.campaignFlavorLayers),
    }
  }

  // An unknown ref answers nothing: the active instance would file this player's work under another campaign.
  if (ref !== 'bruised-banana') return null
  const active = await getActiveInstance()
  if (!active || active.campaignRef) return null
  const row = await db.instance.findUnique({ where: { id: active.id }, select: CAMPAIGN_INSTANCE_HUB_SELECT })
  return row && { ...row, campaignId: null }
}

/** A campaign's flavor layers as an object; anything else stored there reads as empty. */
export function flavorLayers(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
}

/** The story premise a campaign in a shared instance keeps on its own row. */
function kernelOfLayers(raw: unknown): string | null {
  const kernel = flavorLayers(raw).narrative_kernel
  return typeof kernel === 'string' && kernel.trim() ? kernel : null
}

export function resolvedCampaignRefFromRow(
  row: CampaignInstanceHubRow,
  fallbackInput: string,
): string {
  return (row.campaignRef ?? row.slug ?? fallbackInput).trim()
}
