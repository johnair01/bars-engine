import { describe, it, expect, beforeEach, vi } from 'vitest'

const { db } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = {
    book: { findFirst: vi.fn() },
    customBar: { findFirst: vi.fn(), create: vi.fn() },
    playerQuest: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    player: { findUnique: vi.fn() },
  }
  return { db }
})
vi.mock('@/lib/db', () => ({ db }))

import { cards, cardStatus } from '@/lib/book-quests/translate'
import { getElderState, acceptElderQuest, saveElderNote, knownElder } from '../offer'

const quest = { id: 'q1', title: 'Embodiment Exercise', description: 'The book words.', status: 'active' }

beforeEach(() => {
  vi.resetAllMocks()
  db.book.findFirst.mockResolvedValue({ id: 'b1' })
})

describe('offer (FR-013)', () => {
  it('returns the offer when the quest is active', async () => {
    db.customBar.findFirst.mockResolvedValueOnce(quest)
    const s = await getElderState('elder-shaman', null)
    expect(s.offer?.sign).toBe('The Borrowed Stride')
    expect(s.accepted).toBe(false)
  })
  it('only ever asks for an active quest', async () => {
    db.customBar.findFirst.mockResolvedValue(null)
    await getElderState('elder-shaman', null)
    for (const call of db.customBar.findFirst.mock.calls) expect(call[0].where.status).toBe('active')
  })
  it('falls back to the title when the id is gone', async () => {
    db.customBar.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(quest)
    const s = await getElderState('elder-shaman', null)
    expect(s.offer?.questId).toBe('q1')
  })
  it('offers nothing for a draft or archived quest, an unknown book, or an unknown elder', async () => {
    db.customBar.findFirst.mockResolvedValue(null)
    expect((await getElderState('elder-shaman', null)).offer).toBeNull()
    db.book.findFirst.mockResolvedValue(null)
    expect((await getElderState('elder-shaman', null)).offer).toBeNull()
    expect(knownElder('elder-sage')).toBe(false)
  })
  it('reports accepted for a player with a claim', async () => {
    db.customBar.findFirst.mockResolvedValueOnce(quest)
    db.playerQuest.findUnique.mockResolvedValue({ id: 'pq', inputs: JSON.stringify({ noteBarId: 'bar9' }) })
    const s = await getElderState('elder-shaman', 'p1')
    expect(s.accepted).toBe(true)
    expect(s.noteBarId).toBe('bar9')
  })
})

describe('accept and note (FR-014, FR-017, FR-018)', () => {
  it('accept upserts one claim and is idempotent', async () => {
    db.customBar.findFirst.mockResolvedValue(quest)
    const r = await acceptElderQuest('elder-shaman', 'p1')
    expect(r).toEqual({ ok: true, questId: 'q1' })
    expect(db.playerQuest.upsert.mock.calls[0][0].update).toEqual({})
  })
  it('refuses a note before Accept', async () => {
    db.customBar.findFirst.mockResolvedValue(quest)
    db.playerQuest.findUnique.mockResolvedValue(null)
    expect(await saveElderNote('elder-shaman', 'p1', 'hello')).toEqual({ error: 'not_accepted' })
    expect(db.customBar.create).not.toHaveBeenCalled()
  })
  it('saves the text unchanged as a private BAR owned by the player, linked to the quest', async () => {
    db.customBar.findFirst.mockResolvedValue(quest)
    db.playerQuest.findUnique.mockResolvedValue({ id: 'pq' })
    db.customBar.create.mockResolvedValue({ id: 'bar1' })
    const text = '  I walked slower,\n  and my shoulders dropped.  '
    const r = await saveElderNote('elder-shaman', 'p1', text)
    expect(r).toEqual({ ok: true, barId: 'bar1' })
    const data = db.customBar.create.mock.calls[0][0].data
    expect(data.creatorId).toBe('p1')
    expect(data.description).toBe(text)
    expect(data.parentId).toBe('q1')
    expect(data.visibility).toBe('private')
    expect(data.title).toBe('The Borrowed Stride, first walk')
  })
  it('refuses an empty note', async () => {
    expect(await saveElderNote('elder-shaman', 'p1', '   ')).toEqual({ error: 'empty' })
  })
})

describe('her lines (FR-008, FR-010)', () => {
  const card = cards['embodiment-exercise']
  const all = [...Object.values(card.moves).flat(), ...card.return]
  it('each line is under twelve words, the move under seventeen', () => {
    for (const l of all) expect(l.split(/\s+/).length).toBeLessThan(17)
    for (const l of [...card.moves.wakeUp, ...card.moves.cleanUp, ...card.return]) expect(l.split(/\s+/).length).toBeLessThan(12)
  })
  it('names no face and no "game master"', () => {
    for (const l of [...all, card.sign, card.keep.line]) expect(l).not.toMatch(/game master|shaman|architect|challenger|regent|diplomat|sage/i)
  })
  it('is marked agent-draft in data', () => {
    expect(cardStatus).toBe('agent-draft')
  })
  it('the offer carries the five moves and the keep, and never the book', async () => {
    db.customBar.findFirst.mockResolvedValueOnce(quest)
    const s = await getElderState('elder-shaman', null)
    expect(s.offer?.sign).toBe('The Borrowed Stride')
    expect(Object.keys(s.offer!.moves)).toEqual(['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'])
    expect(s.offer?.moves.showUp[0]).toMatch(/five minutes/)
    expect(s.offer?.keep.achievement).toBe('First Stride')
    expect(JSON.stringify(s.offer)).not.toMatch(/book|The book words|Embodiment Exercise/i)
  })
})
