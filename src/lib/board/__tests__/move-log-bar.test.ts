import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LOG_MOVE_BAR_PROPERTY, withMoveBarTools } from '@/lib/mcp/move-bar-tools'
import type { Principal } from '@/lib/mcp/council-route-core-a'

// NPG-14: a move that made a BAR points at it. log_move with `bar` writes the move record citing the BAR, and the
// graph gets bar:<id> minted vibeulon:<id>, so graph_neighbors on the move record walks to the BAR and on to the
// colorless vibeulon. A move with no `bar` writes no such edge.

vi.mock('server-only', () => ({}))

type Row = Record<string, any>

const { state, fakeDb } = vi.hoisted(() => {
  const state = {
  saves: [] as Row[],
  edges: [] as Row[],
  tickets: new Map<string, Row>(),
  bars: new Map<string, Row>(),
  vibulons: [] as Row[],
  edgeSeq: 0,
  saveSeq: 0,
}

  function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (v === undefined) return true
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (Array.isArray(v.in)) return v.in.includes(row[k])
      return true
    }
    return row[k] === v
  })
}

const fakeDb = {
  workTicket: {
    findUnique: async ({ where }: Row) => state.tickets.get(where.id) ?? null,
    findMany: async () => [],
  },
  customBar: {
    findUnique: async ({ where }: Row) => state.bars.get(where.id) ?? null,
  },
  vibulon: {
    findFirst: async ({ where }: Row) => state.vibulons.find((v) => matches(v, where)) ?? null,
  },
  boardSave: {
    findFirst: async ({ where }: Row) => state.saves.filter((s) => matches(s, where)).at(-1) ?? null,
    create: async ({ data }: Row) => {
      const row = { id: `save-${++state.saveSeq}`, receivedAt: new Date(), ...data }
      state.saves.push(row)
      return row
    },
  },
  boardDocHead: {
    findFirst: async ({ where }: Row) => {
      const found = state.saves.find((s) => s.board === where.board && s.collection === where.collection && s.docId === where.docId)
      return found ? { docId: found.docId } : null
    },
    findMany: async ({ where }: Row) => {
      const ids: string[] = Array.isArray(where?.docId?.in) ? where.docId.in : []
      const found = new Set(state.saves.filter((s) => s.board === where.board && s.collection === where.collection && ids.includes(s.docId)).map((s) => s.docId))
      return [...found].map((docId) => ({ docId }))
    },
  },
  boardEdge: {
    upsert: async ({ where, create, update }: Row) => {
      const key = where.board_fromNode_toNode_kind
      const existing = state.edges.find((e) => e.board === key.board && e.fromNode === key.fromNode && e.toNode === key.toNode && e.kind === key.kind)
      if (existing) {
        Object.assign(existing, update)
        return existing
      }
      const row = { id: `edge-${++state.edgeSeq}`, createdAt: new Date(Date.now() + state.edgeSeq), retiredAt: null, ...create }
      state.edges.push(row)
      return row
    },
    findMany: async ({ where }: Row) => state.edges
      .filter((e) => matches(e, where))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    updateMany: async ({ where, data }: Row) => {
      const hit = state.edges.filter((e) => matches(e, where))
      hit.forEach((e) => Object.assign(e, data))
      return { count: hit.length }
    },
  },
}

  return { state, fakeDb }
})

vi.mock('@/lib/db', () => ({ db: fakeDb }))

// These tests read the move rules. The named-worker gate is read in named-worker-gate.test.ts; here every move is signed
// by a worker holding the claim unless a test says otherwise.
const signing = vi.hoisted(() => ({ signed: true }))
vi.mock('@/lib/work/worker', async (orig) => ({
  ...(await orig<object>()),
  signatureByName: async () => (signing.signed ? { worker: { id: 'p-surveyor', name: 'Surveyor' }, lane: 'claude', summoner: 'Wendell', claimId: 'c-test' } : null),
}))

import { barMintedEdge, edgesOfRecord, EDGE_KINDS } from '../edges'
import { buildMoveLog } from '../move-log'
import { neighbours } from '../edges-db'
import { logMoveTool } from '@/lib/mcp/council-route-core-b'
import { POST } from '@/app/api/mcp/route'

const WHO: Principal = { via: 'council-token' }
const TICKET = 'cmxticketnpg14'
const BAR = 'cmxbarcreated01'
const VIB = 'cmxvibeulonnpg14'
const AT = '2026-12-20T12:00:00.000Z'

function parse(result: { content: Array<{ type: string; text?: string }>; isError: boolean }): Row {
  const first = result.content[0]
  return JSON.parse(first.text ?? '{}')
}

beforeEach(() => {
  state.saves.length = 0
  state.edges.length = 0
  state.vibulons.length = 0
  state.edgeSeq = 0
  state.saveSeq = 0
  state.tickets.clear()
  state.bars.clear()
  state.tickets.set(TICKET, { id: TICKET, title: 'NPG-14' })
  state.bars.set(BAR, { id: BAR, title: 'Wake Up: NPG-14' })
  state.vibulons.push({ id: VIB, originSource: 'custom_bar', originId: BAR, energy: null, createdAt: new Date(AT) })
})

describe('log_move bar provenance (NPG-14)', () => {
  it('cites the BAR the move made and links the BAR to its colorless vibeulon, so graph_neighbors walks to both', async () => {
    const res = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'Read the ticket and made the BAR.', agent: 'freebuff/npg-14', bar: BAR, cites: [TICKET], dry: false }, WHO)
    expect(res.isError).toBe(false)
    const answer = parse(res)
    expect(answer.bar).toBe(BAR)
    expect(answer.vibeulon).toBe(VIB)
    expect(answer.barEdge).toEqual({ from: `bar:${BAR}`, to: `vibeulon:${VIB}`, kind: 'minted' })

    const save = state.saves.find((s) => s.docId === answer.docId)!
    expect(save).toBeTruthy()
    expect(save.data.links).toEqual([
      { to: `ticket:${TICKET}`, kind: 'cites' },
      { to: `bar:${BAR}`, kind: 'cites' },
    ])
    expect(save.data.provenance.bar).toBe(BAR)
    expect(save.data.body).toContain(`The move made BAR \`${BAR}\`.`)

    // graph_neighbors on the move record walks to the BAR, and from the BAR on to its colorless vibeulon.
    const fromMove = await neighbours(`record:${answer.docId}`, { direction: 'out' }, fakeDb as never)
    expect(fromMove).toEqual(expect.arrayContaining([
      expect.objectContaining({ node: `bar:${BAR}`, kind: 'cites', direction: 'out' }),
    ]))
    const barNode = fromMove.find((l) => l.node === `bar:${BAR}`)!.node
    const fromBar = await neighbours(barNode, { direction: 'both' }, fakeDb as never)
    expect(fromBar).toEqual(expect.arrayContaining([
      expect.objectContaining({ node: `vibeulon:${VIB}`, kind: 'minted', direction: 'out' }),
      expect.objectContaining({ node: `record:${answer.docId}`, kind: 'cites', direction: 'in' }),
    ]))
    // The kind filter accepts the new edge kind.
    const onlyMinted = await neighbours(barNode, { direction: 'out', kind: 'minted' }, fakeDb as never)
    expect(onlyMinted).toHaveLength(1)
    expect(onlyMinted[0]).toEqual(expect.objectContaining({ node: `vibeulon:${VIB}`, kind: 'minted' }))
  })

  it('writes no BAR edge and no minted edge when the move carries no bar', async () => {
    const res = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'Read the ticket.', agent: 'freebuff/npg-14', cites: [TICKET], dry: false }, WHO)
    expect(res.isError).toBe(false)
    const answer = parse(res)
    expect(answer.bar).toBeUndefined()
    expect(answer.barEdge).toBeUndefined()

    const save = state.saves.find((s) => s.docId === answer.docId)!
    expect(save.data.links).toEqual([{ to: `ticket:${TICKET}`, kind: 'cites' }])
    expect(save.data.provenance.bar).toBeUndefined()

    const fromMove = await neighbours(`record:${answer.docId}`, { direction: 'both' }, fakeDb as never)
    expect(fromMove.some((l) => l.node.startsWith('bar:'))).toBe(false)
    expect(state.edges.some((e) => e.fromNode.startsWith('bar:') || e.toNode.startsWith('bar:'))).toBe(false)
    expect(state.edges.some((e) => e.kind === 'minted')).toBe(false)
  })

  it('still cites the BAR when the BAR has no colorless vibeulon, and writes no minted edge', async () => {
    state.vibulons.length = 0
    const res = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'Opened the options.', bar: BAR, cites: [TICKET], dry: false }, WHO)
    expect(res.isError).toBe(false)
    const answer = parse(res)
    expect(answer.bar).toBe(BAR)
    expect(answer.vibeulon).toBeUndefined()
    expect(answer.barEdge).toBeUndefined()
    const fromMove = await neighbours(`record:${answer.docId}`, { direction: 'out' }, fakeDb as never)
    expect(fromMove).toEqual(expect.arrayContaining([
      expect.objectContaining({ node: `bar:${BAR}`, kind: 'cites' }),
    ]))
    expect(state.edges.some((e) => e.kind === 'minted')).toBe(false)
  })

  it('refuses an unknown BAR and writes nothing', async () => {
    const res = await logMoveTool({ ticket: TICKET, move: 'cleanUp', result: 'Cleared a block.', bar: 'cmxmissingbar', dry: false }, WHO)
    expect(res.isError).toBe(true)
    const first = res.content[0] as { text?: string }
    expect(first.text).toContain('is not a BAR the store holds')
    expect(state.saves).toHaveLength(0)
    expect(state.edges).toHaveLength(0)
  })

  it('the route surfaces a cite error for an unresolved Wake Up cite and writes nothing', async () => {
    process.env.COUNCIL_MENU_TOKEN = 'test-council-key'
    const origin = 'http://localhost:3000'
    const res = await POST({
      url: `${origin}/api/mcp`,
      nextUrl: new URL(`${origin}/api/mcp`),
      headers: new Headers({ authorization: 'Bearer test-council-key', host: 'localhost:3000' }),
      json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'log_move', arguments: {
        ticket: TICKET, move: 'wakeUp', result: 'Cited a missing record.', agent: 'freebuff/npg-15',
        cites: ['record:missing-record-001'], dry: false,
      } } }),
    } as never)
    const body = await res.json()
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('does not resolve to a node the board holds')
    expect(state.saves).toHaveLength(0)
    expect(state.edges).toHaveLength(0)
  })

  it('dry run reports the BAR and its vibeulon and writes nothing', async () => {
    const res = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'Built the test.', bar: BAR, cites: [TICKET] }, WHO)
    expect(res.isError).toBe(false)
    const answer = parse(res)
    expect(answer.dry).toBe(true)
    expect(answer.bar).toBe(BAR)
    expect(answer.vibeulon).toBe(VIB)
    expect(state.saves).toHaveLength(0)
    expect(state.edges).toHaveLength(0)
  })
})

describe('move-log bar argument and edge kind', () => {
  it('adds the BAR link and provenance, and accepts an id with the bar: prefix', () => {
    const r = buildMoveLog({ ticket: 'cmx1', move: 'wakeUp', result: 'Made the BAR.', bar: `bar:${BAR}`, at: AT })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bar).toBe(BAR)
    expect(r.data.links).toEqual([{ to: 'ticket:cmx1', kind: 'cites' }, { to: `bar:${BAR}`, kind: 'cites' }])
    expect((r.data.provenance as Row).bar).toBe(BAR)
  })

  it('refuses a malformed bar id and keeps the move without bar unchanged', () => {
    const bad = buildMoveLog({ ticket: 'cmx1', move: 'wakeUp', result: 'x', bar: 'not a bar id', at: AT })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors.join(' ')).toContain('bar is the id of the BAR')
    const plain = buildMoveLog({ ticket: 'cmx1', move: 'wakeUp', result: 'x', at: AT })
    expect(plain.ok).toBe(true)
    if (!plain.ok) return
    expect(plain.bar).toBeNull()
    expect(plain.data.links).toEqual([{ to: 'ticket:cmx1', kind: 'cites' }])
  })

  it('derives the move-to-BAR cite from the record links and the BAR-to-vibeulon minted edge', () => {
    const built = buildMoveLog({ ticket: 'cmx1', move: 'wakeUp', result: 'Made the BAR.', bar: BAR, at: AT })
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const edges = edgesOfRecord(built.docId, built.data)
    expect(edges).toEqual(expect.arrayContaining([
      { from: `record:${built.docId}`, to: `bar:${BAR}`, kind: 'cites' },
      { from: `record:${built.docId}`, to: 'ticket:cmx1', kind: 'cites' },
    ]))
    expect(EDGE_KINDS).toContain('minted')
    expect(barMintedEdge(BAR, VIB)).toEqual({ from: `bar:${BAR}`, to: `vibeulon:${VIB}`, kind: 'minted' })
  })
})

describe('withMoveBarTools', () => {
  it('adds bar to log_move and the minted edge kind to graph_neighbors without touching other tools', () => {
    const tools = [
      { name: 'log_move', description: 'old', inputSchema: { properties: { ticket: { type: 'string' } } } },
      { name: 'graph_neighbors', description: 'Kinds: cites, minted_by (vibeulon to the BAR that minted it), bought.' },
      { name: 'read_rows', description: 'other' },
    ]
    const out = withMoveBarTools(tools)
    // NPG-15 adds the move-record fields beside bar, and next_move at the end of the list.
    expect(out[0].inputSchema?.properties).toMatchObject({ ticket: { type: 'string' }, bar: LOG_MOVE_BAR_PROPERTY })
    expect(Object.keys(out[0].inputSchema?.properties ?? {})).toEqual(expect.arrayContaining(['cites', 'unpacking', 'rolls', 'block', 'builds', 'shows', 'skipped']))
    expect(out.map(t => t.name)).toEqual(['log_move', 'graph_neighbors', 'read_rows', 'next_move', 'reconcile_terminal_attribution'])
    expect(out[1].description).toContain('minted_by (vibeulon to the BAR that minted it), minted (BAR to the colorless vibeulon it minted), bought.')
    expect(out[2]).toBe(tools[2])
    expect(withMoveBarTools(out)[0].inputSchema?.properties).toEqual(out[0].inputSchema?.properties)
    expect(withMoveBarTools(out)[1].description).toBe(out[1].description)
  })
})
