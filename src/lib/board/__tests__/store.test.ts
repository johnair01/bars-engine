import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ $queryRaw: vi.fn(), boardSave: { findMany: vi.fn() } }))
vi.mock('@/lib/db', () => ({ db }))

import { batchIds, findDocs, latestDocs, readableHeads } from '../store'

describe('batchIds', () => {
  it('keeps each batch under the byte cap and the row cap', () => {
    const heads = [{ id: 'a', bytes: 900 }, { id: 'b', bytes: 900 }, { id: 'c', bytes: 900 }, { id: 'd', bytes: 10 }]
    expect(batchIds(heads, 2000, 10)).toEqual([['a', 'b'], ['c', 'd']])
    expect(batchIds(heads, 1e9, 3)).toEqual([['a', 'b', 'c'], ['d']])
  })
  it('sends a document bigger than the cap alone, and nothing for nothing', () => {
    expect(batchIds([{ id: 'a', bytes: 10 }, { id: 'big', bytes: 5000 }, { id: 'c', bytes: 10 }], 2000))
      .toEqual([['a'], ['big'], ['c']])
    expect(batchIds([])).toEqual([])
  })
})

describe('readableHeads', () => {
  const heads = [
    { id: '1', collection: 'rows', recorded: true }, { id: '2', collection: 'rows', recorded: false },
    { id: '3', collection: 'questions', recorded: true }, { id: '4', collection: 'records', recorded: false },
    { id: '5', collection: 'resolved', recorded: false },
  ]
  it('leaves out recorded rows, stored records and resolved answers, and only when asked', () => {
    expect(readableHeads(heads, true).map(h => h.id)).toEqual(['2', '3'])
    expect(readableHeads(heads, false)).toHaveLength(5)
  })
})

describe('latestDocs', () => {
  it('reads ids and sizes first, then the documents in batches (a board past 5 MB still loads, 2026-10-31)', async () => {
    const mb = 1_000_000
    db.$queryRaw.mockResolvedValueOnce([{ id: 's1', bytes: 1.5 * mb }, { id: 's2', bytes: 1.5 * mb }, { id: 's3', bytes: 1.5 * mb }, { id: 's4', bytes: 1.5 * mb }])
    db.boardSave.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map(id => ({ collection: id === 's4' ? 'steps' : 'picks', docId: 'd-' + id, data: { id } })))
    const docs = await latestDocs('council')
    expect(db.boardSave.findMany).toHaveBeenCalledTimes(4)
    expect(docs).toEqual({ picks: { 'd-s1': { id: 's1' }, 'd-s2': { id: 's2' }, 'd-s3': { id: 's3' } }, steps: { 'd-s4': { id: 's4' } } })
  })

  it("the page's read leaves records, resolved and recorded rows out in SQL, and sizes only the newest heads", async () => {
    db.$queryRaw.mockReset(); db.boardSave.findMany.mockReset()
    db.$queryRaw.mockResolvedValueOnce([])
    await latestDocs('council', { leaveOutRecordedRows: true })
    const text = (c: unknown[]) => (c[0] as string[]).reduce((a, str, i) => a + str + (i < c.length - 1 ? ((c[i + 1] as { sql?: string })?.sql ?? '?') : ''), '')
    const slim = text(db.$queryRaw.mock.calls[0])
    expect(slim).toContain("NOT IN ('records', 'resolved')")
    expect(slim).toContain("NOT (h.collection = 'rows' AND h.recorded)")
    expect(slim.split('FROM (')[1].split(') h JOIN')[0]).not.toContain('octet_length')
    db.$queryRaw.mockResolvedValueOnce([])
    await latestDocs('council')
    db.$queryRaw.mockResolvedValueOnce([])
    await latestDocs('council', { recordKinds: ['resolved'] })
    expect(text(db.$queryRaw.mock.calls[2])).toContain("h.collection <> 'records' OR s.data->>'kind' IN (")
    expect(text(db.$queryRaw.mock.calls[1])).not.toContain("'resolved'")
  })
})

describe('findDocs, fallback to board_saves when the heads table errors', () => {
  it('filters in the database, reads heads without bodies, then bodies in batches of 200', async () => {
    db.$queryRaw.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.$queryRaw.mockRejectedValueOnce(new Error('relation "board_doc_heads" does not exist'))
    const heads = Array.from({ length: 450 }, (_, i) => ({ id: `s${i}`, docId: `d${i}`, title: `Sit ${i}`, path: null, kind: 'research', status: 'draft', receivedAt: new Date(i) }))
    db.$queryRaw.mockResolvedValueOnce(heads)
    db.$queryRaw.mockImplementation(async () => [])
    const hits = await findDocs('council', 'records', { query: 'sit', limit: 5 })
    expect(db.$queryRaw).toHaveBeenCalledTimes(1 + 1 + 3) // failed heads read, saves heads, then 200 + 200 + 50 bodies
    const first = db.$queryRaw.mock.calls[1][0]
    expect(first.sql).toContain('ILIKE')
    expect(first.sql.split('FROM (')[0]).not.toContain('body')
    expect(hits).toHaveLength(5)
  })
})

describe('findDocs page', () => {
  it('cuts at limit, answers a cursor, and the query keyset filters on (received_at, id)', async () => {
    const { findDocsPage } = await import('../store')
    db.$queryRaw.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.$queryRaw.mockRejectedValueOnce(new Error('no heads table'))
    const heads = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, docId: `d${i}`, title: null, path: null, kind: 'research', status: null, receivedAt: new Date(1e12 - i * 1000) }))
    db.$queryRaw.mockResolvedValueOnce(heads)
    db.$queryRaw.mockImplementation(async () => [])
    const p = await findDocsPage('council', 'records', { limit: 5 })
    expect(p.hits).toHaveLength(5)
    expect(p.truncated).toBe(true)
    expect(p.next).toBeTruthy()
    db.$queryRaw.mockReset()
    db.$queryRaw.mockRejectedValueOnce(new Error('no heads table'))
    db.$queryRaw.mockResolvedValueOnce([])
    await findDocsPage('council', 'records', { limit: 5, cursor: p.next! })
    expect(db.$queryRaw.mock.calls[1][0].sql).toContain('(received_at, id) <')
  })
})

describe('findDocsPage reads board_doc_heads', () => {
  it('answers from one query on the small table, with no whole-document read', async () => {
    const { findDocsPage } = await import('../store')
    db.$queryRaw.mockReset()
    db.$queryRaw.mockResolvedValueOnce([{ id: 's1', docId: 'd1', title: 'Sit stand', path: null, kind: 'research', status: null, body: 'hello', receivedAt: new Date(1e12) }])
    const p = await findDocsPage('council', 'records', { query: 'sit', limit: 5 })
    expect(db.$queryRaw).toHaveBeenCalledTimes(1)
    const sql = db.$queryRaw.mock.calls[0][0].sql
    expect(sql).toContain('board_doc_heads')
    expect(sql).not.toContain('board_saves')
    expect(p.hits.map(h => h.docId)).toEqual(['d1'])
  })
})

describe('findDocsPage says which table served it, and headsAudit counts', () => {
  it('reports board_doc_heads, or board_saves with the reason after a fallback', async () => {
    const { findDocsPage } = await import('../store')
    db.$queryRaw.mockReset()
    db.$queryRaw.mockResolvedValueOnce([])
    expect((await findDocsPage('council', 'records', { limit: 5 })).servedFrom).toBe('board_doc_heads')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.$queryRaw.mockReset()
    db.$queryRaw.mockRejectedValueOnce(new Error('no heads table'))
    db.$queryRaw.mockResolvedValue([])
    const p = await findDocsPage('council', 'records', { limit: 5 })
    expect(p.servedFrom).toBe('board_saves')
    expect(p.fallbackReason).toContain('no heads table')
  })
  it('headsAudit turns bigint counts into numbers', async () => {
    const { headsAudit } = await import('../store')
    db.$queryRaw.mockReset()
    db.$queryRaw.mockResolvedValueOnce([{ heads: BigInt(10), docs: BigInt(10), missing: BigInt(0), orphans: BigInt(0) }])
    expect(await headsAudit('council')).toEqual({ board: 'council', headRows: 10, distinctDocsInSaves: 10, missingHeads: 0, orphanHeads: 0 })
  })
})
