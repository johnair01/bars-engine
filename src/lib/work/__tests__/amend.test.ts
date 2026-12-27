import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { amendTicket, correctionsOf, validateAmendment } from '../amend'
import { contractGaps, contractOf, laneTakes } from '../contract'

vi.mock('@/lib/board/edges-write', () => ({ writeTicketEdges: vi.fn(async () => undefined) }))

const ruling = { rows: [], answer: 'Yes, build it', ruling: 'Yes, build it', source: 'thread cmsg_9', at: '2026-12-09T00:00:00Z', by: 'ChatGPT', basis: 'chat', label: 'chat ruling', steer: '', savedAt: '2026-12-09T00:00:00Z' }

const OWNER = 'p1'
beforeAll(() => { vi.stubEnv('COUNCIL_MENU_PLAYER_ID', OWNER) })
afterAll(() => { vi.unstubAllEnvs() })

function fakeDb(rows: Record<string, unknown>[]) {
  const goal = { id: 'g1', stableKey: 'career-q1', playerId: OWNER, title: 'A goal', cadence: 'quarter', status: 'active', supersededById: null }
  return {
    lensGoal: { findMany: vi.fn(async () => [goal]) },
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.find(r => r.id === where.id) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; state: { in: string[] } }; data: Record<string, unknown> }) => {
        const t = rows.find(r => r.id === where.id && where.state.in.includes(r.state as string))
        if (t) Object.assign(t, data)
        return { count: t ? 1 : 0 }
      }),
    },
  } as never
}
const mk = (over: Record<string, unknown> = {}) => ({ id: 't1', sourceKey: 'chat/x', title: 'Foundry', brief: 'Do the thing.', basis: structuredClone(ruling), lanes: ['claude'], lane: 'claude', state: 'held', ...over })
const full = { repo: 'johnair01/bars-engine', files: ['src/lib/work/x.ts'], done: 'vitest passes', goal: 'career-q1' }

describe('amendTicket', () => {
  it('fills the missing contract fields and keeps the id, ruling, source and rows', async () => {
    const rows = [mk()]
    expect(contractGaps(contractOf(rows[0].basis, 'Do the thing.'))).toEqual(['repo', 'files', 'done', 'goal'])
    const r = await amendTicket(fakeDb(rows), 't1', full, 'wake worker', 'filed with no contract', new Date('2026-12-10T00:00:00Z'))
    expect(r.ok && r.changed).toBe(true)
    if (!r.ok) throw new Error('refused')
    expect(r.lacks).toEqual([])
    expect(laneTakes('freebuff', r.contract)).toBe(true)
    const t = rows[0] as { id: string; title: string; brief: string; state: string; basis: Record<string, unknown> }
    expect(t).toMatchObject({ id: 't1', title: 'Foundry', brief: 'Do the thing.', state: 'held' })
    expect(t.basis).toMatchObject({ ruling: ruling.ruling, source: ruling.source, at: ruling.at, by: 'ChatGPT', rows: [], answer: ruling.answer })
    expect(t.basis.amendments).toEqual([{ at: '2026-12-10T00:00:00.000Z', by: 'wake worker', reason: 'filed with no contract',
      changed: { repo: { from: null, to: full.repo }, files: { from: null, to: full.files }, done: { from: null, to: full.done }, goal: { from: null, to: full.goal } } }])
  })
  it('is idempotent: the same amendment again writes nothing and reads back the same history', async () => {
    const rows = [mk()]; const db = fakeDb(rows)
    await amendTicket(db, 't1', full, 'a')
    const again = await amendTicket(db, 't1', full, 'a')
    expect(again.ok && again.changed).toBe(false)
    expect(((rows[0].basis as unknown) as { amendments: unknown[] }).amendments).toHaveLength(1)
    expect((db as never as { workTicket: { updateMany: { mock: { calls: unknown[] } } } }).workTicket.updateMany.mock.calls).toHaveLength(1)
  })
  it('amends one field and logs only what changed, keeping the others', async () => {
    const rows = [mk()]; const db = fakeDb(rows)
    await amendTicket(db, 't1', full, 'a')
    const r = await amendTicket(db, 't1', { done: 'check.sh is green' }, 'b')
    if (!r.ok) throw new Error('refused')
    expect(r.fields).toEqual(['done']); expect(r.contract).toMatchObject({ ...full, done: 'check.sh is green' })
    expect(r.amendments).toHaveLength(2)
    expect(r.amendments[1].changed).toEqual({ done: { from: full.done, to: 'check.sh is green' } })
  })
  it('works on a ready ticket and leaves its state and lane alone', async () => {
    const rows = [mk({ state: 'ready' })]
    await amendTicket(fakeDb(rows), 't1', full, 'a')
    expect(rows[0]).toMatchObject({ state: 'ready', lane: 'claude', lanes: ['claude'] })
  })
  it.each(['claimed', 'done', 'failed'])('refuses a %s ticket with 409 and writes nothing', async state => {
    const rows = [mk({ state })]; const before = structuredClone(rows[0])
    const r = await amendTicket(fakeDb(rows), 't1', full, 'a')
    expect(r).toMatchObject({ ok: false, status: 409 }); expect(rows[0]).toEqual(before)
  })
  it('refuses an unknown ticket and the execution lane with 404', async () => {
    expect(await amendTicket(fakeDb([]), 'nope', full, 'a')).toMatchObject({ ok: false, status: 404 })
    expect(await amendTicket(fakeDb([mk({ lane: 'box-execution' })]), 't1', full, 'a')).toMatchObject({ ok: false, status: 404 })
  })
  it('refuses a claim that lands between the read and the write', async () => {
    const rows = [mk()]; const db = fakeDb(rows) as never as { workTicket: { findUnique: ReturnType<typeof vi.fn> } }
    const real = db.workTicket.findUnique.getMockImplementation() as (a: never) => Promise<unknown>
    let n = 0
    db.workTicket.findUnique.mockImplementation(async (a: never) => { const t = await real(a); if (n++ === 0) rows[0].state = 'claimed'; return t })
    // the read saw "held"; the state flipped before the guarded write
    expect(await amendTicket(db as never, 't1', full, 'a')).toMatchObject({ ok: false, status: 409 })
    expect((rows[0].basis as Record<string, unknown>).contract).toBeUndefined()
  })
})

describe('title and brief corrections', () => {
  const authority = { ruling: 'The brief is wrong, it is the hands, fix it', source: 'chat 2026-12-25' }
  const at = new Date('2026-12-25T00:00:00Z')
  it('changes the brief with authority, reads it back, and keeps the whole old text and the authority in the entry', async () => {
    const rows = [mk()]
    const r = await amendTicket(fakeDb(rows), 't1', { brief: '  Refit the arm.  ' }, 'w', 'wrong limb', at, { authority })
    if (!r.ok) throw new Error('refused')
    expect(r).toMatchObject({ changed: true, fields: ['brief'] }); expect(r.ticket.brief).toBe('Refit the arm.')
    expect(rows[0]).toMatchObject({ title: 'Foundry', brief: 'Refit the arm.', state: 'held' })
    expect(rows[0].basis).toMatchObject({ ruling: ruling.ruling, answer: ruling.answer, source: ruling.source, rows: [] })
    expect(r.amendments).toEqual([{ at: at.toISOString(), by: 'w', authority, reason: 'wrong limb', changed: { brief: { from: 'Do the thing.', to: 'Refit the arm.' } } }])
  })
  it.each([[undefined], [{}], [{ ruling: 'yes' }], [{ ruling: ' ', source: 'chat' }], ['he said so']])('refuses a brief change with authority %j: 403, nothing written', async a => {
    const rows = [mk()]; const before = structuredClone(rows[0]); const db = fakeDb(rows)
    const r = await amendTicket(db, 't1', { brief: 'Refit the arm.', done: 'vitest passes' }, 'w', '', at, { authority: a })
    expect(r).toMatchObject({ ok: false, status: 403 }); expect(!r.ok && r.error).toContain('authority: { ruling, source }')
    expect(rows[0]).toEqual(before)
    expect((db as never as { workTicket: { updateMany: { mock: { calls: unknown[] } } } }).workTicket.updateMany.mock.calls).toHaveLength(0)
  })
  it('refuses a call naming ruling, with or without authority, and says what is never changed', async () => {
    const rows = [mk()]; const before = structuredClone(rows[0])
    const r = await amendTicket(fakeDb(rows), 't1', { ruling: 'No, drop it', brief: 'x' }, 'w', '', at, { authority })
    expect(r).toMatchObject({ ok: false, status: 400 }); expect(!r.ok && r.error).toContain('His ruling and the rows are never changed here')
    expect(rows[0]).toEqual(before)
  })
  it('changes the title with authority and leaves the brief alone', async () => {
    const rows = [mk()]
    const r = await amendTicket(fakeDb(rows), 't1', { title: 'Refit the arm around the fist' }, 'w', '', at, { authority })
    if (!r.ok) throw new Error('refused')
    expect(rows[0]).toMatchObject({ title: 'Refit the arm around the fist', brief: 'Do the thing.' })
    expect(r.amendments[0].changed).toEqual({ title: { from: 'Foundry', to: 'Refit the arm around the fist' } })
  })
  it('writes nothing for an unchanged brief or title, with or without authority', async () => {
    const rows = [mk()]; const before = structuredClone(rows[0]); const db = fakeDb(rows)
    for (const o of [{}, { authority }]) {
      const r = await amendTicket(db, 't1', { brief: 'Do the thing.', title: 'Foundry' }, 'w', '', at, o)
      expect(r).toMatchObject({ ok: true, changed: false, fields: [] })
    }
    expect(rows[0]).toEqual(before)
    expect((db as never as { workTicket: { updateMany: { mock: { calls: unknown[] } } } }).workTicket.updateMany.mock.calls).toHaveLength(0)
  })
  it('needs no authority for the contract, and stores none on that entry even when one is sent', async () => {
    const rows = [mk()]
    const r = await amendTicket(fakeDb(rows), 't1', full, 'w', '', at, { authority })
    if (!r.ok) throw new Error('refused')
    expect(r.amendments[0]).not.toHaveProperty('authority')
  })
  it('logs a contract field that moves because the new brief carries a different line for it', async () => {
    const rows = [mk({ brief: 'Do it.\nrepo: a/b' })]
    const r = await amendTicket(fakeDb(rows), 't1', { brief: 'Do it.\nrepo: c/d' }, 'w', '', at, { authority })
    if (!r.ok) throw new Error('refused')
    expect(r.contract.repo).toBe('c/d'); expect(r.amendments[0].changed.repo).toEqual({ from: 'a/b', to: 'c/d' })
    expect((rows[0].basis as unknown as { contract: unknown }).contract).toEqual({})
  })
  it('refuses a claimed ticket before it looks at authority', async () => {
    expect(await amendTicket(fakeDb([mk({ state: 'claimed' })]), 't1', { brief: 'x' }, 'w', '', at, { authority })).toMatchObject({ ok: false, status: 409 })
  })
  it('lists corrections newest first with the fields each changed, and none for a ticket never amended', async () => {
    const rows = [mk()]; const db = fakeDb(rows)
    expect(correctionsOf(rows[0].basis)).toEqual([])
    await amendTicket(db, 't1', full, 'a', 'no contract', new Date('2026-12-10T00:00:00Z'))
    await amendTicket(db, 't1', { brief: 'Refit the arm.' }, 'b', 'wrong limb', at, { authority })
    expect(correctionsOf(rows[0].basis)).toEqual([
      { at: at.toISOString(), by: 'b', reason: 'wrong limb', authority, fields: ['brief'] },
      { at: '2026-12-10T00:00:00.000Z', by: 'a', reason: 'no contract', authority: null, fields: ['repo', 'files', 'done', 'goal'] },
    ])
  })
})

describe('validateAmendment', () => {
  it.each([
    [undefined], [{}], [[]], [{ repo: 'not a repo' }], [{ repo: 'a/b/c' }], [{ files: [] }], [{ files: ['/etc/passwd'] }],
    [{ files: ['../x'] }], [{ files: [3] }], [{ done: '  ' }], [{ goal: '' }], [{ title: ' ' }], [{ title: 'two\nlines' }], [{ title: 'x'.repeat(201) }], [{ brief: '' }], [{ brief: 'x'.repeat(20001) }],
    [{ ruling: 'edited' }], [{ answer: 'No' }], [{ source: 'elsewhere' }], [{ rows: [] }], [{ basis: {} }], [{ authority: { ruling: 'a', source: 'b' } }],
  ])('rejects %j', a => { expect(validateAmendment(a)).toMatchObject({ ok: false, status: 400 }) })
  it('accepts comma-separated files, trims and dedupes', () => {
    expect(validateAmendment({ files: ' a.ts, b.ts ,a.ts' })).toEqual({ ok: true, set: { files: ['a.ts', 'b.ts'] } })
  })
})

describe('qualification on the shape of ticket cmxg3ngbe00vf2oehh0dmj8yg', () => {
  // ticket_check on 2026-12-09: held, lane claude, empty contract, lacking repo, files, done and goal.
  it('resolves every missing field, keeps it held, and dispatch lets Freebuff and DeepAI take it afterwards', async () => {
    const rows = [mk({ id: 'cmxg3ngbe00vf2oehh0dmj8yg', title: 'Triumph–Poignance Foundry 001 — Council action selection', basis: {} })]
    const before = contractGaps(contractOf(rows[0].basis, rows[0].brief as string))
    expect(before).toEqual(['repo', 'files', 'done', 'goal'])
    const r = await amendTicket(fakeDb(rows), 'cmxg3ngbe00vf2oehh0dmj8yg', full, 'test')
    if (!r.ok) throw new Error('refused')
    expect(r.lacks).toEqual([])
    expect(rows[0]).toMatchObject({ id: 'cmxg3ngbe00vf2oehh0dmj8yg', state: 'held', lane: 'claude' })
    expect(['freebuff', 'deepai', 'claude'].every(l => laneTakes(l, r.contract))).toBe(true)
  })
})
