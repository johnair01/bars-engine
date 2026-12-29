import { describe, expect, it } from 'vitest'
import { resolveInstanceForCampaign } from '../instance-for-campaign'

const campaigns = [{ id: 'c1', slug: 'courage', name: 'Courage', instanceId: 'calrunia-id' }]
const instances = [
  { id: 'calrunia-id', slug: 'calrunia', campaignRef: null, name: 'Calrunia' },
  { id: 'old-id', slug: 'old', campaignRef: 'old-ref', name: 'Old campaign' },
]
type Where = { where: { OR: Record<string, string>[] } }
const first = (rows: Record<string, unknown>[]) => async ({ where }: Where) =>
  rows.find((r) => where.OR.some((o) => Object.entries(o).every(([k, v]) => r[k] === v))) ?? null
const db = { campaign: { findFirst: first(campaigns) }, instance: { findFirst: first(instances) } } as never

describe('resolveInstanceForCampaign', () => {
  it('finds the shared instance that holds a campaign, by slug or id', async () => {
    expect(await resolveInstanceForCampaign(db, 'courage')).toEqual({ id: 'calrunia-id', name: 'Courage', ref: 'courage', shared: true })
    expect(await resolveInstanceForCampaign(db, ' c1 ')).toMatchObject({ id: 'calrunia-id', ref: 'courage' })
  })
  it('still finds an older campaign by its instance', async () => {
    expect(await resolveInstanceForCampaign(db, 'old-ref')).toMatchObject({ id: 'old-id', ref: 'old-ref', shared: false })
    expect((await resolveInstanceForCampaign(db, 'old'))?.id).toBe('old-id')
  })
  it('answers nothing for a ref nobody holds', async () => {
    expect(await resolveInstanceForCampaign(db, 'nope')).toBeNull()
    expect(await resolveInstanceForCampaign(db, ' ')).toBeNull()
  })
})
