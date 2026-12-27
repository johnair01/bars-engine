import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))

import { allTools, boardTools } from '@/lib/mcp/tool-catalog'
import { grownLines, LINES, PERSONS_OWN, placeOf, readGrownLines, SHED, STARTING_TOOLS } from '../lines'

describe('where each tool sits', () => {
  it('places every board tool, so a new one is placed on purpose', () => {
    expect(boardTools().map(t => t.name).filter(n => placeOf(n).at === 'unplaced')).toEqual([])
  })
  it('names only real tools, each in one place', () => {
    const real = new Set(allTools().map(t => t.name))
    const named = [...Object.values(SHED).flat(), ...STARTING_TOOLS, ...PERSONS_OWN]
    expect(named.filter(n => !real.has(n))).toEqual([])
    expect(new Set(named).size).toBe(named.length)
  })
  it('says shed, start, person or unplaced', () => {
    expect(placeOf('compose_sprite')).toEqual({ at: 'shed', line: 'creative' })
    expect(placeOf('read_ticket')).toEqual({ at: 'start' })
    expect(placeOf('award_vibeulon')).toEqual({ at: 'person' })
    for (const n of ['no_such_tool', 'constructor']) expect(placeOf(n)).toEqual({ at: 'unplaced' })
  })
  it('keeps the fifteen lines', () => { expect(new Set(LINES).size).toBe(15) })
})

describe('the lines a set of Grow Ups grew', () => {
  it('opens a line once, keeps what grew it and when it began, and ignores what is not a shed tool', () => {
    expect(grownLines([
      { docId: 'b', at: '2026-12-28', builds: ['tool:put_picture', 'tool:post_ticket'] },
      { docId: 'a', at: '2026-12-27', builds: ['tool:compose_sprite', 'compose_sprite', 'tool:read_ticket', 'src/x.ts'] },
    ])).toEqual([
      { line: 'strategic', tools: ['post_ticket'], records: ['b'], since: '2026-12-28' },
      { line: 'creative', tools: ['compose_sprite', 'put_picture'], records: ['a', 'b'], since: '2026-12-27' },
    ])
  })
})

describe('reading a worker\'s lines from the board', () => {
  const GROW = 'move-t1-growup-2026-12-27-aa'
  const grow = (over: Record<string, unknown> = {}) => ({ provenance: { move: 'growUp', at: '2026-12-27', bar: 'bar1', worker: { id: 'p1', name: 'Tiller' },
    record: { builds: ['tool:compose_sprite'] }, ...over } })
  const award = (reporter: string, source = 'reported', vibeulons: unknown[] = [{ id: 'v1' }]) => ({ provenance: {
    charge: { vector: 'joy:neutral->joy:satisfied', source, reporter: { kind: reporter, id: 'x' }, at: '2026-12-27T00:00:00Z', shift: { satisfaction: [0, 3] } }, vibeulons } })
  type World = { move?: unknown; award?: unknown; to?: string; energy?: unknown }
  const db = (w: World) => {
    const docs: Record<string, unknown> = { [GROW]: w.move ?? grow(), ...(w.award ? { 'award-1': w.award } : {}) }
    return {
      workLoopClaim: { findMany: async ({ where }: any) => where.playerId === 'p1' ? [{ ticketId: 'T1' }] : [] },
      boardDocHead: { findMany: async ({ where }: any) => Object.keys(docs).filter(d => where.OR ? where.OR.some((o: any) => d.startsWith(o.docId.startsWith)) : where.docId.in.includes(d)).map(d => ({ docId: d, saveId: d })) },
      boardSave: { findMany: async ({ where }: any) => where.id.in.map((id: string) => ({ id, data: docs[id] })) },
      boardEdge: { findMany: async ({ where }: any) => [{ fromNode: 'record:award-1', toNode: w.to ?? `record:${GROW}` }].filter(e => w.award && where.toNode.in.includes(e.toNode)) },
      vibulon: { findMany: async () => [{ originId: 'bar1', energy: w.energy ?? null }] },
    } as never
  }
  const lines = async (w: World, who = 'p1') => (await readGrownLines(db(w), who)).map(l => l.line)

  it('counts a charge a person gave the move, or its BAR, or the BAR\'s own vibeulon', async () => {
    expect(await lines({ award: award('player') })).toEqual(['creative'])
    expect(await lines({ award: award('player'), to: 'bar:bar1' })).toEqual(['creative'])
    expect(await lines({ energy: { move: 'wood', feel: 'joy' } })).toEqual(['creative'])
  })
  it('counts nothing uncharged, simulated, charged by an agent, given no vibeulon or given to the whole ticket', async () => {
    expect(await lines({})).toEqual([])
    expect(await lines({ award: award('agent', 'simulated') })).toEqual([])
    expect(await lines({ award: award('agent') })).toEqual([])
    expect(await lines({ award: award('player', 'reported', []) })).toEqual([])
    expect(await lines({ award: award('player'), to: 'ticket:T1' })).toEqual([])
  })
  it('counts nothing signed by another worker, unsigned, or by a worker with no ticket', async () => {
    expect(await lines({ award: award('player'), move: grow({ worker: { id: 'p2' } }) })).toEqual([])
    expect(await lines({ award: award('player'), move: grow({ worker: undefined }) })).toEqual([])
    expect(await lines({ award: award('player') }, 'p2')).toEqual([])
  })
})
