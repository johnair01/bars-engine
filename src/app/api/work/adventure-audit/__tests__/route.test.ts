import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { owner, db } = vi.hoisted(() => ({
  owner: vi.fn(async () => false),
  db: {
    adventure: {
      findMany: vi.fn(async () => [{
        id: 'a1', slug: 'one', status: 'DRAFT', adventureType: null, campaignRef: 'gone',
        passages: [{ linkedQuestId: 'q1' }], questAdventureLinks: [],
        questThread: { quests: [{ questId: 'q1' }, { questId: 'q2' }] },
      }]),
    },
    questThread: { findMany: vi.fn(async () => [{ adventureId: 'a1', threadType: 'standard', _count: { quests: 2 } }]) },
    campaign: { findMany: vi.fn(async () => []) },
    instance: { findMany: vi.fn(async () => []) },
  },
}))
vi.mock('@/lib/db', () => ({ db }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: owner }))

import { GET } from '../route'

const ask = (token?: string) => GET(new NextRequest('http://localhost/api/work/adventure-audit',
  token ? { headers: { authorization: `Bearer ${token}` } } : undefined))

describe('GET /api/work/adventure-audit', () => {
  afterEach(() => { vi.unstubAllEnvs(); owner.mockResolvedValue(false) })

  it('refuses a caller with no token and no owner session, and reads nothing', async () => {
    vi.stubEnv('COUNCIL_MENU_TOKEN', 'tok')
    expect((await ask()).status).toBe(401)
    expect((await ask('wrong')).status).toBe(401)
    expect(db.adventure.findMany).not.toHaveBeenCalled()
  })

  it('answers the counts to the council token', async () => {
    vi.stubEnv('COUNCIL_MENU_TOKEN', 'tok')
    const res = await ask('tok')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.adventures).toMatchObject({ total: 1, withStory: 1, withThread: 1 })
    expect(body.campaignRefs).toEqual([{ ref: 'gone', adventures: 1, resolves: 'nothing' }])
    expect(body.disagreeingQuestLists).toEqual([{ slug: 'one', thread: 2, passages: 1 }])
  })

  it('answers the owner session', async () => {
    owner.mockResolvedValue(true)
    expect((await ask()).status).toBe(200)
  })
})
