import { describe, expect, it } from 'vitest'
import { MAX_ONTOLOGY_BYTES, MAX_RECORD_BYTES, RECORD_TYPES, recordErrors } from '../records'
import { readOntologyRecord } from '../ontology-records'
import { matchDocs } from '../find-docs'
import { sessionWrite } from '../session-write'

/** An in-memory boardSave: just enough of Prisma for sessionWrite (findFirst newest, create). */
function fakeDb() {
  const rows: Record<string, unknown>[] = []
  return {
    rows,
    boardSave: {
      findFirst: async ({ where }: { where: Record<string, string> }) =>
        [...rows].reverse().find(r => r.board === where.board && r.collection === where.collection && r.docId === where.docId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); return data },
    },
  }
}

const record = { kind: 'callsheet', path: 'council/callsheets/store-only-pr-checks.md',
                 body: '# Callsheet: store-only PR checks\n\nThe build\'s check brief.' }

describe('sessionWrite records (store-only)', () => {
  it('writes a valid record, born recorded, and reads it back byte for byte', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [{ collection: 'records', docId: 'store-only-pr-checks', data: record }])
    expect(r).toEqual({ written: ['records/store-only-pr-checks'], same: 0, refused: [] })
    expect(db.rows[0]).toMatchObject({ collection: 'records', docId: 'store-only-pr-checks', data: record })
    expect(db.rows[0].recordedAt).toBeInstanceOf(Date)
    const back = await sessionWrite(db as never, [{ collection: 'records', docId: 'store-only-pr-checks', mode: 'update', data: {} }])
    expect(back.written).toEqual([])
  })

  it('refuses a rerun of the same record with same, not written', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'records', docId: 'store-only-pr-checks', data: record }])
    const r = await sessionWrite(db as never, [{ collection: 'records', docId: 'store-only-pr-checks', data: { ...record } }])
    expect(r).toEqual({ written: [], same: 1, refused: [] })
  })

  it('refuses what the validator refuses', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [
      { collection: 'records', docId: 'rec-no-kind', data: { path: record.path, body: record.body } },
      { collection: 'records', docId: 'rec-no-path', data: { kind: 'pass', body: record.body } },
      { collection: 'records', docId: 'rec-no-body', data: { kind: 'ledger', path: record.path } },
      { collection: 'records', docId: 'rec-body-object', data: { kind: 'ledger', path: record.path, body: { lines: 1 } } },
      { collection: 'records', docId: 'rec-slash/id', data: record },
    ])
    expect(r.written).toEqual([])
    expect(r.refused).toHaveLength(5)
    expect(db.rows).toHaveLength(0)
  })

  it('accepts the rows and resolved kinds the backfill posts (store-only FR-004)', async () => {
    const db = fakeDb()
    const rowsDoc = { kind: 'rows', path: 'council/callsheets/rows/store-only-1.json', body: '[{"id": "a"}]' }
    const resolvedDoc = { kind: 'resolved', path: 'board/board_data.json',
                          name: 'positions/build', body: '{"decision": "stands"}', updated: '2026-10-02' }
    const r = await sessionWrite(db as never, [
      { collection: 'records', docId: 'rows-store-only-1', data: rowsDoc },
      { collection: 'records', docId: 'resolved-positions-build', data: resolvedDoc },
    ])
    expect(r.refused).toEqual([])
    expect(r.written).toEqual(['records/rows-store-only-1', 'records/resolved-positions-build'])
    expect(db.rows.map(x => x.data)).toEqual([rowsDoc, resolvedDoc].map(d => ({ ...d, savedAt: expect.any(String) })))
  })

  it('accepts a research study record (the council research kind)', async () => {
    const db = fakeDb()
    const doc = { kind: 'research', path: 'council/research/2026-11-10-calrunia-gm-guide/answers.md',
                  body: '# The five answers\n' }
    const r = await sessionWrite(db as never, [
      { collection: 'records', docId: 'research-2026-11-10-calrunia-gm-guide-answers', data: doc },
    ])
    expect(r).toEqual({ written: ['records/research-2026-11-10-calrunia-gm-guide-answers'], same: 0, refused: [] })
    expect(db.rows[0].data).toEqual({ ...doc, savedAt: expect.any(String) })
  })

  it('accepts a record whose path names board/, refuses one naming neither prefix', async () => {
    expect(recordErrors({ kind: 'resolved', path: 'board/board_data.json', body: 'x' })).toEqual([])
    expect(recordErrors({ kind: 'callsheet', path: 'docs/x.md', body: 'x' }))
      .toEqual(['a record names the main path it came from (council/... or board/...)'])
  })

  it('refuses a body over the 1 MB cap', async () => {
    const errors = recordErrors({ kind: 'callsheet', path: record.path, body: 'x'.repeat(MAX_RECORD_BYTES + 1) })
    expect(errors.some(e => e.includes('1 MB'))).toBe(true)
    expect(recordErrors({ kind: 'callsheet', path: record.path, body: 'x'.repeat(MAX_RECORD_BYTES) })).toEqual([])
  })

  describe('native BAR record (kind bar)', () => {
    // The regression specimen: its id and provenance survive a write and a read back.
    const text = '  # Threefold function\n\nThe d20 turns three ways.\r\n\ttabs, trailing space \n\u00e9\u2728\n'
    const bar = { kind: 'bar', path: 'council/bars/alchemical-d20-threefold-function-bar-001.md', body: text,
      provenance: { source: 'alchemical-d20 chat', author: 'wendell', date: '2026-12-08', migratedFrom: 'research' } }
    const id = 'alchemical-d20-threefold-function-bar-001'

    it('accepts a bar with provenance and refuses one without', () => {
      expect(recordErrors(bar)).toEqual([])
      expect(recordErrors({ ...bar, provenance: 'Wendell, chat 2026-12-08' })).toEqual([])
      const none: Record<string, unknown> = { ...bar }; delete none.provenance
      expect(recordErrors(none)).toEqual(['a bar record names its provenance (a non-blank string or a non-empty object)'])
      for (const p of ['  ', {}, [], 7, null])
        expect(recordErrors({ ...bar, provenance: p }).length).toBe(1)
      expect(recordErrors({ ...bar, body: '   ' })).toContain('a bar record carries its text in body, not blank')
    })

    it('round-trips the exact text and provenance, and an identical replay is same', async () => {
      const db = fakeDb()
      const w = await sessionWrite(db as never, [{ collection: 'records', docId: id, data: bar }])
      expect(w).toEqual({ written: [`records/${id}`], same: 0, refused: [] })
      expect((db.rows[0].data as typeof bar).body).toBe(text)
      expect((db.rows[0].data as typeof bar).provenance).toEqual(bar.provenance)
      const again = await sessionWrite(db as never, [{ collection: 'records', docId: id, data: { ...bar } }])
      expect(again).toEqual({ written: [], same: 1, refused: [] })
      expect(db.rows).toHaveLength(1)
    })

    it('is found by kind and leaves the other kinds alone', () => {
      const heads = [
        { docId: id, title: 'Threefold function', path: bar.path, kind: 'bar', status: null, body: text },
        { docId: 'x-pass', title: 'A pass', path: 'council/passes/x.md', kind: 'pass', status: null, body: 'd20' },
        { docId: 'x-research', title: 'd20 study', path: 'council/research/x.md', kind: 'research', status: null, body: 'd20' },
      ]
      expect(matchDocs(heads, { kind: 'bar' }).map(m => m.docId)).toEqual([id])
      expect(matchDocs(heads, { kind: 'bar', query: 'threefold d20' }).map(m => m.docId)).toEqual([id])
      expect(matchDocs(heads, { kind: 'research' }).map(m => m.docId)).toEqual(['x-research'])
    })

    it('keeps every existing record kind valid', () => {
      for (const kind of ['callsheet', 'pass', 'ledger', 'rows', 'research', 'resolved'])
        expect(recordErrors({ kind, path: 'council/x.md', body: 'x' })).toEqual([])
      expect(RECORD_TYPES).toEqual(['callsheet', 'pass', 'ledger', 'rows', 'research', 'resolved', 'bar', 'ontology', 'board-list', 'steer-note'])
    })
  })
})

describe('ontology record kind', () => {
  const ok = { kind: 'ontology', profile: 'mechanics-atlas', path: 'council/ontology/mechanics-atlas.md', body: '# Mechanics Atlas\n\nA profile.' }

  it('accepts a named profile with text under council/ontology/', () => {
    expect(RECORD_TYPES).toContain('ontology')
    expect(recordErrors(ok)).toEqual([])
  })

  it('refuses a missing or malformed profile name, a blank body, a path elsewhere and an oversize body', () => {
    expect(recordErrors({ ...ok, profile: undefined }).join()).toMatch(/names its profile/)
    expect(recordErrors({ ...ok, profile: 'Mechanics Atlas' }).join()).toMatch(/names its profile/)
    expect(recordErrors({ ...ok, body: '  \n' }).join()).toMatch(/not blank/)
    expect(recordErrors({ ...ok, path: 'council/callsheets/x.md' }).join()).toMatch(/council\/ontology/)
    expect(recordErrors({ ...ok, body: 'x'.repeat(MAX_ONTOLOGY_BYTES + 1) }).join()).toMatch(/512 KB/)
  })

  it('is written and read back through ontology_profile parts', async () => {
    const db = fakeDb()
    const body = Array.from({ length: 2000 }, (_, i) => `line ${i} of the atlas profile`).join('\n')
    const w = await sessionWrite(db as never, [{ collection: 'records', docId: 'ontology-mechanics-atlas', data: { ...ok, body } }])
    expect(w.refused).toEqual([])
    const finder = { boardSave: { findFirst: async () => ({ data: db.rows[0].data }) } }
    const first = await readOntologyRecord(finder, 'ontology-mechanics-atlas')
    expect(first.read?.parts).toBeGreaterThan(1)
    expect(first.read?.profile).toBe('mechanics-atlas')
    const all = []
    for (let n = 1; n <= first.read!.parts; n++) all.push((await readOntologyRecord(finder, 'ontology-mechanics-atlas', n)).read!.text)
    expect(all.join('')).toBe(body)
    expect((await readOntologyRecord(finder, 'ontology-mechanics-atlas', 999)).error).toMatch(/out of range/)
  })

  it('refuses a record of another kind', async () => {
    const finder = { boardSave: { findFirst: async () => ({ data: { kind: 'pass', body: 'x' } }) } }
    expect((await readOntologyRecord(finder, 'p1')).error).toMatch(/not an ontology record/)
  })
})
