import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { recall, recallQuery } from '../recall'
import { validateSave } from '../save'
import { sessionWrite } from '../session-write'

describe('recall hands over what the board already holds', () => {
  it('asks with the subject, not with ids, links or move names', () => {
    expect(recallQuery('Wake Up: hang a skirt over walking legs (ticket cmybur43m032634gpo8xxaaup) https://x.y/z'))
      .toBe('hang a skirt over walking legs ticket')
    expect(recallQuery('Open Up')).toBe('')
  })
  it('names each record, and the one that replaced it', async () => {
    const r = await recall('skirt', async () => [
      { id: 'skirts-wake-001', title: 'Skirts', status: null, excerpt: 'x'.repeat(360), score: 1, answer: 'Tie it to the thighs.' },
      { id: 'rig-002', title: 'Rig', status: null, excerpt: null, score: 0.1, supersededBy: 'skirts-wake-001' }])
    expect(r!.records).toEqual([{ id: 'skirts-wake-001', title: 'Skirts', answer: 'Tie it to the thighs.' },
      { id: 'rig-002', title: 'Rig', supersededBy: 'skirts-wake-001' }])
  })
  it('never lets an empty or failed read pass for "nobody has studied this"', async () => {
    expect((await recall('zzz', async () => []))!.line).toContain('does not mean there is none')
    expect((await recall('zzz', async () => { throw new Error('down') }))!.line).toContain('could not be read')
  })
})

const doc = (data: Record<string, unknown>) => validateSave({ board: 'council', collection: 'records', docId: 'r-1', mode: 'update', data })

describe('a stored record can be re-cataloged and not rewritten', () => {
  it('takes catalog fields', () => {
    expect(doc({ title: 'A plainer title', tags: ['skirt', 'cloth'], answer: 'Tie it first.', supersededBy: 'r-2' }).ok).toBe(true)
    expect(doc({ supersededBy: null }).ok).toBe(true)
  })
  it.each([[{ body: 'new text' }], [{ status: 'ruled' }], [{ kind: 'pass' }], [{ provenance: 'me' }], [{}], [{ title: ' ' }], [{ tags: 'skirt' }], [{ answer: 'two\nlines' }]])(
    'refuses %j', (data) => { expect(doc(data).ok).toBe(false) })

  const store = (docs: Record<string, object>) => {
    const made: { data: Record<string, unknown> }[] = []
    return { made, db: { boardSave: {
      findFirst: async ({ where }: { where: { docId: string } }) => (docs[where.docId] ? { data: docs[where.docId] } : null),
      create: async ({ data }: { data: { data: Record<string, unknown> } }) => { made.push(data); return data },
    } } as never }
  }
  const old = { kind: 'research', path: 'council/research/r-1.md', title: 'Old', body: 'The text.', status: 'ruled' }
  const put = (db: never, docId: string, data: object) => sessionWrite(db, [{ collection: 'records', docId, mode: 'update', data }] as never)

  it('keeps the text, kind and status', async () => {
    const s = store({ 'r-1': old, 'r-2': old })
    expect((await put(s.db, 'r-1', { title: 'New', supersededBy: 'r-2' })).written).toEqual(['records/r-1'])
    expect(s.made[0].data).toEqual({ ...old, title: 'New', supersededBy: 'r-2' })
  })
  it('refuses a record that is not there, and an heir that is not there or is itself', async () => {
    const s = store({ 'r-1': old })
    for (const [id, data] of [['nope', { title: 'x' }], ['r-1', { supersededBy: 'ghost' }], ['r-1', { supersededBy: 'r-1' }]] as const)
      expect((await put(s.db, id, data)).refused).toHaveLength(1)
    expect(s.made).toHaveLength(0)
  })
})
