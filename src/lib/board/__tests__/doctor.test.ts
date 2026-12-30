import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const links: string[][] = []
const filed: { sourceKey: string; title: string; lane?: string }[] = []
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/work/waits-on', () => ({ linkBlockers: async (_: unknown, id: string, nodes: string[]) => { links.push([id, ...nodes]) } }))
vi.mock('@/lib/work/queue', () => ({ pushTicket: async (_: unknown, d: { sourceKey: string; title: string }) => { filed.push(d); return { created: true, ticket: { id: 'new1' } } } }))
const retired: string[] = []
vi.mock('../edges-write', () => ({
  droppedBlocks: async () => [{ id: 'e9', fromNode: 'record:r1', toNode: 'ticket:gone' }],
  retireBlocks: async (_: unknown, es: { id: string }[]) => { retired.push(...es.map(e => e.id)) },
}))
vi.mock('../bottlenecks-db', () => ({ recordDocs: async () => new Map([
  // No status at all, as most receipts have none: it still blocks.
  ['record:r1', { links: [{ to: 'ticket:h1', kind: 'blocks', closes: 'the probe passes', closedBy: 'none-yet' }] }],
  ['record:receipt', { links: [{ to: 'ticket:h1', kind: 'blocks' }] }],
  ['record:moot', { links: [{ to: 'ticket:d1', kind: 'blocks' }, { to: 'record:other', kind: 'blocks' }] }],
]) }))
const asked: string[][] = []
vi.mock('../mcp-reads', () => ({ readAnswers: async (ids: string[]) => { asked.push(ids); return ids.map(id => id === 'said-no'
  ? { id, state: 'answered', choice: 'not-yet', label: 'Not yet. I will say what is wrong.' } : { id, state: 'open' }) } }))
import { diagnose, holdGroup, SHOWN_PER_KIND } from '../doctor'
import { DOMAINS, STEWARD } from '../stewards'

const goal = { contract: { goal: 'g1' } }
const t = (id: string, state: string, basis: object = goal, result = '') => ({ id, title: id, state, lane: 'claude', basis, result, sourceKey: id })
// Mirror only the database projection, not the doctor's fault logic.
const project = (rows: ReturnType<typeof t>[]) => async (sql: { strings: string[] }) => {
  const query = sql.strings.join(' ')
  if (query.includes('hasLeftovers')) return rows.filter(t => t.state === 'done').map(t => ({ id: t.id, title: t.title, hasLeftovers: t.result.includes('Left over: ') }))
  return rows.filter(t => t.state !== 'done').map(t => {
    const b = t.basis as Record<string, unknown>
    return { id: t.id, title: t.title, state: t.state, createdAt: new Date(0), blockedOn: b.blockedOn,
      waitsOn: (b.waits as { on?: unknown } | undefined)?.on, hasWaits: !!b.waits, hasHold: !!b.hold,
      hasReleases: Array.isArray(b.releases) && b.releases.length > 0, resultStart: t.result.slice(0, 40), contract: b.contract }
  })
}
const rows = [t('h1', 'held'), t('h2', 'held', { ...goal, blockedOn: ['d1'] }), t('d1', 'done'), t('ok', 'done', goal, 'x\nLeft over: none (all live)')]
const db = {
  $queryRaw: project(rows),
  boardEdge: { findMany: async () => [{ fromNode: 'record:r1', toNode: 'ticket:h1' }, { fromNode: 'record:receipt', toNode: 'ticket:h1' },
    { fromNode: 'record:moot', toNode: 'ticket:d1' }, { fromNode: 'record:moot', toNode: 'record:other' }] },
  workTicket: { findMany: async ({ where }: { where: { state?: unknown; id?: { in: string[] }; sourceKey?: unknown } }) =>
    where.sourceKey ? [] : where.id ? rows.filter(r => where.id!.in.includes(r.id))
      : rows.filter(r => (where.state === 'done' ? r.state === 'done' : r.state !== 'done')) },
} as never

describe('graph_doctor', () => {
  it('names each fault and writes nothing without fix', async () => {
    const r = await diagnose(db)
    expect(r.counts).toEqual({ 'blocks-link-dropped': 1, 'closed-without-leftovers': 1, 'hold-link-missing': 1, 'blocker-without-ticket': 2 })
    expect([links.length, filed.length, retired.length, r.repaired]).toEqual([0, 0, 0, 0])
  })

  it('with fix, repairs only what has one answer', async () => {
    const r = await diagnose(db, { fix: true })
    expect(links).toEqual([['h2', 'ticket:d1']])
    expect(filed.map(f => f.title)).toEqual(['Close the blocker r1'])
    expect(retired).toEqual(['e9'])
    expect(r.repaired).toBe(3)
  })

  it('with fix, restores the link a hold names in waits.on and lost', async () => {
    const lost = { $queryRaw: project([t('h3', 'held', { ...goal, waits: { on: ['row:go-ground-look-3'] } })]), boardEdge: { findMany: async () => [{ fromNode: 'row:old-look', toNode: 'ticket:h3' }] }, workTicket: { findMany: async ({ where }: { where: { state?: unknown; id?: unknown } }) =>
      where.id || where.state === 'done' ? [] : [t('h3', 'held', { ...goal, waits: { on: ['row:go-ground-look-3'] } })] } } as never
    links.length = 0
    const r = await diagnose(lost, { fix: true })
    expect(links).toEqual([['h3', 'row:go-ground-look-3']])
    expect(r.faults.find(f => f.kind === 'hold-link-missing')?.detail).toBe('waits on row:go-ground-look-3 with no blocks link')
  })

  it('gives every fault one steward, and every face something to keep', async () => {
    expect(new Set(Object.values(STEWARD))).toEqual(new Set(Object.keys(DOMAINS)))
    const r = await diagnose(db, { fix: true })
    expect(r.faults.every(f => f.steward === STEWARD[f.kind])).toBe(true)
    const own = Object.fromEntries(r.stewards.map(s => [s.face, [s.open, s.repaired]]))
    expect(own).toEqual({ shaman: [0, 0], challenger: [0, 0], regent: [1, 0], architect: [1, 3], diplomat: [0, 0], sage: [0, 0] })
  })

  it('reads the open cards: one that reaches no work, and one about finished work', async () => {
    const edges = [
      { fromNode: 'row:asks-done', toNode: 'ticket:d1', kind: 'blocks' }, { fromNode: 'row:asks-open', toNode: 'ticket:h1', kind: 'blocks' },
      { fromNode: 'row:chain', toNode: 'row:older', kind: 'supersedes' },
      { fromNode: 'record:move-log', toNode: 'row:alone', kind: 'cites' },
    ]
    const cardDb = { ...(db as object), boardEdge: { findMany: async ({ where }: { where: { kind?: string } }) => (where.kind ? [] : edges) } } as never
    const r = await diagnose(cardDb, { cards: ['asks-done', 'asks-open', 'chain', 'alone'] })
    expect(r.faults.filter(f => f.node.startsWith('row:')).map(f => [f.node, f.kind, f.steward, f.detail])).toEqual([
      ['row:asks-done', 'card-for-finished-work', 'shaman', 'it blocks ticket:d1, already finished'],
      ['row:alone', 'card-without-link', 'diplomat', 'it links to nothing'],
      ['row:chain', 'card-without-link', 'diplomat', 'it links only to other cards'],
    ])
  })

  it('lists a few of each kind, so a flood of one never hides another', async () => {
    const many = Array.from({ length: 40 }, (_, i) => t(`r${i}`, 'ready', {}))
    const flood = { $queryRaw: project([t('d1', 'done'), ...many, t('h9', 'held')]), boardEdge: { findMany: async () => [] }, workTicket: { findMany: async ({ where }: { where: { state?: unknown } }) =>
      where.state === 'done' ? [t('d1', 'done')] : [...many, t('h9', 'held')] } } as never
    const r = await diagnose(flood)
    expect(r.counts['ready-without-goal']).toBe(40)
    expect(r.faults.filter(f => f.kind === 'ready-without-goal')).toHaveLength(SHOWN_PER_KIND)
    expect(r.faults.map(f => f.kind)).toEqual(expect.arrayContaining(['hold-unexplained', 'closed-without-leftovers']))
    expect(r.more).toBe(25)
  })

  // 2026-12-30: a ticket stayed held on orientation-quest-walk-q-4 three days after he answered it, and nothing said so.
  it('says a hold is over when the question it waits on was answered, and only when asked to read answers', async () => {
    const held = [t('n1', 'held', { ...goal, waits: { on: ['row:said-no'] } }), t('n2', 'held', { ...goal, waits: { on: ['row:still-open'] } }),
      t('n3', 'held', { ...goal, waits: { on: ['row:said-no', 'row:still-open'] } })]
    const edges = [['said-no', 'n1'], ['still-open', 'n2'], ['said-no', 'n3'], ['still-open', 'n3']].map(([r, id]) => ({ fromNode: `row:${r}`, toNode: `ticket:${id}` }))
    const store = { $queryRaw: project(held), boardEdge: { findMany: async () => edges }, workTicket: { findMany: async () => [] } } as never
    const gone = (r: Awaited<ReturnType<typeof diagnose>>) => r.faults.filter(f => f.kind === 'blocker-gone').map(f => [f.node, f.detail])
    asked.length = 0
    expect(gone(await diagnose(store))).toEqual([])
    expect(asked).toEqual([])
    expect(gone(await diagnose(store, { answers: true }))).toEqual([
      ['ticket:n1', 'row:said-no is answered ("Not yet. I will say what is wrong.") and the ticket is still held']])
    expect(asked).toEqual([['said-no', 'still-open']])
  })

  it('counts the holds that name no cause by how they came to be held', async () => {
    const held = [t('g1', 'held', goal, 'auto-held: claimed 3 times'), t('g2', 'held', goal, 'admission-hold: no eligible lane'),
      t('g3', 'held', goal, 'needs a phone'), t('g4', 'held'), t('g5', 'held'), t('g6', 'held', { ...goal, waits: { holdReason: 'owner-choice' } })]
    const store = { $queryRaw: project(held), boardEdge: { findMany: async () => [] }, workTicket: { findMany: async () => [] } } as never
    const r = await diagnose(store)
    expect(r.unexplained).toEqual({ 'claimed-too-often': 1, 'no-lane-lit': 1, 'worker-note': 1, 'nothing-written': 2 })
    expect(r.counts['hold-unexplained']).toBe(5)
    expect(holdGroup('  ')).toBe('nothing-written')
  })
})
