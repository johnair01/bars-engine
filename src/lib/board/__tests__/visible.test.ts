import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/board/store', () => ({ latestDoc: vi.fn(), latestDocs: vi.fn() }))

import { visibleFrom, openFrom, why } from '../mcp-reads'
import { merge } from '../data'

const q = (extra: Record<string, unknown> = {}) => ({ kind: 'questions', q: 'Which?', options: [{ v: 'A', label: 'A' }], ...extra })

describe('visibleFrom', () => {
  const docs = {
    rows: {
      'look-new': q({ look: true }),
      'look-old': q({ look: true }),
      'look-newer': q({ look: true, supersedes: ['look-old'] }),
      plain: q(),
      answered: q({ look: true }),
      odd: { kind: 'widgets' },
      settled: q(),
    },
    questions: { answered: { choice: 'A', savedAt: '2026-11-14T01:16:42.863Z' } },
    resolved: { 'questions--settled': { kind: 'questions', id: 'settled', decision: 'adopt', recorded: '2026-11-10' } },
  } as never

  it('says where each row draws, or why it does not', () => {
    const by = Object.fromEntries(visibleFrom(docs, ['look-new', 'look-old', 'plain', 'answered', 'odd', 'settled', 'ghost']).map((r) => [r.id, r]))
    expect(by['look-new']).toMatchObject({ visible: true, where: 'Your eyes' })
    expect(by['look-old'].visible).toBe(false)
    expect(by.plain).toMatchObject({ visible: true, where: 'Open' })
    expect(by.answered).toMatchObject({ visible: false, where: 'Answered' })
    expect(by.odd.visible).toBe(false)
    expect(by.settled.visible).toBe(false)
    expect(by.ghost.why).toMatch(/No row/)
  })
})

describe('a battle posted as a row', () => {
  const docs = {
    rows: {
      'battle-new': { kind: 'battles', name: 'New', rounds: [{ n: 1, questions: ['q-in'] }] },
      'q-in': q(),
    },
    battles: { 'battle-old': { id: 'battle-old', kind: 'battles', name: 'Old', rounds: [] } },
  } as never

  it('draws beside the record battles, and its questions draw inside it', () => {
    const by = Object.fromEntries(visibleFrom(docs, ['battle-new', 'q-in']).map((r) => [r.id, r]))
    expect(by['battle-new'].visible).toBe(true)
    // The record's battle is not a row, so visibleFrom has no row to check; the merged list the page draws holds both.
    const ids = ((merge(docs).battles as { id: string }[]) ?? []).map((b) => b.id)
    expect(ids).toEqual(expect.arrayContaining(['battle-old', 'battle-new']))
    expect(by['q-in']).toMatchObject({ visible: true, where: 'a battle card' })
  })
})

describe('openFrom', () => {
  it('leaves out rows the record settled', () => {
    const at = new Date()
    const base = { q: 'x', name: null, choice: null, choices: null, steer: null, deferred: null, rounds: null, body: null, decision: null, saved_at: null, received_at: at }
    const r = openFrom([
      { ...base, collection: 'rows', doc_id: 'a', kind: 'questions' },
      { ...base, collection: 'rows', doc_id: 'b', kind: 'questions' },
      { ...base, collection: 'resolved', doc_id: 'questions--b', kind: 'questions', decision: 'adopt' },
    ], 50)
    expect(r.questions.map((x) => x.id)).toEqual(['a'])
  })

  it('folds an open look a newer open look supersedes, through a chain, and says where it went', () => {
    const base = { q: 'x', name: null, choice: null, choices: null, steer: null, deferred: null, rounds: null, body: null, decision: null, saved_at: null, received_at: new Date() }
    const r = openFrom([
      { ...base, collection: 'rows', doc_id: 'l-1', kind: 'questions' },
      { ...base, collection: 'rows', doc_id: 'l-2', kind: 'questions', supersedes: ['l-1'] },
      { ...base, collection: 'rows', doc_id: 'l-3', kind: 'questions', supersedes: 'l-2' },
    ], 50)
    expect(r.questions.map((x) => x.id)).toEqual(['l-3'])
    expect(r.folded).toEqual(expect.arrayContaining([{ id: 'l-1', into: 'l-3' }, { id: 'l-2', into: 'l-3' }]))
  })

  it('survives a head whose timestamp and question arrived as strings', () => {
    // The live server answered list_open with a blank 500 while this file's own reads returned rows fine, so the
    // one thing that must never happen is odd data taking the whole list down with it.
    const base = { q: null, name: null, choice: null, choices: null, steer: null, deferred: null, rounds: null, body: null, decision: null, saved_at: null }
    const r = openFrom([
      { ...base, collection: 'rows', doc_id: 'stringy', kind: 'questions', q: 'What now?', received_at: '2026-11-17T20:00:00.000Z' as never },
      { ...base, collection: 'rows', doc_id: 'nullish', kind: 'questions', received_at: null as never },
    ], 50)
    expect(r.questions.find((x) => x.id === 'stringy')).toMatchObject({ q: 'What now?', postedAt: '2026-11-17T20:00:00.000Z' })
    expect(r.questions.map((x) => x.id)).toContain('nullish')
  })
})

describe('why', () => {
  it('says the class, the code, every line of the message, and the meta — never a blank label', () => {
    const e = Object.assign(new Error('\n  Raw query failed. Code: `42P01`. Message: `relation "board_saves" does not exist`\n'), {
      name: 'PrismaClientKnownRequestError', code: 'P2010', meta: { code: '42P01' },
    })
    const said = why(e)
    expect(said).toContain('PrismaClientKnownRequestError [P2010]')
    expect(said).toContain('Raw query failed')
    expect(said).toContain('relation \"board_saves\" does not exist')
    expect(said).toContain('42P01')
    expect(said).not.toMatch(/:\s*$/)
  })
})
