import { beforeEach, describe, expect, it, vi } from 'vitest'

const getCurrentPlayer = vi.fn()
const findMany = vi.fn()
vi.mock('@/lib/auth', () => ({ getCurrentPlayer }))
vi.mock('@/lib/db', () => ({ db: { satchelInsightGrant: { findMany: async () => [] }, customBar: { findMany } } }))

describe('Commons native BAR satchel read', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('requires a signed-in player', async () => {
    getCurrentPlayer.mockResolvedValue(null)
    const { GET } = await import('@/app/api/creations/owned-bars/route')
    expect((await GET()).status).toBe(401)
    expect(findMany).not.toHaveBeenCalled()
  })

  // Observed native writer tags, sampled as otherwise eligible sources; never a production allowlist.
  it.each(['insight', 'quest', 'vibe', 'story', 'bar', 'promise_move', 'event_invite', 'charge_capture', 'appreciation', 'campaign_kernel', 'claim', 'doc', 'image', 'move', 'outer_news', 'select', 'self_report', 'text', 'textarea', 'tutorial'])('reads the owner’s active %s BARs and preserves identity and type', async (type) => {
    getCurrentPlayer.mockResolvedValue({ id: 'player-a' })
    findMany.mockResolvedValue([{
      id: 'cmy35xo8z0s8i9o99w5ngrn1t', title: 'Original', description: 'Seed', type,
      createdAt: new Date('2026-12-29T00:00:00Z'), seedMetabolization: null,
      inputs: '[]', assets: [],
    }])
    const { GET } = await import('@/app/api/creations/owned-bars/route')
    const response = await GET()
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      creatorId: 'player-a',
      status: 'active', archivedAt: null,
      // A workbench BAR is read inside its creation, unless it has been planted.
      OR: [{ questSource: null }, { questSource: { not: 'commons-workbench' } }, { gardenId: { not: null } }],
    } }))
    expect(body.bars).toEqual([expect.objectContaining({
      id: 'cmy35xo8z0s8i9o99w5ngrn1t', title: 'Original', type,
      revision: expect.stringMatching(/^[a-f0-9]{64}$/), media: [],
    })])
    expect((await GET()).headers.get('Cache-Control')).toBe('private, no-store')
  })
})
