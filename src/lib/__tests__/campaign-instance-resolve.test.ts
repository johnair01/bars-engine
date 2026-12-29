import { beforeEach, describe, expect, it, vi } from 'vitest'

const { db, getActiveInstance } = vi.hoisted(() => ({
  db: { instance: { findFirst: vi.fn(), findUnique: vi.fn() }, campaign: { findFirst: vi.fn() } },
  getActiveInstance: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/actions/instance', () => ({ getActiveInstance }))
vi.mock('@/actions/onboarding', () => ({ getOnboardingStatus: async () => ({ isComplete: true }) }))

import { getCampaignMilestoneGuidance } from '@/actions/campaign-milestone-guidance'
import { resolveCampaignInstanceForRef } from '../campaign-instance-resolve'

const calrunia = { campaignRef: null, slug: 'calrunia', kotterStage: 3, allyshipDomain: null }
beforeEach(() => {
  vi.clearAllMocks()
  db.instance.findFirst.mockResolvedValue(null)
  db.campaign.findFirst.mockResolvedValue(null)
  getActiveInstance.mockResolvedValue({ id: 'other', campaignRef: 'other-world', isEventMode: true })
})

describe('a campaign inside a shared instance, with another instance active', () => {
  it('keeps its own ref, by slug or id', async () => {
    db.campaign.findFirst.mockResolvedValue({ slug: 'courage', instance: calrunia })
    for (const ref of ['courage', 'c1']) expect(await resolveCampaignInstanceForRef(ref)).toMatchObject({ campaignRef: 'courage' })
    expect(getActiveInstance).not.toHaveBeenCalled()
  })
  it('an unknown ref answers nothing, never the active instance', async () => {
    expect(await resolveCampaignInstanceForRef('typo')).toBeNull()
  })
  it('the default campaign does not borrow an active instance that carries another ref', async () => {
    expect(await resolveCampaignInstanceForRef('bruised-banana')).toBeNull()
  })
  it('the default campaign still answers from an active instance with no ref', async () => {
    getActiveInstance.mockResolvedValue({ id: 'bb', campaignRef: null })
    db.instance.findUnique.mockResolvedValue({ ...calrunia, slug: 'bb' })
    expect(await resolveCampaignInstanceForRef('bruised-banana')).toMatchObject({ slug: 'bb' })
  })
  it("is not shown the active instance's stage and money", async () => {
    db.campaign.findFirst.mockResolvedValue({ slug: 'courage', name: 'Courage', instanceId: 'calrunia-id' })
    expect(await getCampaignMilestoneGuidance('p', { campaignRef: 'courage' })).toBeNull()
  })
})
