import { describe, expect, it } from 'vitest'
import { holdOf, lookErrors, sessionWrite } from '../session-write'
import { BACKFILL_LOOK_IDS } from '../backfill-looks'

/** An in-memory boardSave: just enough of Prisma for sessionWrite (findFirst newest, create). */
function fakeDb() {
  const rows: Record<string, unknown>[] = []
  return {
    rows,
    boardSave: {
      findFirst: async ({ where, orderBy }: { where: Record<string, string>; orderBy?: Record<string, string>[] }) => {
        const hit = rows.filter(r => r.board === where.board && r.collection === where.collection && r.docId === where.docId)
        return (orderBy?.[0]?.receivedAt === 'asc' ? hit[0] : hit[hit.length - 1]) ?? null
      },
      create: async ({ data }: { data: Record<string, unknown> }) => { rows.push(data); return data },
    },
  }
}

/** What a look says so the three-rounds rule (three-rounds.test.ts) passes it over: this file tests the picture gate. */
const words = { about: 'words', why_no_reference: 'The test reads the row, not a drawing.' }
const row = { kind: 'terms', pass: 'worklist-api-slice-a', lane: 'claude', term: 'probe', plain: 'A probe term.' }

describe('sessionWrite rows (worklist-api)', () => {
  it('writes a valid row, born unrecorded, as a whole document', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [{ collection: 'rows', docId: 'wl-probe', data: row }])
    expect(r).toEqual({ written: ['rows/wl-probe'], same: 0, refused: [] })
    expect(db.rows[0]).toMatchObject({ collection: 'rows', docId: 'wl-probe', data: row, recordedAt: null, record: null })
  })
  it('accepts a pre-pass row with no pass (the backfill relocates history)', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [{ collection: 'rows', docId: 'ancient', mode: 'set',
                                                 data: { kind: 'positions', backfill: true, faces: ['sage'], pos: 'Older than passes.' } }])
    expect(r).toEqual({ written: ['rows/ancient'], same: 0, refused: [] })
  })

  it('refuses a new position row: positions go to the council log (2026-11-11)', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [{ collection: 'rows', docId: 'wl-pos', mode: 'set',
      data: { kind: 'positions', pass: 'p', faces: ['sage'], pos: 'Let it stand.' } }])
    expect(r.written).toEqual([])
    expect(r.refused[0]).toMatch(/positions no longer go on the board/)
  })

  it('refuses a malformed row and writes nothing', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [
      { collection: 'rows', docId: 'wl-bad', data: { kind: 'questions', pass: 'p', faces: ['sage'], q: 'No options?' } },
      { collection: 'rows', docId: 'wl-nopass', data: { ...row, pass: '' } },
      { collection: 'rows', docId: 'wl-upd', mode: 'update', data: row },
    ])
    expect(r.written).toEqual([])
    expect(r.refused).toHaveLength(3)
    expect(r.refused[0]).toMatch(/options/)
    expect(db.rows).toHaveLength(0)
  })

  it('skips a rerun of the same row', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'rows', docId: 'wl-probe', data: row }])
    const r = await sessionWrite(db as never, [{ collection: 'rows', docId: 'wl-probe', data: { ...row } }])
    expect(r).toEqual({ written: [], same: 1, refused: [] })
  })

  it('keeps steps born recorded', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'steps', docId: 's1', data: { do: 'x' } }])
    expect(db.rows[0].recordedAt).toBeInstanceOf(Date)
  })

  it('refuses a look whose pictures are not in the content store (the seal), and writes one that has them', async () => {
    const aboard = 'a'.repeat(64), lost = 'b'.repeat(64)
    const missing = async (shas: string[]) => shas.filter(s => s !== aboard)
    const look = (sha: string) => ({ kind: 'questions', pass: 'homeport-1', faces: ['regent'], q: 'Does it read?', look: true, ...words,
      options: [{ v: 'A', label: 'Yes' }], still: `https://bars-engine.vercel.app/board/stills/sha/${aboard}.jpg`,
      href: `https://bars-engine.vercel.app/board/look?t=x&i=sha%2F${sha}.png` })
    const db = fakeDb()
    const r = await sessionWrite(db as never, [
      { collection: 'rows', docId: 'hp-ok', data: look(aboard) },
      { collection: 'rows', docId: 'hp-lost', data: look(lost) },
    ], false, missing)
    expect(r.written).toEqual(['rows/hp-ok'])
    expect(r.refused).toHaveLength(1)
    expect(r.refused[0]).toMatch(/^rows\/hp-lost: refused: hold not aboard \(1 of 2/)
    expect(db.rows).toHaveLength(1)
  })

  it('names each hash a row carries once', () => {
    const h = 'c'.repeat(64)
    expect(holdOf({ still: `/board/stills/sha/${h}.jpg`, examples: [{ src: `sha/${h}.jpg` }], href: 'i=sha%2F' + 'd'.repeat(64) + '.png' }))
      .toEqual([h, 'd'.repeat(64)])
    expect(holdOf({ still: 'stills/94a1067981bd2ba3.jpg' })).toEqual([])
  })
})

describe('the picture gate (a look he cannot see is refused)', () => {
  const q = { kind: 'questions', pass: 'p', faces: ['regent'], q: 'Does it read?', look: true, ...words, options: [{ v: 'A', label: 'Yes' }] }
  const pic = 'https://example.com/a.png'
  const yes = async () => true, no = async () => false, none = async () => [] as string[]

  it('refuses a look row with no still, loudly', async () => {
    const db = fakeDb()
    const r = await sessionWrite(db as never, [{ collection: 'rows', docId: 'x-look-1', data: q }], false, none, yes)
    expect(r.written).toEqual([])
    expect(r.refused[0]).toMatch(/^rows\/x-look-1: LOOK NOT POSTED: its card has no picture/)
    expect(db.rows).toHaveLength(0)
  })

  it('refuses by id even without look: true, and a Vercel preview Open it', async () => {
    const db = fakeDb()
    const { look: _l, ...nolook } = q
    const r = await sessionWrite(db as never, [
      { collection: 'rows', docId: 'y-look-2', data: nolook },
      { collection: 'rows', docId: 'y-look-3', data: { ...q, still: pic, href: 'https://bars-engine-git-x-team.vercel.app/a' } },
    ], false, none, yes)
    expect(r.refused[0]).toMatch(/y-look-2.*LOOK NOT POSTED/)
    expect(r.refused[1]).toMatch(/Vercel preview/)
  })

  it('refuses a picture that does not load, writes one that does', async () => {
    const bad = await sessionWrite(fakeDb() as never, [{ collection: 'rows', docId: 'z-look-1', data: { ...q, still: pic } }], false, none, no)
    expect(bad.refused[0]).toMatch(/does not answer 200 as an image/)
    const db = fakeDb()
    const ok = await sessionWrite(db as never, [{ collection: 'rows', docId: 'z-look-1', data: { ...q, still: pic } }], false, none, yes)
    expect(ok.written).toEqual(['rows/z-look-1'])
  })

  it('the backfill marker skips the gate only for a frozen pre-gate id', async () => {
    const [id] = [...BACKFILL_LOOK_IDS]
    const marked = { ...q, backfill: 'pre-gate-2026-11-04' }
    const db = fakeDb()
    const ok = await sessionWrite(db as never, [{ collection: 'rows', docId: id, data: marked }], false, none, no)
    expect(ok.written).toEqual([`rows/${id}`])
    const late = await sessionWrite(fakeDb() as never, [{ collection: 'rows', docId: 'new-look-1', data: marked }], false, none, yes)
    expect(late.refused[0]).toMatch(/new-look-1.*LOOK NOT POSTED/)
    const unmarked = await sessionWrite(fakeDb() as never, [{ collection: 'rows', docId: id, data: q }], false, none, yes)
    expect(unmarked.refused[0]).toMatch(/LOOK NOT POSTED/)
  })

  it('judges a step update on the merged document, and takes an image file as the picture', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'steps', docId: 's-look-1', data: { do: 'x', look: true, ...words, files: [{ src: pic }] } }], false, none, yes)
    expect(db.rows).toHaveLength(1)
    const r = await sessionWrite(db as never, [{ collection: 'steps', docId: 's-look-1', data: { do: 'y' } }], false, none, yes)
    expect(r.written).toEqual(['steps/s-look-1'])
    const bare = await sessionWrite(fakeDb() as never, [{ collection: 'steps', docId: 's-look-2', data: { do: 'x', look: true } }], false, none, yes)
    expect(bare.refused[0]).toMatch(/LOOK NOT POSTED/)
  })

  it('leaves non-looks alone', () => {
    expect(lookErrors('plain', { kind: 'positions' })).toEqual([])
  })
  it('refuses a bars-engine app page or a /board/look page with no picture as Open it', () => {
    const still = 'https://bars-engine.vercel.app/board/stills/0123456789abcdef.jpg'
    expect(lookErrors('x-look-1', { look: true, still, href: 'https://bars-engine.vercel.app/between' })[0]).toMatch(/app page/)
    expect(lookErrors('x-look-1', { look: true, still, href: 'https://bars-engine.vercel.app/board/look?t=x' })[0]).toMatch(/names no picture/)
    expect(lookErrors('x-look-1', { look: true, still, href: 'https://bars-engine.vercel.app/board/look?t=x&i=a.jpg',
      href2: 'https://bars-engine.vercel.app/between' })).toEqual([])
    expect(lookErrors('x-look-1', { look: true, still, href: 'https://bars-engine.vercel.app/live/vesper-a2/' })).toEqual([])
    expect(lookErrors('x-look-1', { look: true, still, href: 'https://bars-engine.vercel.app/live/' })[0]).toMatch(/app page/)
  })
})

describe('sessionWrite records saved time', () => {
  const rec = { kind: 'callsheet', path: 'council/callsheets/x.md', body: 'text' }
  it('stamps savedAt on a new record and keeps it on an unchanged rerun', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'records', docId: 'x', data: rec }])
    const at = (db.rows[0].data as Record<string, string>).savedAt
    expect(new Date(at).toISOString()).toBe(at)
    const r = await sessionWrite(db as never, [{ collection: 'records', docId: 'x', data: { ...rec } }])
    expect(r.same).toBe(1)
  })
  it('keeps the first savedAt when the body changes', async () => {
    const db = fakeDb()
    await sessionWrite(db as never, [{ collection: 'records', docId: 'x', data: rec }])
    const at = (db.rows[0].data as Record<string, string>).savedAt
    await sessionWrite(db as never, [{ collection: 'records', docId: 'x', data: { ...rec, body: 'new' } }])
    expect((db.rows[1].data as Record<string, string>).savedAt).toBe(at)
  })
  it('backfills an old record from its first save time', async () => {
    const db = fakeDb()
    db.rows.push({ board: 'council', collection: 'records', docId: 'old', data: rec, receivedAt: new Date('2026-12-11T10:00:00Z') })
    await sessionWrite(db as never, [{ collection: 'records', docId: 'old', data: { ...rec } }])
    expect((db.rows[1].data as Record<string, string>).savedAt).toBe('2026-12-11T10:00:00.000Z')
  })
})
