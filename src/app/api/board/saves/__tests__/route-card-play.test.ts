import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const store = vi.hoisted(() => ({ latestDoc: vi.fn() }))
const dbMock = vi.hoisted(() => ({ create: vi.fn(), campaigns: vi.fn() }))
const work = vi.hoisted(() => ({ ticketFromSave: vi.fn() }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => true, boardOwnerId: () => 'owner-id' }))
vi.mock('@/lib/board/store', () => store)
vi.mock('@/lib/board/mcp-reads', () => ({ listOpen: vi.fn(), readAnswers: async () => [] }))
vi.mock('@/lib/db', () => ({ db: { boardSave: { create: dbMock.create }, campaign: { findMany: dbMock.campaigns } } }))
vi.mock('@/lib/work/from-save', () => ({ ticketFromSave: work.ticketFromSave }))
vi.mock('@/lib/work/wake', () => ({ wakePickupAfter: vi.fn() }))
vi.mock('@/lib/board/ready-drafts', () => ({ readyDraftsAfterSave: vi.fn() }))

import { POST } from '../route'

const press = (data: unknown) => POST(new NextRequest('https://example.test/api/board/saves', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ board: 'council', collection: 'questions', docId: 'x-look-1', mode: 'set', data }),
}))

describe('POST /api/board/saves with a press from the phone page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbMock.create.mockResolvedValue({ receivedAt: new Date() })
    dbMock.campaigns.mockResolvedValue([{ name: 'Living Binding' }])
    store.latestDoc.mockImplementation(async (_b: string, c: string) => c === 'rows'
      ? { kind: 'questions', look: true, q: 'Which way?', still: 'https://x/y.jpg', options: [{ v: 'A', label: 'A. This way' }] } : null)
  })

  it('saves typed choices as the server writes them, not as the page describes them', async () => {
    const r = await press({ play: { move: 'other-ways', from_state: 'anger:dissatisfied', to_state: 'anger:satisfied', campaign: 'Living Binding' }, steer: 'something the page made up' })
    expect(r.status).toBe(200)
    expect(dbMock.create.mock.calls[0][0].data.data).toMatchObject({
      steer: 'Show me other ways: From frustration to triumph.', cardMove: 'other-ways', campaign: 'Living Binding', via: 'board-look-link' })
  })

  it('refuses an invalid play and writes nothing', async () => {
    for (const data of [{ play: { move: 'other-ways', own_words: 'nicer' } }, { play: { move: 'other-ways', from_state: 'joy:satisfied', to_state: 'fear:dissatisfied' } }, { play: { move: 'fix', where: 'her arm', defect: 'missing' } },
      { cardMove: 'fix', note: 'Her arm is wrong', steer: 'Fix this: Her arm is wrong', choice: '', savedAt: '2026-12-24T14:00:00.000Z' }]) {
      const r = await press(data)
      expect(r.status, JSON.stringify(data)).toBe(422)
    }
    expect(dbMock.create).not.toHaveBeenCalled()
  })
})
