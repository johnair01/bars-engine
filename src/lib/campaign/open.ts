/**
 * @file Open a campaign as a named player: create it, move it through review, make its invite link.
 * @description One set of rules for two callers: the admin pages (src/actions/campaign-crud.ts and campaign-approval.ts, which
 * read the player from their sign-in cookie) and the MCP tool open_campaign (src/lib/mcp/open-campaign.ts, which reads the
 * player from the OAuth sign-in). Every function takes the player's id on trust, so this file must never be a 'use server'
 * file: its exports would then be callable from a browser with any id.
 */
import { randomBytes } from 'node:crypto'
import { Prisma, type CampaignStatus } from '@prisma/client'
import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { validateCampaignParentAssignment } from '@/lib/campaign-hierarchy'
import { fireLifecycleHooks, validateTransition, type RequiredRole } from '@/lib/campaign-lifecycle'
import '@/lib/campaign-lifecycle-hooks' // registers the share-link hook that approval fires
import { publicOrigin } from '@/lib/mcp-oauth'
import { checkHelperInvite, HELPER_TARGET, writeHelperInvite } from '@/lib/council/access'
import { campaignInvitePath } from './invite-join'

export type ActionResult = { success: true; message: string } | { error: string }

/** True when the player holds the global `admin` role. */
export async function isGlobalAdmin(playerId: string): Promise<boolean> {
  const row = await db.playerRole.findFirst({
    where: { playerId, role: { key: 'admin' } },
  })
  return !!row
}

/**
 * True when the player is an admin, or holds owner/steward membership on the
 * given instance. Used for campaign creation (no campaign exists yet).
 */
export async function isStewardPlusForInstance(
  playerId: string,
  instanceId: string
): Promise<boolean> {
  if (await isGlobalAdmin(playerId)) return true

  const membership = await db.instanceMembership.findUnique({
    where: {
      instanceId_playerId: {
        instanceId,
        playerId,
      },
    },
  })

  return membership?.roleKey === 'owner' || membership?.roleKey === 'steward'
}

/**
 * True when the player is an admin, or holds owner/steward membership on the
 * instance that owns the given campaign.
 */
export async function isStewardPlusForCampaign(
  playerId: string,
  campaignId: string
): Promise<boolean> {
  if (await isGlobalAdmin(playerId)) return true

  const campaign = await db.campaign.findUnique({
    where: { id: campaignId },
    select: { instanceId: true },
  })
  if (!campaign) return false

  return isStewardPlusForInstance(playerId, campaign.instanceId)
}

export type CreateCampaignInput = {
  /** Instance this campaign belongs to */
  instanceId: string
  /** Human-readable campaign name */
  name: string
  /** URL-safe slug (unique) */
  slug: string
  /** Rich description for campaign landing */
  description?: string
  /** Allyship domain focus */
  allyshipDomain?: string
  /** Wake Up copy */
  wakeUpContent?: string
  /** Show Up copy */
  showUpContent?: string
  /** Story bridge copy */
  storyBridgeCopy?: string
  /** L1: Quest template configuration (array of quest entries or object) */
  questTemplateConfig?: Record<string, unknown> | Record<string, unknown>[]
  /** L1: Invite configuration */
  inviteConfig?: Record<string, unknown>
  /** Scheduled start */
  startDate?: string | null
  /** Scheduled end */
  endDate?: string | null
  /** Optional parent campaign (same instance only) */
  parentCampaignId?: string | null
}

export type CreateCampaignResult =
  | { success: true; campaignId: string; slug: string }
  | { error: string }

/** Create a DRAFT campaign. The player must be an admin, or an owner or steward of the instance. */
export async function createCampaignAs(
  playerId: string,
  input: CreateCampaignInput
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

export type GenerateInviteLinkInput = {
  /** Campaign to generate invite for */
  campaignId: string
  /** Max number of times this invite can be used (default: unlimited = 0) */
  maxUses?: number
  /** Optional personal message from the inviter */
  message?: string
  /** Make a helper link: one person, one use, 14 days, and the Council role with the campaign. Needs a Council manager. */
  helper?: { name?: unknown; role?: unknown }
}

export type GenerateInviteLinkResult =
  | { success: true; inviteUrl: string; token: string; inviteId: string; helperExpiresAt?: string }
  | { error: string }

/**
 * Generate a unique invite link for a campaign.
 *
 * Creates an Invite record linked to the campaign and its parent instance,
 * returning a shareable URL that recipients can use to join.
 *
 * Requires Steward+ role on the campaign's parent instance.
 * Campaign must be in LIVE or APPROVED status to generate invites.
 */
/** Make an invite link for an APPROVED or LIVE campaign. */
export async function inviteLinkAs(
  playerId: string,
  input: GenerateInviteLinkInput
): Promise<GenerateInviteLinkResult> {
  // --- Steward+ guard ---
  const allowed = await isStewardPlusForCampaign(playerId, input.campaignId)
  if (!allowed) {
    return { error: 'Not authorized — steward or higher role required' }
  }

  // --- Fetch campaign & verify status ---
  const campaign = await db.campaign.findUnique({
    where: { id: input.campaignId },
    select: {
      id: true,
      slug: true,
      status: true,
      instanceId: true,
      name: true,
    },
  })
  if (!campaign) return { error: 'Campaign not found' }

  // Only LIVE or APPROVED campaigns can have invite links
  const invitableStatuses: CampaignStatus[] = ['LIVE', 'APPROVED']
  if (!invitableStatuses.includes(campaign.status as CampaignStatus)) {
    return {
      error: `Cannot generate invite links for a ${campaign.status} campaign — campaign must be APPROVED or LIVE`,
    }
  }

  const helper = input.helper ? await checkHelperInvite(playerId, input.helper) : null
  if (helper && !helper.ok) return { error: helper.error }

  // --- Generate secure token ---
  const token = randomBytes(24).toString('base64url')

  // --- Create the invite record ---
  const { invite, council } = await db.$transaction(async (tx) => {
    const council = helper?.ok ? await writeHelperInvite(tx, { actorPlayerId: playerId, label: helper.label, role: helper.role, token }) : null
    const invite = await tx.invite.create({ data: {
      token,
      status: 'active',
      maxUses: council ? 1 : input.maxUses && input.maxUses > 0 ? input.maxUses : 0, // 0 = unlimited
      uses: 0,
      forgerId: playerId,
      instanceId: campaign.instanceId,
      campaignId: campaign.id,
      invitationMessage: input.message?.trim() || null,
      ...(council ? { invitationTargetType: HELPER_TARGET, invitationTargetId: council.id } : {}),
    } })
    return { invite, council }
  })

  // --- Build shareable URL ---
  // The same address the MCP sign-in uses, so a link never comes back without a domain.
  const baseUrl = publicOrigin()

  const inviteUrl = `${baseUrl}${campaignInvitePath(campaign.slug, token)}`

  return {
    success: true,
    inviteUrl,
    token,
    inviteId: invite.id,
    ...(council ? { helperExpiresAt: council.expiresAt.toISOString() } : {}),
  }
}

/**
 * Shared transition executor — validates transition, checks role, updates DB,
 * fires lifecycle hooks. Prevents any bypass of the state machine.
 */
export async function executeTransition(
  campaignId: string,
  targetStatus: CampaignStatus,
  playerId: string,
  extraData?: Record<string, unknown>
): Promise<ActionResult> {
  const campaign = await db.campaign.findUnique({
    where: { id: campaignId },
    select: { status: true, slug: true, instanceId: true },
  })
  if (!campaign) return { error: 'Campaign not found' }

  // --- State machine guard ---
  const validation = validateTransition(
    campaign.status as CampaignStatus,
    targetStatus
  )
  if (!validation.valid) return { error: validation.reason }

  // --- Role guard ---
  const roleOk = await checkRole(
    playerId,
    campaignId,
    validation.requiredRole
  )
  if (!roleOk) {
    return {
      error: validation.requiredRole === 'admin'
        ? 'Not authorized — admin role required'
        : 'Not authorized — steward or higher role required',
    }
  }

  // --- Execute the transition ---
  await db.campaign.update({
    where: { id: campaignId },
    data: {
      status: targetStatus,
      ...extraData,
    },
  })

  // --- Fire lifecycle hooks (non-blocking to the caller) ---
  await fireLifecycleHooks({
    campaignId,
    from: campaign.status as CampaignStatus,
    to: targetStatus,
    actorId: playerId,
    metadata: extraData as Record<string, unknown> | undefined,
    timestamp: new Date(),
  })

  revalidatePath(`/campaigns/${campaign.slug}`)
  revalidatePath('/admin/campaigns')

  return { success: true, message: `Campaign status changed to ${targetStatus}` }
}

/**
 * Check whether a player satisfies the required role for a transition.
 */
async function checkRole(
  playerId: string,
  campaignId: string,
  required: RequiredRole
): Promise<boolean> {
  if (required === 'admin') return isGlobalAdmin(playerId)
  return isStewardPlusForCampaign(playerId, campaignId)
}

/** Ask for review: DRAFT or REJECTED to PENDING_REVIEW. */
export const submitForReviewAs = (playerId: string, campaignId: string) =>
  executeTransition(campaignId, 'PENDING_REVIEW', playerId, { submittedAt: new Date(), rejectionReason: null, reviewedById: null, reviewedAt: null })

/** Approve a campaign in review. Admins only. */
export const approveCampaignAs = (playerId: string, campaignId: string) =>
  executeTransition(campaignId, 'APPROVED', playerId, { reviewedById: playerId, reviewedAt: new Date(), rejectionReason: null })
