'use server'

import { db } from '@/lib/db'
import { cookies } from 'next/headers'
import { approveCampaignAs, executeTransition, isGlobalAdmin, submitForReviewAs, type ActionResult } from '@/lib/campaign/open'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function getPlayerId(): Promise<string | null> {
  const cookieStore = await cookies()
  return cookieStore.get('bars_player_id')?.value ?? null
}

// ---------------------------------------------------------------------------
// listCampaignsForReview — Admin fetches campaigns filtered by status
// ---------------------------------------------------------------------------

export async function listCampaignsForReview(
  statusFilter?: string
) {
  const playerId = await getPlayerId()
  if (!playerId) return []

  if (!(await isGlobalAdmin(playerId))) return []

  const where = statusFilter && statusFilter !== 'all'
    ? { status: statusFilter as 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'DRAFT' | 'LIVE' | 'ARCHIVED' }
    : {}

  const campaigns = await db.campaign.findMany({
    where,
    orderBy: [
      { submittedAt: 'desc' },
      { createdAt: 'desc' },
    ],
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      status: true,
      allyshipDomain: true,
      shareUrl: true,
      submittedAt: true,
      createdAt: true,
      startDate: true,
      endDate: true,
      rejectionReason: true,
      reviewedAt: true,
      createdBy: { select: { id: true, name: true, contactValue: true } },
      reviewedBy: { select: { id: true, name: true } },
      instance: { select: { id: true, name: true } },
    },
  })

  return campaigns as typeof campaigns
}

export type ReviewQueueCampaign = Awaited<ReturnType<typeof listCampaignsForReview>>[number]

// ---------------------------------------------------------------------------
// submitForReview  —  Steward+ submits a DRAFT campaign for admin review
// ---------------------------------------------------------------------------

export async function submitForReview(
  campaignId: string
): Promise<ActionResult> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not authenticated' }

  return submitForReviewAs(playerId, campaignId)
}

// ---------------------------------------------------------------------------
// approveCampaign  —  Admin approves a PENDING_REVIEW campaign
// ---------------------------------------------------------------------------

export async function approveCampaign(
  campaignId: string
): Promise<ActionResult> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not authenticated' }

  return approveCampaignAs(playerId, campaignId)
}

// ---------------------------------------------------------------------------
// rejectCampaign  —  Admin rejects a PENDING_REVIEW campaign with a reason
// ---------------------------------------------------------------------------

export async function rejectCampaign(
  campaignId: string,
  reason: string
): Promise<ActionResult> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not authenticated' }

  if (!reason?.trim()) {
    return { error: 'A rejection reason is required' }
  }

  return executeTransition(campaignId, 'REJECTED', playerId, {
    reviewedById: playerId,
    reviewedAt: new Date(),
    rejectionReason: reason.trim(),
  })
}

// ---------------------------------------------------------------------------
// goLiveCampaign  —  Admin launches an APPROVED campaign (APPROVED → LIVE)
// ---------------------------------------------------------------------------

export async function goLiveCampaign(
  campaignId: string
): Promise<ActionResult> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not authenticated' }

  return executeTransition(campaignId, 'LIVE', playerId)
}

// ---------------------------------------------------------------------------
// archiveCampaign  —  Steward+ archives a LIVE campaign (LIVE → ARCHIVED)
// ---------------------------------------------------------------------------

export async function archiveCampaign(
  campaignId: string
): Promise<ActionResult> {
  const playerId = await getPlayerId()
  if (!playerId) return { error: 'Not authenticated' }

  return executeTransition(campaignId, 'ARCHIVED', playerId)
}
