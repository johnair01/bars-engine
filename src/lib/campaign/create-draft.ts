import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'
import { revalidatePath } from 'next/cache'
import { validateCampaignParentAssignment } from '@/lib/campaign-hierarchy'
import type { CreateCampaignInput, CreateCampaignResult } from '@/actions/campaign-crud'

/** Internal service. Unlike a `use server` export, actor ID cannot be supplied by a browser client. */
export async function isGlobalAdmin(playerId: string): Promise<boolean> {
  return !!(await db.playerRole.findFirst({ where: { playerId, role: { key: 'admin' } } }))
}

export async function isStewardPlusForInstance(playerId: string, instanceId: string): Promise<boolean> {
  if (await isGlobalAdmin(playerId)) return true
  const membership = await db.instanceMembership.findUnique({ where: { instanceId_playerId: { instanceId, playerId } } })
  return membership?.roleKey === 'owner' || membership?.roleKey === 'steward'
}

/** Shared steward gate for the UI and authenticated MCP administration. */
export async function createCampaignForActor(
  input: CreateCampaignInput, playerId: string,
): Promise<CreateCampaignResult> {

  // --- Steward+ guard on the target instance ---
  const allowed = await isStewardPlusForInstance(playerId, input.instanceId)
  if (!allowed) {
    return { error: 'Not authorized — steward or higher role required on this instance' }
  }

  // --- Validate required fields ---
  if (!input.name?.trim()) return { error: 'Campaign name is required' }
  if (!input.slug?.trim()) return { error: 'Campaign slug is required' }

  // Sanitise slug: lowercase, alphanumeric + hyphens only
  const slug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')

  if (!slug) return { error: 'Invalid slug — must contain at least one alphanumeric character' }

  // --- Check instance exists ---
  const instance = await db.instance.findUnique({
    where: { id: input.instanceId },
    select: { id: true },
  })
  if (!instance) return { error: 'Instance not found' }

  // --- Check slug uniqueness ---
  const existing = await db.campaign.findUnique({
    where: { slug },
    select: { id: true },
  })
  if (existing) return { error: `A campaign with slug "${slug}" already exists` }

  const parentCheck = await validateCampaignParentAssignment(db, {
    instanceId: input.instanceId,
    parentCampaignId: input.parentCampaignId,
  })
  if ('error' in parentCheck) return { error: parentCheck.error }

  // --- Create the campaign in DRAFT status ---
  const createData: Prisma.CampaignUncheckedCreateInput = {
      slug,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      status: 'DRAFT',
      allyshipDomain: input.allyshipDomain || null,
      wakeUpContent: input.wakeUpContent?.trim() || null,
      showUpContent: input.showUpContent?.trim() || null,
      storyBridgeCopy: input.storyBridgeCopy?.trim() || null,
      questTemplateConfig: input.questTemplateConfig
        ? (input.questTemplateConfig as Prisma.InputJsonValue)
        : undefined,
      inviteConfig: input.inviteConfig
        ? (input.inviteConfig as Prisma.InputJsonValue)
        : undefined,
      startDate: input.startDate ? new Date(input.startDate) : null,
      endDate: input.endDate ? new Date(input.endDate) : null,
      instanceId: input.instanceId,
      createdById: playerId,
      parentCampaignId: input.parentCampaignId?.trim() || null,
  }

  const campaign = await db.campaign.create({
    data: createData,
  })

  revalidatePath('/campaigns')
  revalidatePath(`/campaigns/${slug}`)

  return { success: true, campaignId: campaign.id, slug: campaign.slug }
}
