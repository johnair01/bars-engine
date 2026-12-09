import { describe, it, expect, vi, beforeEach } from 'vitest'

// An in-memory customBar row with a real compare-and-set updateMany.
type Row = { id: string; creatorId: string; status: string; archivedAt: Date | null; title: string; description: string; strandMetadata: string | null; seedMetabolization: string | null; gardenId: string | null }
let row: Row
const updateMany = vi.fn(async (a: { where: { strandMetadata: string | null }; data: Record<string, unknown> }) => {
  if (a.where.strandMetadata !== row.strandMetadata) return { count: 0 }
  Object.assign(row, a.data)
  return { count: 1 }
})
const anyOtherWrite = vi.fn()
const player = { id: 'p1' }
let signedIn: { id: string } | null = player

vi.mock('@/lib/db', () => ({
  db: {
    customBar: {
      findUnique: vi.fn(async () => ({ ...row })),
      updateMany: (a: never) => updateMany(a),
      update: (a: unknown) => anyOtherWrite(a),
      create: (a: unknown) => anyOtherWrite(a),
    },
    handSlot: { updateMany: (a: unknown) => anyOtherWrite(a) },
  },
}))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => signedIn }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { addCultivationReflection, declineCultivationInvitation, getCultivationOracle, rollCultivationFace } from '../bar-cultivation-oracle'

const SEED = 'I want to finish the book.'
const must = <T extends { ok: true }>(r: T | { error: string }): T => {
  if ('error' in r) throw new Error(r.error)
  return r
}

beforeEach(() => {
  row = { id: 'b1', creatorId: 'p1', status: 'active', archivedAt: null, title: 'Book', description: SEED, strandMetadata: JSON.stringify({ keep: 1 }), seedMetabolization: JSON.stringify({ maturity: 'context_named' }), gardenId: 'g-p1' }
  signedIn = player
  updateMany.mockClear()
  anyOtherWrite.mockClear()
})

describe('ownership', () => {
  it('refuses a signed-out caller, a stranger and an inactive BAR, and writes nothing', async () => {
    signedIn = null
    expect(await rollCultivationFace('b1')).toEqual({ error: 'Not authenticated' })
    signedIn = { id: 'someone-else' }
    expect(await rollCultivationFace('b1')).toEqual({ error: 'BAR not found' })
    expect(await getCultivationOracle('b1')).toEqual({ error: 'BAR not found' })
    signedIn = player
    row.status = 'archived'
    expect('error' in (await rollCultivationFace('b1'))).toBe(true)
    expect(updateMany).not.toHaveBeenCalled()
  })
})

describe('tending', () => {
  it('rolling twice before answering returns the same roll (retry idempotence)', async () => {
    const a = must(await rollCultivationFace('b1'))
    const b = must(await rollCultivationFace('b1'))
    expect(b.view.pending?.rollId).toBe(a.view.pending?.rollId)
    expect(updateMany).toHaveBeenCalledTimes(1)
  })

  it('a retried reflection with the same roll id adds one entry', async () => {
    const { view } = must(await rollCultivationFace('b1'))
    const id = view.pending!.rollId
    must(await addCultivationReflection('b1', id, 'I noticed the deadline.'))
    const again = must(await addCultivationReflection('b1', id, 'I noticed the deadline.'))
    expect(again.view.entries).toHaveLength(1)
  })

  it('two rolls, one applied and one declined, keep order and the seed', async () => {
    const r1 = must(await rollCultivationFace('b1'))
    must(await addCultivationReflection('b1', r1.view.pending!.rollId, 'First words.'))
    const r2 = must(await rollCultivationFace('b1'))
    expect(r2.view.pending!.rollId).not.toBe(r1.view.pending!.rollId)
    const done = must(await declineCultivationInvitation('b1', r2.view.pending!.rollId))
    expect(done.view.entries.map((e) => [e.n, e.status])).toEqual([[1, 'applied'], [2, 'declined']])
    expect(done.view.entries[1].reflection).toBeUndefined()
    expect(done.view.pending).toBeNull()
    expect(done.view.cultivated.startsWith(SEED)).toBe(true)
    expect(done.view.cultivated).toContain('First words.')
  })

  it('declining keeps nothing but the roll, and the player can roll again', async () => {
    const r = must(await rollCultivationFace('b1'))
    const d = must(await declineCultivationInvitation('b1', r.view.pending!.rollId))
    expect(d.view.entries[0].status).toBe('declined')
    expect(d.view.cultivated).toBe(SEED)
    must(await rollCultivationFace('b1'))
  })

  it('refuses an empty reflection, an over-long one and a stale roll id', async () => {
    const r = must(await rollCultivationFace('b1'))
    expect('error' in (await addCultivationReflection('b1', r.view.pending!.rollId, '   '))).toBe(true)
    expect('error' in (await addCultivationReflection('b1', r.view.pending!.rollId, 'x'.repeat(2001)))).toBe(true)
    expect(await addCultivationReflection('b1', 'nope', 'words')).toEqual({ error: 'That invitation is no longer open.' })
  })
})

describe('what it never touches', () => {
  it('leaves seed, id, maturity, garden and other metadata unchanged; no second BAR; no mint', async () => {
    const before = { ...row }
    const r = must(await rollCultivationFace('b1'))
    must(await addCultivationReflection('b1', r.view.pending!.rollId, 'Words.'))
    expect(row.id).toBe(before.id)
    expect(row.title).toBe(before.title)
    expect(row.description).toBe(SEED)
    expect(row.seedMetabolization).toBe(before.seedMetabolization)
    expect(row.gardenId).toBe(before.gardenId)
    expect(JSON.parse(row.strandMetadata!).keep).toBe(1)
    for (const c of updateMany.mock.calls) expect(Object.keys(c[0].data)).toEqual(['strandMetadata'])
    expect(anyOtherWrite).not.toHaveBeenCalled()
    expect((await getCultivationOracle('b1') as { view: { seedIntact: boolean } }).view.seedIntact).toBe(true)
  })

  it('reports the seed as changed if the BAR text is edited elsewhere', async () => {
    must(await rollCultivationFace('b1'))
    row.description = 'Rewritten elsewhere.'
    const v = must(await getCultivationOracle('b1'))
    expect(v.view.seedIntact).toBe(false)
  })
})

describe('reload persistence and return to the original BAR', () => {
  it('a fresh read returns the same entries and open roll, under the same BAR id', async () => {
    const r = must(await rollCultivationFace('b1'))
    must(await addCultivationReflection('b1', r.view.pending!.rollId, 'Kept.'))
    const open = must(await rollCultivationFace('b1'))
    const reloaded = must(await getCultivationOracle('b1'))
    expect(reloaded.view.barId).toBe('b1')
    expect(reloaded.view.entries).toHaveLength(1)
    expect(reloaded.view.pending?.rollId).toBe(open.view.pending?.rollId)
    expect(reloaded.view.seed).toBe(SEED)
  })
})

describe('concurrent writers', () => {
  it('a lost compare-and-set retries on fresh state and does not drop the other entry', async () => {
    const r = must(await rollCultivationFace('b1'))
    const id = r.view.pending!.rollId
    const realCas = updateMany.getMockImplementation()!
    let first = true
    updateMany.mockImplementationOnce(async (a) => {
      if (first) { first = false; row.strandMetadata = row.strandMetadata + ' ' } // another tab wrote
      return realCas(a)
    })
    const out = must(await addCultivationReflection('b1', id, 'Mine.'))
    expect(out.view.entries).toHaveLength(1)
  })
})
