import { describe, expect, it, vi } from 'vitest'

const find = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => ({ db: { customBar: { findMany: find } } }))

import { GET } from '../route'

describe('GET /api/patreon/goals', () => {
  it('counts planted and harvested per goal, by key or title, skipping archived and untagged', async () => {
    find.mockResolvedValue([
      { campaignGoal: 'hours', status: 'active', archivedAt: null },
      { campaignGoal: '100 Hours of Cultivation', status: 'completed', archivedAt: null },
      { campaignGoal: 'Book Tour', status: 'harvested', archivedAt: null },
      { campaignGoal: 'books', status: 'active', archivedAt: new Date() },
      { campaignGoal: 'something else', status: 'active', archivedAt: null },
    ])
    const body = await (await GET()).json()
    expect(body.goals).toEqual([
      { key: 'hours', title: '100 Hours of Cultivation', target: 100, planted: 2, harvested: 1 },
      { key: 'books', title: 'Deliver the Books', target: 10, planted: 0, harvested: 0 },
      { key: 'tour', title: 'Book Tour', target: 10, planted: 1, harvested: 1 },
    ])
    expect(body.total).toEqual({ planted: 3, harvested: 2 })
    expect(find.mock.calls[0][0].where.campaignRef).toBe('patreon')
  })
})
