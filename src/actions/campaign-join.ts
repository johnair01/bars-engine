'use server'

import { JOINED } from '@/lib/campaign/player-campaigns'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { InviteFullError, inviteIsFull, joinThroughInvite } from '@/lib/campaign/invite-join'
import { HelperLinkError } from '@/lib/council/access'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type JoinCampaignResult =
  | { success: true; campaignSlug: string; campaignName: string; alreadyMember: boolean }
  | { error: string }

// ---------------------------------------------------------------------------
// joinCampaign
// ---------------------------------------------------------------------------

/**
 * Join a campaign via an invite token.
 *
 * Flow:
 *   1. Authenticate the current player (cookie-based).
 *   2. Load the Invite by token — verify it exists, is active, and has capacity.
 *   3. Verify the invite is linked to a Campaign in APPROVED or LIVE status.
 *   4. In a single transaction:
 *      a. Upsert InstanceMembership on the campaign's parent Instance and CampaignMembership on the campaign.
 *      b. Increment Invite.uses (mark exhausted when maxUses is reached; 0 is no limit).
 *   5. Revalidate relevant paths and return campaign info for redirect.
 */
export async function joinCampaign(token: string): Promise<JoinCampaignResult> {
  // ── 1. Auth ──────────────────────────────────────────────────────────
  const player = await getCurrentPlayer()
  if (!player) {
    return { error: 'Authentication required. Please sign in to join this campaign.' }
  }

  const playerId = player.id

  // ── 2. Validate invite token ─────────────────────────────────────────
  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    return { error: 'Invalid invite token.' }
  }

  const invite = await db.invite.findUnique({
    where: { token: token.trim() },
    select: {
      id: true,
      token: true,
      status: true,
      uses: true,
      maxUses: true,
      campaignId: true,
      instanceId: true,
      preassignedRoleKey: true,
      campaign: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          instanceId: true,
        },
      },
    },
  })

  if (!invite) {
    return { error: 'Invitation not found. The link may be invalid or expired.' }
  }

  if (invite.status !== 'active') {
    return { error: 'This invitation is no longer active.' }
  }

  if (inviteIsFull(invite)) {
    return { error: 'This invitation has reached its maximum number of uses.' }
  }

  // ── 3. Validate campaign ─────────────────────────────────────────────
  if (!invite.campaign) {
    return { error: 'This invitation is not linked to a campaign.' }
  }

  const { campaign } = invite

  if (campaign.status !== 'APPROVED' && campaign.status !== 'LIVE') {
    return { error: 'This campaign is not currently accepting new members.' }
  }

  // Determine the instance to join — campaign's parent Instance
  const instanceId = campaign.instanceId

  // ── 4. Join: both memberships and one use of the invite ──────────────
  let alreadyMember = false
  try {
    ;({ alreadyMember } = await db.$transaction((tx) => joinThroughInvite(tx, { playerId, campaignId: campaign.id, instanceId, invite })))
  } catch (err) {
    if (err instanceof InviteFullError) return { error: 'This invitation has reached its maximum number of uses.' }
    if (err instanceof HelperLinkError) return { error: err.message }
    // Handle race condition: membership may have been created between the
    // check and the transaction (rare but possible under concurrency).
    if (
      err instanceof Error &&
      err.message.includes('Unique constraint')
    ) {
      return {
        success: true,
        campaignSlug: campaign.slug,
        campaignName: campaign.name,
        alreadyMember: true,
      }
    }

    console.error('[joinCampaign] Transaction failed:', err)
    return { error: 'Something went wrong joining the campaign. Please try again.' }
  }

  // ── 5. Revalidate and return ─────────────────────────────────────────
  revalidatePath('/', 'layout')
  revalidatePath(`/campaigns/${campaign.slug}`)

  return {
    success: true,
    campaignSlug: campaign.slug,
    campaignName: campaign.name,
    alreadyMember,
  }
}

// ---------------------------------------------------------------------------
// validateCampaignInviteToken (read-only helper)
// ---------------------------------------------------------------------------

/**
 * Lightweight token validation for UI gating (e.g. show join button vs error).
 * Does NOT mutate anything — safe to call on page load.
 *
 * Returns basic campaign info if the token is valid and campaign is joinable,
 * or an error string explaining why not.
 */
export type ValidateTokenResult =
  | {
      valid: true
      campaignId: string
      campaignSlug: string
      campaignName: string
      instanceName: string
      isAuthenticated: boolean
      isAlreadyMember: boolean
    }
  | { valid: false; reason: string }

export async function validateCampaignInviteToken(
  token: string,
): Promise<ValidateTokenResult> {
  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    return { valid: false, reason: 'Missing invite token.' }
  }

  const invite = await db.invite.findUnique({
    where: { token: token.trim() },
    select: {
      status: true,
      uses: true,
      maxUses: true,
      campaign: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          instanceId: true,
          instance: { select: { name: true } },
        },
      },
    },
  })

  if (!invite) {
    return { valid: false, reason: 'Invitation not found.' }
  }

  if (invite.status !== 'active') {
    return { valid: false, reason: 'This invitation is no longer active.' }
  }

  if (inviteIsFull(invite)) {
    return { valid: false, reason: 'This invitation has been fully used.' }
  }

  if (!invite.campaign) {
    return { valid: false, reason: 'This invitation is not linked to a campaign.' }
  }

  const { campaign } = invite

  if (campaign.status !== 'APPROVED' && campaign.status !== 'LIVE') {
    return { valid: false, reason: 'This campaign is not currently accepting members.' }
  }

  // Check auth + existing membership
  const player = await getCurrentPlayer()
  const isAuthenticated = !!player

  let isAlreadyMember = false
  if (player) {
    const membership = await db.campaignMembership.findFirst({
      where: { campaignId: campaign.id, playerId: player.id, ...JOINED },
      select: { id: true },
    })
    isAlreadyMember = !!membership
  }

  return {
    valid: true,
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    campaignName: campaign.name,
    instanceName: campaign.instance.name,
    isAuthenticated,
    isAlreadyMember,
  }
}
