'use server'

/** Evidence milestones live beside legacy numeric CampaignMilestones.
 * The source BAR is an origin, not proof of fruit or completion. Fruit offers
 * remain unavailable until a native accepted-fruit receipt can be verified.
 */
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { assertCanEditInstanceDonation } from '@/actions/donation-cta'

type Custody = 'personal' | 'public'
type Scope = { custody: Custody; campaignId: string }
type Result<T> = { success: true; value: T } | { error: string }

const conditionPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

async function resolveScope(scope: Scope, playerId: string): Promise<
  { custody: Custody; ref: string; mayAdmit: boolean } | { error: string }
> {
  if (scope.custody === 'personal') {
    const goal = await db.lensGoal.findUnique({
      where: { id: scope.campaignId }, select: { id: true, playerId: true, archivedAt: true },
    })
    if (!goal || goal.playerId !== playerId || goal.archivedAt) {
      return { error: 'Personal campaign goal not available to this player.' }
    }
    return { custody: 'personal', ref: `lens-goal:${goal.id}`, mayAdmit: true }
  }
  const campaign = await db.campaign.findFirst({
    where: { OR: [{ id: scope.campaignId }, { slug: scope.campaignId }] },
    select: { id: true, instanceId: true, createdById: true },
  })
  if (!campaign) return { error: 'Public campaign not found.' }
  const membership = await db.campaignMembership.findUnique({
    where: { campaignId_playerId: { campaignId: campaign.id, playerId } },
    select: { role: true },
  })
  const mayAdmit = campaign.createdById === playerId ||
    membership?.role === 'OWNER' || membership?.role === 'STEWARD' ||
    await assertCanEditInstanceDonation(playerId, campaign.instanceId)
  return { custody: 'public', ref: campaign.id, mayAdmit }
}

export async function proposeEvidenceMilestone(input: Scope & {
  conditionKey: string
  title: string
  description?: string
  sourceBarId?: string
}): Promise<Result<{ milestoneId: string; status: 'proposed' }>> {
  const player = await getCurrentPlayer()
  if (!player) return { error: 'Not authenticated.' }
  const conditionKey = input.conditionKey?.trim()
  const title = input.title?.trim()
  if (!conditionPattern.test(conditionKey) || conditionKey.length > 120) {
    return { error: 'Condition key must be a stable lowercase slug.' }
  }
  if (!title || title.length > 120) return { error: 'Give the condition a title (1–120 characters).' }
  const scope = await resolveScope(input, player.id)
  if ('error' in scope) return scope

  const sourceBarId = input.sourceBarId?.trim() || null
  if (sourceBarId) {
    const bar = await db.customBar.findUnique({
      where: { id: sourceBarId }, select: { id: true, creatorId: true, visibility: true, archivedAt: true },
    })
    if (!bar || bar.archivedAt || (bar.creatorId !== player.id && bar.visibility !== 'public')) {
      return { error: 'Source BAR is unavailable to this player.' }
    }
  }
  const existing = await db.campaignMilestone.findUnique({
    where: { campaignRef_conditionKey: { campaignRef: scope.ref, conditionKey } },
    select: { id: true },
  })
  if (existing) return { error: `Condition already belongs to milestone ${existing.id}; contribute there.` }
  try {
    const row = await db.campaignMilestone.create({
      data: {
        campaignRef: scope.ref, milestoneKind: 'evidence', custody: scope.custody,
        conditionKey, title, description: input.description?.trim() || null,
        sourceBarId, proposedByPlayerId: player.id, status: 'proposed',
      }, select: { id: true },
    })
    return { success: true, value: { milestoneId: row.id, status: 'proposed' } }
  } catch {
    // The database unique index also closes concurrent duplicate proposals.
    return { error: 'Could not propose this condition; check for an existing milestone.' }
  }
}

export async function admitEvidenceMilestone(milestoneId: string): Promise<Result<{ status: 'active' }>> {
  const player = await getCurrentPlayer()
  if (!player) return { error: 'Not authenticated.' }
  const row = await db.campaignMilestone.findUnique({
    where: { id: milestoneId },
    select: { id: true, campaignRef: true, custody: true, milestoneKind: true, status: true },
  })
  if (!row || row.milestoneKind !== 'evidence' || !['personal', 'public'].includes(row.custody ?? '')) {
    return { error: 'Evidence milestone not found.' }
  }
  const scope = await resolveScope({
    custody: row.custody as Custody,
    campaignId: row.custody === 'personal' ? row.campaignRef.replace(/^lens-goal:/, '') : row.campaignRef,
  }, player.id)
  if ('error' in scope || !scope.mayAdmit || scope.ref !== row.campaignRef) {
    return { error: 'Campaign acceptance authority required.' }
  }
  if (row.status === 'active') return { success: true, value: { status: 'active' } }
  if (row.status !== 'proposed') return { error: 'Only a proposed milestone can be admitted.' }
  const updated = await db.campaignMilestone.updateMany({
    where: { id: row.id, status: 'proposed', milestoneKind: 'evidence' },
    data: { status: 'active', approvedByPlayerId: player.id, approvedAt: new Date() },
  })
  if (updated.count !== 1) return { error: 'Milestone changed during admission; read it again.' }
  return { success: true, value: { status: 'active' } }
}

export async function linkEvidenceMilestones(personalId: string, publicId: string): Promise<Result<{ linked: true }>> {
  const player = await getCurrentPlayer()
  if (!player) return { error: 'Not authenticated.' }
  if (personalId === publicId) return { error: 'A milestone cannot link to itself.' }
  const [personal, shared] = await Promise.all([
    db.campaignMilestone.findUnique({ where: { id: personalId } }),
    db.campaignMilestone.findUnique({ where: { id: publicId } }),
  ])
  if (!personal || !shared || personal.milestoneKind !== 'evidence' || shared.milestoneKind !== 'evidence' ||
      personal.custody !== 'personal' || shared.custody !== 'public' ||
      personal.status !== 'active' || shared.status !== 'active' ||
      !personal.conditionKey || personal.conditionKey !== shared.conditionKey ||
      (personal.sourceBarId && shared.sourceBarId && personal.sourceBarId !== shared.sourceBarId)) {
    return { error: 'Two separately admitted personal and public evidence milestones are required.' }
  }
  const [owner, steward] = await Promise.all([
    resolveScope({ custody: 'personal', campaignId: personal.campaignRef.replace(/^lens-goal:/, '') }, player.id),
    resolveScope({ custody: 'public', campaignId: shared.campaignRef }, player.id),
  ])
  if ('error' in owner || 'error' in steward || !steward.mayAdmit ||
      owner.ref !== personal.campaignRef || steward.ref !== shared.campaignRef) {
    return { error: 'Linking requires authority over both milestones.' }
  }
  if ((personal.linkedMilestoneId && personal.linkedMilestoneId !== shared.id) ||
      (shared.linkedMilestoneId && shared.linkedMilestoneId !== personal.id)) {
    return { error: 'A milestone is already linked elsewhere.' }
  }
  try {
    await db.$transaction(async (tx) => {
      const first = await tx.campaignMilestone.updateMany({
        where: { id: personal.id, status: 'active', linkedMilestoneId: personal.linkedMilestoneId },
        data: { linkedMilestoneId: shared.id },
      })
      const second = await tx.campaignMilestone.updateMany({
        where: { id: shared.id, status: 'active', linkedMilestoneId: shared.linkedMilestoneId },
        data: { linkedMilestoneId: personal.id },
      })
      if (first.count !== 1 || second.count !== 1) throw new Error('Milestone changed during linking')
    })
  } catch {
    return { error: 'Milestone changed during linking; read it again.' }
  }
  const [a, b] = await Promise.all([
    db.campaignMilestone.findUnique({ where: { id: personal.id }, select: { linkedMilestoneId: true } }),
    db.campaignMilestone.findUnique({ where: { id: shared.id }, select: { linkedMilestoneId: true } }),
  ])
  if (a?.linkedMilestoneId !== shared.id || b?.linkedMilestoneId !== personal.id) {
    return { error: 'Milestone link was not committed.' }
  }
  return { success: true, value: { linked: true } }
}
