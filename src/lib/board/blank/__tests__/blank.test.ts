import { describe, expect, it } from 'vitest'
import { carry, lost, notesIn } from '../whole'
import { drawnFrom, madeAt, whichHolds, type Entry } from '../holds'
import { foldLists, listDoc, listsForPage, LIVE_LISTS } from '../lists'

const records = (docs: { docId: string; data: Record<string, unknown> }[]) => Object.fromEntries(docs.map((d) => [d.docId, d.data]))

describe('whole: someone\'s words cross whole', () => {
  const notes = [{ text: 'On the gate: “keep it” …\nand my second line', record: 'ledger/a.json' }, { text: 'Second note', record: 'ledger/b.json' }]
  it('names what the store lacks, then nothing once carried', () => {
    expect(lost(notes, notesIn({}))).toEqual(notes)
    expect(lost(notes, notesIn(records(carry(notes))))).toEqual([])
  })
  it('counts one changed letter, a trim and a broken record as lost', () => {
    expect(lost(notes, [{ ...notes[0], text: notes[0].text.replace('“', '"') }, notes[1]])).toEqual([notes[0]])
    expect(lost(notes, [{ ...notes[0], text: notes[0].text.slice(0, 12) }, notes[1]])).toEqual([notes[0]])
    const held = records(carry(notes))
    held[carry(notes)[1].docId].body = '{'
    expect(lost(notes, notesIn(held))).toEqual([notes[1]])
  })
  it('two notes that differ only in where a line break falls stay two notes', () => {
    const near = [{ record: 'a', text: 'b\nc' }, { record: 'a\nb', text: 'c' }]
    expect(lost(near, notesIn(records(carry(near))))).toEqual([])
    expect(lost(near, [near[0]])).toEqual([near[1]])
  })
  it('keeps every other field, and an empty record does not stop it', () => {
    const dated = [{ text: 'x', record: 'r', date: '2026-10-04' }]
    expect(notesIn({ ...records(carry(dated)), gone: null })).toEqual(dated)
    expect(lost(dated, [{ text: 'x', record: 'r' }])).toEqual(dated)
  })
  it('writes the same record twice, and two records for two notes', () => {
    expect(carry(notes)).toEqual(carry(notes))
    expect(new Set(carry(notes).map((d) => d.docId)).size).toBe(2)
  })
})

describe('holds: which record of a decision holds', () => {
  const kept = { decision: 'stands', recorded: '2026-10-04' }, stamp = { decision: 'logged', recorded: '2026-11-11' }
  it('a bulk stamp never hides a decision, in either order', () => {
    expect(whichHolds([kept, stamp])).toEqual({ state: 'holds', entry: kept, over: [stamp] })
    expect(whichHolds([stamp, kept])).toEqual({ state: 'holds', entry: kept, over: [stamp] })
  })
  it('the newest of two decisions holds, by the moment it was saved', () => {
    const first = { decision: 'switch', saved_at: '2026-10-07T20:14:17.580Z' }, later = { decision: 'always', savedAt: '2026-11-11T04:34:56.812Z' }
    expect(whichHolds([later, first])).toMatchObject({ entry: later })
  })
  it('says unsettled when two decisions tie, and picks neither', () => {
    const a = { decision: 'A', saved_at: '2026-11-02T03:00:25Z' }, b = { ...a, decision: 'B' }
    expect(whichHolds([a, b])).toEqual({ state: 'unsettled', between: [a, b] })
  })
  it('the same decision with different words beside it is a disagreement', () => {
    const a = { decision: 'steer', steer: 'go left', recorded: '2026-10-01' }
    expect(whichHolds([a, { ...a, steer: 'go right' }]).state).toBe('unsettled')
    expect(whichHolds([a, { ...a, steer: '' }]).state).toBe('holds')
    expect(whichHolds([{ ...a, why: 'keep it' }, { ...a, why: 'drop it' }]).state).toBe('unsettled')
    expect(whichHolds([{ ...a, choice: ['A'] }, { ...a, choice: ['B'] }]).state).toBe('unsettled')
  })
  it('never guesses from a date it cannot read, or from a day against an hour in it', () => {
    const dated = { decision: 'A', recorded: '2026-10-01' }
    expect(whichHolds([dated, { decision: 'B', recorded: '13/12/2026' }]).state).toBe('unsettled')
    expect(whichHolds([dated, { decision: 'B', saved_at: '2026-10-01T09:00:00Z' }]).state).toBe('unsettled')
    expect(whichHolds([dated, { decision: 'B', saved_at: '2026-10-02T09:00:00Z' }])).toMatchObject({ entry: { decision: 'B' } })
    expect(whichHolds([dated, { decision: ' Logged. ', recorded: '2026-11-11' }])).toMatchObject({ entry: dated })
  })
  it('a stamp alone still shows, and nothing said is none', () => {
    expect(whichHolds([stamp])).toMatchObject({ state: 'holds', entry: stamp })
    expect(whichHolds([{ label: 'x' }])).toEqual({ state: 'none' })
    expect(madeAt({ recorded: 'someday' })).toBeNull()
  })
})

describe('lists: any list read live', () => {
  it('brings a list back exactly, and names the ones still to come', () => {
    const value = [{ id: 'one', status: { last: '2026-12-26' } }]
    const { lists, faults, absent } = foldLists(records([listDoc('projects', value)]))
    expect(lists).toEqual({ projects: value })
    expect(faults).toEqual([])
    expect(absent).toContain('fleet')
    expect(absent).not.toContain('projects')
  })
  it('reports a damaged, unknown or doubled list and never serves it as empty', () => {
    const good = listDoc('fleet', [])
    const { lists, faults } = foldLists({ 'board-list-fleet': good.data, again: good.data,
      'board-list-harbour': { kind: 'board-list', name: 'board-list/harbour', body: '{' }, 'board-list-x': { kind: 'board-list', name: 'board-list/x', body: '[]' } })
    expect(lists).toEqual({ fleet: [] })
    expect(faults).toHaveLength(3)
  })
  it.each(['""', '0', 'false', '7', 'null', '{}'])('a body of %s is a fault, never an empty list', (body) => {
    expect(foldLists({ 'board-list-fleet': { ...listDoc('fleet', []).data, body }, gone: null })).toMatchObject({ lists: {}, faults: [expect.any(String)] })
  })
  it('a retired list is not served', () => {
    expect(foldLists({ 'board-list-fleet': { ...listDoc('fleet', [1]).data, status: 'retired' } }).lists).toEqual({})
  })
})

describe('listsForPage: the lists under the keys the page reads', () => {
  const asRecords = (lists: Record<string, unknown>) => records(Object.entries(lists).map(([k, v]) => listDoc(k as never, v)) as never)
  it('spreads how far the record has read, and names every list that did not come', () => {
    const got = listsForPage(asRecords({ projects: [{ id: 'a' }], marks: { updated: '2026-12-26' } }))
    expect(got).toMatchObject({ projects: [{ id: 'a' }], updated: '2026-12-26' })
    expect(got).not.toHaveProperty('marks')
    expect(got.lists_missing).toEqual(expect.arrayContaining(['fleet', 'harbour', 'decks']))
    expect(got.lists_missing).not.toContain('steers_recorded')
    expect(LIVE_LISTS).toContain('harbour')
  })
  it('a list of the wrong shape is a fault and a missing list, never an empty one', () => {
    const got = listsForPage(asRecords({ projects: { not: 'a list' } }))
    expect(got).not.toHaveProperty('projects')
    expect(got.list_faults).toHaveLength(1)
    expect(got.lists_missing).toContain('projects')
  })
})

describe('drawnFrom: what the page draws for a settled card', () => {
  const stamp = { decision: 'logged', recorded: '2026-11-11' }
  it('the decision under a stamp, but never a deferral back from under one', () => {
    expect(drawnFrom({ decision: 'stands', recorded: '2026-10-04' }, stamp)).toMatchObject({ decision: 'stands' })
    expect(drawnFrom<Entry>({ decision: 'deferred', until: '2026-10-05', recorded: '2026-10-04' }, stamp)).toEqual(stamp)
    expect(drawnFrom(undefined, stamp)).toEqual(stamp)
  })
})
