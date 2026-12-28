import { describe, expect, it, vi } from 'vitest'
import { ticketFromChat } from '../ticket'
import { validateSave } from '@/lib/board/save'

const doc = { about: 'q-1', from: 'wendell', text: 'Why is this here?', savedAt: '2026-12-13T19:40:00.000Z' }

vi.mock('../queue', () => ({ pushTicket: vi.fn(async (draft: { basis: unknown; sourceKey: string }) => ({
  created: true, ticket: { id: 'held-admission', lane: 'claude', state: 'held', basis: draft.basis, sourceKey: draft.sourceKey },
})) }))

describe('chat ticket', () => {
  it('makes a Claude-lane ticket from his message, keyed by the message id', () => {
    const t = ticketFromChat('council', 'chat', 'q-1--abc', doc)
    expect(t?.lanes).toEqual(['claude'])
    expect(t?.sourceKey).toBe('council/chat/q-1--abc')
    expect(t?.brief).toContain('Why is this here?')
  })
  it('ignores a reply from claude and other collections', () => {
    expect(ticketFromChat('council', 'chat', 'q-1--abc', { ...doc, from: 'claude' })).toBeNull()
    expect(ticketFromChat('council', 'steps', 'q-1--abc', doc)).toBeNull()
  })
  it('validates a message: lives at <about>--<time>, needs text', () => {
    const ok = validateSave({ board: 'council', collection: 'chat', docId: 'q-1--abc', data: doc })
    expect(ok.ok).toBe(true)
    expect(validateSave({ board: 'council', collection: 'chat', docId: 'other--abc', data: doc }).ok).toBe(false)
    expect(validateSave({ board: 'council', collection: 'chat', docId: 'q-1--abc', data: { ...doc, text: ' ' } }).ok).toBe(false)
    expect(validateSave({ board: 'nonprofit', collection: 'chat', docId: 'q-1--abc', data: doc }).ok).toBe(false)
  })
})

describe('postChatTicket goal rule', () => {
  const row = (id: string, title: string, over = {}) => ({ id, stableKey: id, playerId: 'p1', title, cadence: 'quarter', status: 'active', parentGoalId: null, supersededById: null, ...over })
  const all = [row('y', 'Earn a living from games'), row('atlas', 'Players discover the living atlas', { parentGoalId: 'y' }), row('money', 'Pay the rent'), row('theirs', 'Another person', { playerId: 'p2' })]
  // Answers the two reads the gate makes: one exact id, or every open goal of the owners.
  const db = { lensGoal: { findMany: async ({ where }: { where: { OR?: { id?: string }[]; playerId?: { in: string[] } } }) =>
    all.filter(g => (where.OR ? g.id === where.OR[0].id : where.playerId!.in.includes(g.playerId))) } }
  const post = async (over: Record<string, unknown>, owners = ['p1']) =>
    (await import('../chat-ticket')).postChatTicket(db as never, { title: 'Living Atlas discovery campaign', brief: 'Players discover places.', ruling: 'r', source: 's', ...over }, owners)

  it('refuses a missing goal with named options, parent paths and a reasoned suggestion', async () => {
    const r = await post({})
    if (r.ok) throw new Error('admitted')
    expect(r.remedy).toMatchObject({ suggested: 'atlas', options: [{ goal: 'atlas', title: 'Players discover the living atlas', path: ['Earn a living from games'], fit: 'direct' }, { goal: 'y', fit: 'direct' }, { goal: 'money', fit: 'none' }] })
    expect(r.error).toContain('atlas "Players discover the living atlas" (under Earn a living from games)')
    expect(r.error).toContain('Nothing was written')
  })
  it('refuses a goal that is no LensGoal, and one that belongs to someone else', async () => {
    expect(await post({ goal: 'career-y1' })).toMatchObject({ ok: false, error: expect.stringContaining('career-y1 is unresolved') })
    expect(await post({ goal: 'theirs' })).toMatchObject({ ok: false, error: expect.stringContaining('theirs is unauthorized') })
  })
  it('keeps one no-fit intent held for legal moves, without admitting executable work', async () => {
    const r = await post({ title: 'Repair the clock', brief: 'It ticks.', admissionRecovery: true })
    expect(r).toMatchObject({ ok: true, id: 'held-admission', state: 'held', admission: {
      status: 'needs_alignment', remedy: { suggested: null, note: expect.stringContaining('No goal is a clear fit') },
    } })
    const { pushTicket } = await import('../queue')
    expect(vi.mocked(pushTicket).mock.lastCall?.[1]).toMatchObject({ state: 'held', basis: {
      ruling: 'r', source: 's', admission: { status: 'needs_alignment', intentDigest: expect.any(String) },
    } })
  })
  it('keeps the existing refusal when admission recovery is not explicitly requested', async () => {
    expect(await post({ title: 'Repair the clock', brief: 'It ticks.' })).toMatchObject({ ok: false,
      remedy: { suggested: null, note: expect.stringContaining('No goal is a clear fit') } })
  })
  it('names the missing setting when no owner is configured', async () => {
    expect(await post({ goal: 'atlas' }, [])).toMatchObject({ ok: false, remedy: { options: [], note: expect.stringContaining('COUNCIL_MENU_PLAYER_ID') } })
  })
})
