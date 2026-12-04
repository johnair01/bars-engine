import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import {
  ELDER_QUEST_LINK,
  buildElderOffer,
  buildElderQuestState,
  claimElderQuest,
  elderLines,
  saveElderQuestNote,
} from '../elder-quest'

const LINES = {
  placeholder: true,
  elder: 'elder-shaman',
  writtenAheadLine: 'Her words were written ahead; a sect figure speaks them.',
  first: ['Welcome to the Gate Court, walker.', 'One practice waits: Embodiment Exercise.'],
  return: ['You are back, walker.'],
}

const BOOK = { id: 'book-1' }
const QUEST = { id: 'quest-1', title: 'Embodiment Exercise', description: 'Walk as your alter ego.', status: 'active' }

type FakeDb = PrismaClient & {
  calls: { barCreate: number; claimUpsert: number; claimWhere: unknown; lastBar: Record<string, unknown> }
}

/** A db that honours the status filter, so draft/archived really return none (FR-013). */
function fakeDb(quest: typeof QUEST | null, book: { id: string } | null = BOOK): FakeDb {
  const calls = {
    barCreate: 0,
    claimUpsert: 0,
    claimWhere: null as unknown,
    lastBar: {} as Record<string, unknown>,
  }
  const db = {
    book: { findFirst: vi.fn(async () => book) },
    customBar: {
      findFirst: vi.fn(async (a: { where?: { status?: string; creatorId?: string } }) =>
        !a?.where?.creatorId && quest && (!a?.where?.status || quest.status === a.where.status) ? quest : null),
      findMany: vi.fn(async () => (quest ? [quest] : [])),
      create: vi.fn(async (a: { data: Record<string, unknown> }) => {
        calls.barCreate++
        calls.lastBar = a.data
        return { id: 'bar-1' }
      }),
    },
    playerQuest: {
      findFirst: vi.fn(async () => null),
      upsert: vi.fn(async (a: { where: unknown }) => {
        calls.claimUpsert++
        calls.claimWhere = a.where
        return {}
      }),
    },
    calls,
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  } as unknown as FakeDb
  return db
}

describe('buildElderOffer', () => {
  it('returns the offer when the book carries an active quest with the linked title (FR-013)', async () => {
    const db = fakeDb(QUEST)
    const offer = await buildElderOffer(db, ELDER_QUEST_LINK, { lines: LINES })
    expect(offer).not.toBeNull()
    expect(offer?.questId).toBe('quest-1')
    expect(offer?.title).toBe('Embodiment Exercise')
    expect(offer?.sectLines).toEqual(LINES.first)
    expect(offer?.placeholderLines).toBe(true)
    expect(offer?.card.sign).toBe('The Borrowed Stride')
    expect(JSON.stringify(offer)).not.toContain('Walk as your alter ego.')
  })

  it('offers nothing when the quest is draft or archived (FR-013)', async () => {
    const db = fakeDb({ ...QUEST, status: 'archived' })
    expect(await buildElderOffer(db, ELDER_QUEST_LINK, { lines: LINES })).toBeNull()
  })

  it('offers nothing when the book is unknown (FR-013)', async () => {
    const db = fakeDb(QUEST, null)
    expect(await buildElderOffer(db, ELDER_QUEST_LINK, { lines: LINES })).toBeNull()
  })

  it('offers nothing when her lines file is missing (FR-009)', async () => {
    const db = fakeDb(QUEST)
    expect(await buildElderOffer(db, ELDER_QUEST_LINK, { lines: null })).toBeNull()
  })

  it('reads her lines from the data file beside the map when none are injected (FR-009)', async () => {
    const lines = elderLines()
    expect(lines).not.toBeNull()
    expect(lines?.placeholder).toBe(true)
  })
})

describe('saveElderQuestNote', () => {
  it('creates a private BAR owned by the player, text unchanged, linked to the quest (FR-017)', async () => {
    const db = fakeDb(QUEST)
    const out = await saveElderQuestNote(db, {
      playerId: 'p1',
      text: '  My steps felt lighter.  ',
      questId: 'quest-1',
      title: 'Embodiment Exercise',
      elder: 'elder-shaman',
    })
    expect(out).toEqual({ barId: 'bar-1' })
    expect(db.calls.lastBar.creatorId).toBe('p1')
    expect(db.calls.lastBar.visibility).toBe('private')
    expect(db.calls.lastBar.description).toBe('My steps felt lighter.')
    expect((db.calls.lastBar.plantSnapshot as Record<string, unknown>).questId).toBe('quest-1')
    expect(String(db.calls.lastBar.inputs)).toContain('"sentence":"My steps felt lighter."')
    expect(db.calls.claimUpsert).toBe(1)
    expect(db.calls.claimWhere).toEqual({ playerId_questId: { playerId: 'p1', questId: 'quest-1' } })
  })

  it('returns the same BAR for an exact retry and refuses a changed payload', async () => {
    const db = fakeDb(QUEST)
    const stored = new Map<string, { creatorId: string; plantSnapshot: unknown }>()
    ;(db.customBar as any).findUnique = vi.fn(async ({ where }: any) => stored.get(where.id) ?? null)
    ;(db.customBar as any).create = vi.fn(async ({ data }: any) => {
      stored.set(data.id, { creatorId: data.creatorId, plantSnapshot: data.plantSnapshot })
      return { id: data.id }
    })
    const input = { playerId: 'p1', questId: 'quest-1', title: 'T', elder: 'elder-shaman', text: 'first', requestId: 'a-valid-request-123' }
    const first = await saveElderQuestNote(db, input)
    expect(first.barId).toBeTruthy()
    expect(await saveElderQuestNote(db, input)).toEqual(first)
    expect(await saveElderQuestNote(db, { ...input, text: 'different' })).toMatchObject({ conflict: true })
    expect(db.customBar.create).toHaveBeenCalledTimes(1)
    expect(db.calls.claimUpsert).toBe(1)
  })

  it('recognizes a committed matching row after a concurrent unique-key race', async () => {
    const db = fakeDb(QUEST)
    let committed: any = null
    ;(db.customBar as any).findUnique = vi.fn(async () => committed)
    ;(db.customBar as any).create = vi.fn(async ({ data }: any) => {
      committed = { creatorId: data.creatorId, plantSnapshot: data.plantSnapshot }
      throw Object.assign(new Error('unique'), { code: 'P2002' })
    })
    const input = { playerId: 'p1', questId: 'quest-1', title: 'T', elder: 'elder-shaman', text: 'first', requestId: 'a-valid-request-123' }
    const result = await saveElderQuestNote(db, input)
    expect(result.barId).toMatch(/^ebq_[0-9a-f]{64}$/)
  })

  it('does not treat the same request ID from another player as the same note', async () => {
    const db = fakeDb(QUEST)
    ;(db.customBar as any).findUnique = vi.fn(async () => null)
    ;(db.customBar as any).create = vi.fn(async ({ data }: any) => ({ id: data.id }))
    const input = { playerId: 'p1', questId: 'quest-1', title: 'T', elder: 'elder-shaman', text: 'first', requestId: 'a-valid-request-123' }
    const first = await saveElderQuestNote(db, input)
    const second = await saveElderQuestNote(db, { ...input, playerId: 'p2' })
    expect(first.barId).not.toBe(second.barId)
  })

  it('refuses an empty note and a note with no quest to link', async () => {
    const db = fakeDb(QUEST)
    expect((await saveElderQuestNote(db, { playerId: 'p1', text: '   ', questId: 'q', title: 't', elder: 'e' })).error).toBeTruthy()
    expect((await saveElderQuestNote(db, { playerId: 'p1', text: 'hi', questId: '', title: 't', elder: 'e' })).error).toBeTruthy()
    expect(db.calls.barCreate).toBe(0)
  })
})

describe('claimElderQuest', () => {
  it('uses the existing player-quest shape, no new table (FR-014)', async () => {
    const db = fakeDb(QUEST)
    await claimElderQuest(db, { playerId: 'p1', questId: 'quest-1' })
    expect(db.calls.claimUpsert).toBe(1)
    expect(db.calls.claimWhere).toEqual({ playerId_questId: { playerId: 'p1', questId: 'quest-1' } })
  })
})

describe('buildElderQuestState', () => {
  it('a guest reads the offer and nothing about themselves (FR-005)', async () => {
    const db = fakeDb(QUEST)
    const state = await buildElderQuestState(db, null, null)
    expect(state.offer?.title).toBe('Embodiment Exercise')
    expect(state.authenticated).toBe(false)
    expect(state.accepted).toBe(false)
    expect(state.playerQuestId).toBeNull()
    expect(state.noteBarId).toBeNull()
    expect(db.playerQuest.findFirst).not.toHaveBeenCalled()
  })

  it('a signed-in player with a claim reads accepted (FR-014)', async () => {
    const db = fakeDb(QUEST);
    (db.playerQuest as unknown as { findFirst: unknown }).findFirst = vi.fn(async () => ({ id: 'pq1' }))
    const state = await buildElderQuestState(db, { playerId: 'p1' }, { nationId: 'n1', archetypeId: 'a1' })
    expect(state.accepted).toBe(true)
    expect(state.noted).toBe(false)
    expect(state.characterIncomplete).toBe(false)
  })

  it('finds the owner’s quest-linked note even after acceptance', async () => {
    const db = fakeDb(QUEST)
    vi.mocked(db.playerQuest.findFirst).mockResolvedValue({ id: 'pq1' } as never)
    vi.mocked(db.customBar.findFirst).mockImplementation(async (args: any) => {
      if (args.where.creatorId) {
        expect(args.where.creatorId).toBe('p1')
        expect(args.where.AND).toEqual([
          { plantSnapshot: { path: ['source'], equals: 'elder_book_quest' } },
          { plantSnapshot: { path: ['questId'], equals: 'quest-1' } },
        ])
        return { id: 'bar-1' } as never
      }
      return QUEST as never
    })
    const state = await buildElderQuestState(db, { playerId: 'p1' }, null)
    expect(state).toMatchObject({ accepted: true, noted: true, playerQuestId: 'pq1', noteBarId: 'bar-1' })
  })

  it('a player with no nation or archetype reads characterIncomplete (FR-019)', async () => {
    const db = fakeDb(QUEST)
    const state = await buildElderQuestState(db, { playerId: 'p1' }, { nationId: null, archetypeId: null })
    expect(state.characterIncomplete).toBe(true)
  })

  it('an offerless day reads accepted false and no claim lookup', async () => {
    const db = fakeDb(null)
    const state = await buildElderQuestState(db, { playerId: 'p1' }, null)
    expect(state.offer).toBeNull()
    expect(state.accepted).toBe(false)
    expect(db.playerQuest.findFirst).not.toHaveBeenCalled()
  })
})
