import { beforeEach, describe, expect, it, vi } from 'vitest'

const { auth, steward, db } = vi.hoisted(() => {
  const auth = vi.fn()
  const steward = vi.fn()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = {
    lensGoal: { findUnique: vi.fn() },
    campaign: { findFirst: vi.fn() },
    campaignMembership: { findUnique: vi.fn() },
    customBar: { findUnique: vi.fn() },
    campaignMilestone: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  }
  db.$transaction = vi.fn(async (fn: (tx: typeof db) => unknown) => fn(db))
  return { auth, steward, db }
})

vi.mock('@/lib/auth', () => ({ getCurrentPlayer: () => auth() }))
vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/actions/donation-cta', () => ({ assertCanEditInstanceDonation: () => steward() }))

import { admitEvidenceMilestone, linkEvidenceMilestones, proposeEvidenceMilestone } from '../evidence-milestones'

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue({ id: 'player-1' })
  steward.mockResolvedValue(false)
  db.lensGoal.findUnique.mockResolvedValue({ id: 'goal-1', playerId: 'player-1', archivedAt: null })
  db.campaign.findFirst.mockResolvedValue({ id: 'campaign-1', instanceId: 'instance-1', createdById: 'other' })
  db.campaignMembership.findUnique.mockResolvedValue(null)
  db.customBar.findUnique.mockResolvedValue({ id: 'bar-1', creatorId: 'player-1', visibility: 'private', archivedAt: null })
  db.campaignMilestone.findUnique.mockResolvedValue(null)
  db.campaignMilestone.create.mockResolvedValue({ id: 'milestone-1' })
  db.campaignMilestone.updateMany.mockResolvedValue({ count: 1 })
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db))
})

describe('evidence milestone admission', () => {
  it('binds a personal proposal to an owned LensGoal and keeps it proposed', async () => {
    const result = await proposeEvidenceMilestone({ custody: 'personal', campaignId: 'goal-1',
      conditionKey: 'one-npc-action', title: 'An NPC acts', sourceBarId: 'bar-1' })
    expect(result).toEqual({ success: true, value: { milestoneId: 'milestone-1', status: 'proposed' } })
    expect(db.campaignMilestone.create.mock.calls[0][0].data).toMatchObject({
      campaignRef: 'lens-goal:goal-1', custody: 'personal', milestoneKind: 'evidence',
      conditionKey: 'one-npc-action', sourceBarId: 'bar-1', status: 'proposed',
    })
  })

  it('routes the same condition in one campaign to its existing milestone', async () => {
    db.campaignMilestone.findUnique.mockResolvedValue({ id: 'existing' })
    expect(await proposeEvidenceMilestone({ custody: 'personal', campaignId: 'goal-1',
      conditionKey: 'one-npc-action', title: 'Again' })).toMatchObject({ error: expect.stringContaining('existing') })
    expect(db.campaignMilestone.create).not.toHaveBeenCalled()
  })

  it('refuses an unauthorized public admission, then accepts a steward', async () => {
    db.campaignMilestone.findUnique.mockResolvedValue({ id: 'm', campaignRef: 'campaign-1',
      custody: 'public', milestoneKind: 'evidence', status: 'proposed' })
    expect(await admitEvidenceMilestone('m')).toMatchObject({ error: expect.stringContaining('authority') })
    expect(db.campaignMilestone.updateMany).not.toHaveBeenCalled()
    steward.mockResolvedValue(true)
    expect(await admitEvidenceMilestone('m')).toEqual({ success: true, value: { status: 'active' } })
    expect(db.campaignMilestone.updateMany.mock.calls[0][0].where).toMatchObject({
      id: 'm', status: 'proposed', milestoneKind: 'evidence',
    })
  })

  it('links only two separately admitted milestones under both authorities', async () => {
    const personal = { id: 'p', campaignRef: 'lens-goal:goal-1', custody: 'personal',
      milestoneKind: 'evidence', status: 'active', conditionKey: 'same-condition',
      sourceBarId: 'bar-1', linkedMilestoneId: null as string | null }
    const publicMilestone = { id: 'c', campaignRef: 'campaign-1', custody: 'public',
      milestoneKind: 'evidence', status: 'active', conditionKey: 'same-condition',
      sourceBarId: 'bar-1', linkedMilestoneId: null as string | null }
    db.campaignMilestone.findUnique.mockImplementation(async ({ where, select }: { where: { id: string }; select?: object }) => {
      const row = where.id === 'p' ? personal : publicMilestone
      return select ? { linkedMilestoneId: row.linkedMilestoneId } : row
    })
    steward.mockResolvedValue(true)
    db.campaignMilestone.updateMany.mockImplementation(async ({ where, data }: { where: { id: string }; data: { linkedMilestoneId: string } }) => {
      if (where.id === 'p') personal.linkedMilestoneId = data.linkedMilestoneId
      else publicMilestone.linkedMilestoneId = data.linkedMilestoneId
      return { count: 1 }
    })
    expect(await linkEvidenceMilestones('p', 'c')).toEqual({ success: true, value: { linked: true } })
    expect(personal.linkedMilestoneId).toBe('c')
    expect(publicMilestone.linkedMilestoneId).toBe('p')
  })
})
