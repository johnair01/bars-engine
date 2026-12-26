import { describe, expect, it } from 'vitest'
import { equipFor, nextPlot, putDown } from '../equip'

const NOW = new Date('2026-12-26T18:00:00Z')
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000)
type Row = Record<string, any>

/** The few where-shapes equip.ts uses, over plain rows. */
const ok = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([k, v]) =>
  k === 'OR' ? (v as Row[]).some(w => ok(row, w))
    : v && typeof v === 'object' && !(v instanceof Date) ? ('in' in v ? v.in.includes(row[k]) : row[k] >= v.gte)
      : (row[k] ?? null) === v)
const table = (rows: Row[]) => ({
  findMany: async ({ where, orderBy }: Row) => {
    const [[key, dir]] = Object.entries(orderBy ?? { id: 'asc' }) as [string, string][]
    return rows.filter(r => ok(r, where)).sort((a, b) => (a[key] < b[key] ? -1 : 1) * (dir === 'desc' ? -1 : 1))
  },
  findUnique: async ({ where }: Row) => rows.find(r => ok(r, where)) ?? null,
})
function field(o: { claims: Row[]; tickets: Record<string, string>; edges?: [string, string, string][] }) {
  return {
    workLoopClaim: table(o.claims.map((c, i) => ({ id: `c${i}`, actor: 'me', lane: 'claude', status: 'released', claimedAt: ago(10 + i), ...c }))),
    workLoopReceipt: table(o.claims.flatMap((c, i) => (c.exit ? [{ claimId: `c${i}`, kind: 'release', evidence: { exit: c.exit } }] : []))),
    workTicket: table(Object.entries(o.tickets).map(([id, state]) => ({ id, title: `Plot ${id}`, state, lane: 'claude', claimedBy: null }))),
    boardEdge: table((o.edges ?? []).map(([fromNode, toNode, kind], i) => ({ id: i, board: 'council', fromNode, toNode, kind, createdAt: i }))),
  } as never
}
const t = (id: string) => `ticket:${id}`

describe('the plot beside a chat\'s own work', () => {
  it('hands back a dropped tool first', async () => {
    const db = field({ claims: [{ ticketId: 'a', status: 'active' }], tickets: { a: 'ready', b: 'ready' }, edges: [[t('a'), t('b'), 'cites']] })
    expect(await equipFor(db, 'me', NOW)).toMatchObject({ last: { ticketId: 'a', how: 'dropped' }, next: { ticketId: 'a', call: { tool: 'work_begin', args: { ticketId: 'a', by: 'me' } } } })
  })

  it('offers what one record names beside it, in the order it names them, and skips what is closed or waiting', async () => {
    const db = field({ claims: [{ ticketId: 'a', status: 'completed' }], tickets: { a: 'done', b: 'done', c: 'ready', d: 'ready', gate: 'ready' }, edges: [
      ['record:run', t('b'), 'cites'], ['record:run', t('c'), 'cites'], ['record:run', t('d'), 'cites'], ['record:run', t('a'), 'cites'], [t('gate'), t('c'), 'blocks']] })
    expect((await nextPlot(db, 'me', undefined, NOW))?.ticketId).toBe('d')
  })

  it('does not hand out a ticket through a record that names a crowd', async () => {
    const many = 'bcdefghij'.split('')
    const db = field({ claims: [{ ticketId: 'a' }], tickets: Object.fromEntries([['a', 'ready'], ...many.map(x => [x, 'ready'])]),
      edges: [['record:map', t('a'), 'cites'], ...many.map(x => ['record:map', t(x), 'cites'] as [string, string, string])] })
    expect(await nextPlot(db, 'me', undefined, NOW)).toBeNull()
  })

  it('leaves a ticket down until what it waited on is finished', async () => {
    const make = (gate: string) => field({ claims: [{ ticketId: 'a', exit: 'next-move' }], tickets: { a: 'ready', g: gate }, edges: [[t('g'), t('a'), 'blocks']] })
    expect((await nextPlot(make('claimed'), 'me', undefined, NOW))).toBeNull()
    expect((await nextPlot(make('done'), 'me', undefined, NOW))?.ticketId).toBe('a')
  })

  it('says nothing for a chat that worked nothing in the last day', async () => {
    expect(await equipFor(field({ claims: [{ ticketId: 'a', claimedAt: ago(60 * 25) }], tickets: { a: 'ready' } }), 'me', NOW)).toBeNull()
  })
})

describe('putting a tool down', () => {
  const now = Date.now()
  const db = field({ claims: [{ ticketId: 'a', status: 'active', claimedAt: new Date(now) }], tickets: { a: 'claimed', b: 'ready' }, edges: [[t('a'), t('b'), 'cites']] })
  const alone = field({ claims: [{ ticketId: 'a', status: 'active', claimedAt: new Date(now) }], tickets: { a: 'claimed' } })
  const ask = (over: Row, on = db) => putDown(on, { exit: undefined, reason: undefined, waits: [], claimId: 'c0', ...over })

  it('refuses a release with no exit and names all three', async () => {
    const r = await ask({ reason: 'done for now' })
    expect(r.ok).toBe(false)
    for (const exit of ['no-energy', 'next-move', 'no-plots']) expect((r as { error: string }).error).toContain(exit)
  })

  it('takes each exit only with what makes it true', async () => {
    expect((await ask({ exit: 'no-energy' })).ok).toBe(false)
    expect((await ask({ exit: 'no-energy', reason: 'usage limit' })).ok).toBe(true)
    expect((await ask({ exit: 'next-move' })).ok).toBe(false)
    expect((await ask({ exit: 'next-move', waits: ['row:x'] })).ok).toBe(true)
    expect(await ask({ exit: 'no-plots' })).toMatchObject({ ok: false, error: expect.stringContaining('there is a plot: b') })
    expect((await ask({ exit: 'no-plots' }, alone)).ok).toBe(true)
  })
})
