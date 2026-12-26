import { describe, expect, it } from 'vitest'
import { sessionWriteGoverned } from '../session-write-governed'
import type { SessionDoc } from '../session-write'
import { batchOf } from '../settled-row'

/** The session write with an in-memory store: findFirst answers the newest save, create appends. */
function board(seed: { collection: string; docId: string; data: Record<string, unknown> }[] = []) {
  const saves: Record<string, unknown>[] = seed.map(s => ({ board: 'council', ...s }))
  const db = { boardSave: {
    findFirst: async ({ where }: { where: Record<string, string> }) =>
      [...saves].reverse().find(r => r.collection === where.collection && r.docId === where.docId) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => { saves.push(data); return data },
  } }
  return {
    saves,
    post: (docId: string, data: unknown, o: Partial<SessionDoc> = {}, dry = false) =>
      sessionWriteGoverned(db as never, [{ collection: 'rows', docId, data, ...o }], dry, async () => [], async () => true),
    row: (docId: string) => [...saves].reverse().find(r => r.collection === 'rows' && r.docId === docId)?.data,
  }
}

const sha = (c: string) => c.repeat(40)
const five = ['1583', '1584', '1585', '1589', '1590'].map((n, i) => `${n}@${sha('abcde'[i])}`)
const six = [...five, `1591@${sha('f')}`]
const ship = (batch?: string[], then = 'Ship #1583.') => ({ kind: 'questions', pass: 'p', faces: ['sage'], strand: 'ship-batch',
  q: 'Ship them?', options: [{ v: 'A', label: 'Ship', then }], carrier: 'ticket:cmbatchticket000000000003', ...(batch ? { batch } : {}) })
const read = (batch?: string[], kind = 'pass') => ({ collection: 'records', docId: 'ship-batch-read-3',
  data: { kind, path: 'council/passes/x.md', body: 'x', ...(batch ? { batch } : {}) } })
const asked = { kind: 'questions', pass: 'p', faces: ['sage'], q: 'Which door?', options: [{ v: 'A', label: 'Red' }] }
const rowOf = (data: Record<string, unknown>, docId = 'door-1') => ({ collection: 'rows', docId, data })
const answer = (data: Record<string, unknown>, docId = 'door-1') => ({ collection: 'questions', docId, data })

describe('an answered question keeps its words', () => {
  it('refuses a different question over the answered ship-batch-2 (2026-12-25)', async () => {
    const old = ship(undefined, 'Merge all six')
    const b = board([rowOf(old, 'ship-batch-2'), answer({ choice: 'A' }, 'ship-batch-2')])
    const r = await b.post('ship-batch-2', { ...old, q: 'Ship these five?' })
    expect(r.written).toEqual([])
    expect(r.refused.join()).toMatch(/^rows\/ship-batch-2: he already answered.*its q cannot change.*new id/)
    expect(b.row('ship-batch-2')).toEqual(old)
  })
  it.each([['options', { options: [{ v: 'A', label: 'Blue' }] }], ['title', { title: 'New' }]])('refuses a changed %s, on an update too', async (_f, change) => {
    const b = board([rowOf(asked), answer({ choice: 'A' })])
    expect((await b.post('door-1', { ...asked, ...change })).refused).toHaveLength(1)
    expect((await b.post('door-1', change, { mode: 'update' })).refused).toHaveLength(1)
    expect((await b.post('door-1', { ...asked, ...change }, {}, true)).refused).toHaveLength(1)
  })
  it('counts a steer, several choices and a settled ruling as answers', async () => {
    for (const saved of [answer({ steer: 'Paint it' }), answer({ choices: ['A'] }), { collection: 'resolved', docId: 'questions--door-1', data: { decision: 'A' } }])
      expect((await board([rowOf(asked), saved]).post('door-1', { ...asked, q: 'Other?' })).refused).toHaveLength(1)
  })
  it('lets an open, deferred or withdrawn question be rewritten', async () => {
    for (const saves of [[], [answer({ deferred: true })], [answer({ choice: 'A' }), answer({ choice: '' })]])
      expect((await board([rowOf(asked), ...saves]).post('door-1', { ...asked, q: 'Other?' })).written).toEqual(['rows/door-1'])
  })
  it('lets an answered row be posted again unchanged, or have its links repaired', async () => {
    const b = board([rowOf(asked), answer({ choice: 'A' })])
    expect(await b.post('door-1', { ...asked })).toMatchObject({ same: 1, refused: [] })
    expect((await b.post('door-1', { ...asked, goal: 'career-q1' })).written).toEqual(['rows/door-1'])
  })
})

describe('a ship question needs the read of its batch', () => {
  it('posts when the stored read names the same commits, in any order', async () => {
    expect((await board([read(five)]).post('ship-batch-3', ship([...five].reverse()))).written).toEqual(['rows/ship-batch-3'])
  })
  it.each([
    ['no read is stored', [], five, /have not read this batch/],
    ['the record is not a pass', [read(five, 'ledger')], five, /have not read this batch/],
    ['the read names no commits', [read()], five, /does not say which commits/],
    ['the read covers five and the question six', [read(five)], six, /different batches \(#1591@fffffff\)/],
    ['the read covers six and the question five', [read(six)], five, /different batches/],
    ['a pull request moved after the read', [read(five)], [...five.slice(1), `1583@${sha('9')}`], /different batches/],
    ['the question names no batch', [read(five)], undefined, /needs `batch`/],
  ])('refuses when %s', async (_name, seed, batch, why) => {
    const r = await board(seed).post('ship-batch-3', ship(batch))
    expect(r.written).toEqual([])
    expect(r.refused.join()).toMatch(why)
  })
  it.each([['none', undefined], ['no ticket id', 'the batch']])('refuses a question whose carrier is %s', async (_n, carrier) => {
    expect((await board([read(five)]).post('ship-batch-3', { ...ship(five), carrier })).refused.join()).toMatch(/names its `carrier`/)
  })
  it('refuses an option that ships what was not read', async () => {
    expect((await board([read(five)]).post('ship-batch-3', ship(five, 'Ship #1583 and #1591'))).refused.join()).toMatch(/ships #1591/)
  })
  it('refuses a ship question under another name', async () => {
    expect((await board([read(five)]).post('ship-now', ship(five))).refused.join()).toMatch(/named ship-batch-<n>/)
  })
  it('leaves other questions alone', async () => {
    expect((await board().post('door-1', asked)).written).toEqual(['rows/door-1'])
  })
})

it('batchOf refuses short commits and repeats', () => {
  expect(batchOf([`#7@${sha('a')}`])).toEqual([`7@${sha('a')}`])
  for (const bad of [undefined, [], ['7@abc'], [`7@${sha('a')}`, `7@${sha('b')}`]]) expect(batchOf(bad)).toBeNull()
})
