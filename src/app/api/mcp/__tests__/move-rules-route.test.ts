import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * NPG-15 at the MCP handlers: log_move and create_custom_bar refuse a move out of order before anything is written, dry
 * or live (packet cases 17 and 18), and next_move answers wakeUp on an empty ledger and closed after a Show Up. The
 * ledger is read back from the move records log_move itself writes.
 */
vi.mock('server-only', () => ({}))

type Row = Record<string, any>

const { state, fakeDb } = vi.hoisted(() => {
  const state = {
    saves: [] as Row[], heads: [] as Row[], edges: [] as Row[], bars: [] as Row[], vibulons: [] as Row[],
    receipts: [] as Row[], nativeMoves: [] as Row[], claims: [] as Row[],
    tickets: new Map<string, Row>(), players: new Map<string, Row>(), seq: 0,
  }
  const now = () => new Date(Date.UTC(2026, 11, 20, 12, 0, state.seq))
  const fakeDb = {
    workLoopReceipt: { findFirst: async ({ where }: Row) => state.receipts.filter(r => r.ticketId === where.ticketId && where.kind.in.includes(r.kind)).at(-1) ?? null },
    workLoopMove: { findUnique: async ({ where }: Row) => state.nativeMoves.find(r => r.id === where.id) ?? null },
    workLoopClaim: { findUnique: async ({ where }: Row) => state.claims.find(r => r.id === where.id) ?? null },
    workTicket: { findUnique: async ({ where }: Row) => state.tickets.get(where.id) ?? null },
    player: { findUnique: async ({ where }: Row) => state.players.get(where.id) ?? null },
    customBar: {
      findUnique: async ({ where }: Row) => state.bars.find(b => b.id === where.id) ?? null,
      findFirst: async () => null,
      findMany: async () => [],
      create: async ({ data }: Row) => { const row = { id: `bar-${++state.seq}`, createdAt: now(), ...data }; state.bars.push(row); return row },
      update: async ({ where, data }: Row) => Object.assign(state.bars.find(b => b.id === where.id)!, data),
    },
    vibulon: {
      findFirst: async () => null,
      create: async ({ data }: Row) => { const row = { id: `vib-${++state.seq}`, ...data }; state.vibulons.push(row); return row },
    },
    boardSave: {
      findFirst: async ({ where }: Row) => state.saves.filter(s => s.docId === where.docId).at(-1) ?? null,
      findMany: async ({ where }: Row) => state.saves.filter(s => (where?.id?.in ?? []).includes(s.id)),
      create: async ({ data }: Row) => {
        const row = { id: `save-${++state.seq}`, receivedAt: now(), ...data }
        state.saves.push(row)
        const head = state.heads.find(h => h.docId === row.docId)
        if (head) Object.assign(head, { saveId: row.id, receivedAt: row.receivedAt })
        else state.heads.push({ board: row.board, collection: row.collection, docId: row.docId, saveId: row.id, receivedAt: row.receivedAt })
        return row
      },
    },
    boardDocHead: {
      findFirst: async ({ where }: Row) => state.heads.find(h => h.docId === where.docId) ?? null,
      findMany: async ({ where }: Row) => state.heads
        .filter(h => typeof where?.docId?.startsWith === 'string' ? h.docId.startsWith(where.docId.startsWith)
          : Array.isArray(where?.docId?.in) ? where.docId.in.includes(h.docId) : true)
        .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime()),
      upsert: async () => ({}),
    },
    boardEdge: {
      upsert: async ({ create }: Row) => { state.edges.push(create); return create },
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    $transaction: async (fn: any) => (typeof fn === 'function' ? fn(fakeDb) : Promise.all(fn)),
  }
  return { state, fakeDb }
})

vi.mock('@/lib/db', () => ({ db: fakeDb }))

import { logMoveTool } from '@/lib/mcp/council-route-core-b'
import { callCustomBarMcpTool } from '@/lib/mcp/custom-bars'
import { callLoopMcpTool } from '@/lib/mcp/loop-tools'
import type { Principal } from '@/lib/mcp/council-route-core-a'

const TICKET = 'cmxticketnpg15'
const WHO: Principal = { via: 'council-token' }
const SHA = '21beb1168315f999fe8f01557b7ca579de31cd052278869b0a15d2e93f816adb'
const roll = (faceId: string, grammar: string[]) => ({ die: 'd20', faceId, dieSha: SHA, method: 'mulberry32 seed 0', result: { grammar } })
const OPEN = {
  unpacking: {
    q1: { answer: 'One rule module.', sources: ['ticket:t'] }, q2: [{ feeling: 'Triumph', origin: 'rolled' }],
    q3: { answer: 'No order checked.', sources: ['file'] }, q4: [{ feeling: 'Despair', origin: 'rolled' }],
    q5: [{ feeling: 'Triumph', logic: 'a', simulated: true }, { feeling: 'Despair', logic: 'b', simulated: true }],
    q6: { answer: 'c', simulated: true },
  },
  rolls: [roll('aligned-action-001-07', ['Poignance', 'Bliss', 'Triumph']), roll('aligned-action-001-03', ['Poignance', 'Bliss', 'Triumph'])],
}
const text = (r: { content: unknown[] }) => ((r.content[0] as { text?: string }).text ?? '')
const next = async (frame?: string) => JSON.parse(text((await callLoopMcpTool('next_move', { ticket: TICKET, ...(frame ? { frame } : {}) }, WHO as never, fakeDb as never))!))
const SKIPS = { skipped: [{ move: 'cleanUp', reason: 'none' }, { move: 'growUp', reason: 'none' }] }
const moveSaves = () => state.saves.filter(s => s.docId.startsWith(`move-${TICKET}-`))

beforeEach(() => {
  for (const k of ['saves', 'heads', 'edges', 'bars', 'vibulons', 'receipts', 'nativeMoves', 'claims'] as const) state[k].length = 0
  state.seq = 0
  state.tickets.clear()
  state.tickets.set(TICKET, { id: TICKET, title: 'NPG-15', lane: 'claude-team' })
  state.players.set('p-person', { id: 'p-person', creatorType: 'human' })
})

describe('next_move', () => {
  it('answers wakeUp on an empty ledger, follows the logged moves, and returned after the frame\'s Show Up', async () => {
    expect(await next()).toMatchObject({ ticket: TICKET, frame: 'root', next: 'wakeUp', needs: ['cites'], frames: [] })
    expect((await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)).isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'openUp', frames: [{ frame: 'root', status: 'open', moves: ['wakeUp'] }] })
    expect((await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)).isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'cleanUp' })
    const show = await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'pr', shows: ['https://example.test/pr/1'], ...SKIPS, dry: false }, WHO)
    expect(show.isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'returned', frames: [{ frame: 'root', status: 'returned', moves: ['wakeUp', 'openUp', 'showUp'] }] })
  })

  it('opens a child frame after the root returns, nesting a BAR frame in its parent BAR\'s frame (NPG-15b)', async () => {
    state.bars.push({ id: 'barparent', parentId: null }, { id: 'barchild', parentId: 'barparent' })
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)
    await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'pr', shows: ['https://example.test/pr/1'], ...SKIPS, dry: false }, WHO)
    expect(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'more', cites: [TICKET], dry: false }, WHO))).toContain('this frame has returned')
    const child = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'follow-up', cites: ['bar:barparent'], frame: 'bar:barparent', dry: false }, WHO)
    expect(child.isError).toBe(false)
    const grandchild = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'deeper', cites: ['bar:barchild'], frame: 'bar:barchild', dry: false }, WHO)
    expect(grandchild.isError).toBe(false)
    const frames = (await next()).frames
    expect(frames).toEqual([
      { frame: 'root', parent: null, status: 'returned', moves: ['wakeUp', 'openUp', 'showUp'] },
      { frame: 'bar:barparent', parent: 'root', status: 'open', moves: ['wakeUp'] },
      { frame: 'bar:barchild', parent: 'bar:barparent', status: 'open', moves: ['wakeUp'] },
    ])
    expect(await next('bar:barchild')).toMatchObject({ frame: 'bar:barchild', next: 'openUp' })
  })

  it('refuses an unknown ticket', async () => {
    const r = await callLoopMcpTool('next_move', { ticket: 'cmxnotaticket' }, WHO as never, fakeDb as never)
    expect(r!.isError).toBe(true)
  })

  it('reads move records from before the rules into the composted legacy frame, leaving the store as it was (NPG-15b)', async () => {
    const old = { provenance: { source: 'log_move', move: 'showUp', ticket: TICKET, agent: 'zo' } }
    await fakeDb.boardSave.create({ data: { board: 'council', collection: 'records', docId: `move-${TICKET}-showup-2026-12-18-aaaaaaaaaa`, data: old } })
    expect(await next()).toMatchObject({ frame: 'root', next: 'wakeUp', frames: [{ frame: 'legacy', parent: 'root', status: 'composted', moves: ['showUp'] }] })
    expect((await next()).needs).toContain('cites includes "frame:legacy" (the composted moves)')
    expect(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO))).toContain('frame:legacy')
    expect(text(await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, frame: 'legacy', dry: false }, WHO))).toContain('takes no new move')
    expect((await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET, 'frame:legacy'], dry: false }, WHO)).isError).toBe(false)
    expect(state.saves[0].data).toEqual(old)
  })

  it('reads only records that name this ticket, not a ticket whose id begins with it', async () => {
    const other = { provenance: { source: 'log_move', move: 'showUp', ticket: `${TICKET}-b`, agent: 'zo' } }
    await fakeDb.boardSave.create({ data: { board: 'council', collection: 'records', docId: `move-${TICKET}-b-showup-2026-12-18-bbbbbbbbbb`, data: other } })
    expect(await next()).toMatchObject({ frame: 'root', next: 'wakeUp', frames: [] })
  })
})

describe('log_move refuses a move out of order (packet case 17)', () => {
  for (const dry of [true, false]) {
    it(`writes nothing for an out-of-order record (dry: ${dry})`, async () => {
      const r = await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'done', shows: ['https://example.test/pr/1'], dry }, WHO)
      expect(r.isError).toBe(true)
      expect(text(r)).toContain('nothing written')
      expect(text(r)).toContain('first move in a frame is a Wake Up')
      expect(moveSaves()).toHaveLength(0)
    })
  }

  it('refuses a Wake Up that cites nothing, and an agent Open Up whose charges are reported', async () => {
    expect(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', dry: false }, WHO))).toContain('cites')
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const reported = { ...OPEN, unpacking: { ...OPEN.unpacking, q2: [{ feeling: 'Triumph', origin: 'reported' }] } }
    const r = await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...reported, dry: false }, WHO)
    expect(text(r)).toContain("an agent's q2 is rolled, never reported")
    expect(moveSaves()).toHaveLength(1)
  })

  it('stores the accepted record on the log, and mints nothing from proposed vibeulons (case 16)', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const r = await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN,
      proposedVibeulons: [{ origin: 'rolled', channel: 'fire' }], dry: false }, WHO)
    expect(r.isError).toBe(false)
    const saved = moveSaves().at(-1)!
    expect(saved.data.provenance).toMatchObject({ rules: 'npg-15/1', record: { move: 'openUp', proposedVibeulons: [{ origin: 'rolled' }] } })
    expect(state.vibulons).toHaveLength(0)
  })
})

describe('create_custom_bar with a ticket keeps the move order (packet case 18)', () => {
  const PERSON = { via: 'oauth' as const, playerId: 'p-person', clientId: 'c', scope: 'council' }
  const bar = (extra: Row) => ({ title: 'A move', description: 'what it did', provenance: { source: 'test' }, ...extra })

  it('writes nothing for a move BAR out of order on its ticket', async () => {
    const r = await callCustomBarMcpTool('create_custom_bar', bar({ moveType: 'showUp', ticket: TICKET }), PERSON)
    expect(r!.isError).toBe(true)
    expect(text(r!)).toContain('nothing written')
    expect(state.bars).toHaveLength(0)
  })

  it('writes a move BAR in order on its ticket, and writes as before without a ticket', async () => {
    const inOrder = await callCustomBarMcpTool('create_custom_bar', bar({ moveType: 'wakeUp', ticket: TICKET }), PERSON)
    expect(inOrder!.isError).toBe(false)
    const noTicket = await callCustomBarMcpTool('create_custom_bar', bar({ moveType: 'showUp' }), PERSON)
    expect(noTicket!.isError).toBe(false)
    expect(state.bars).toHaveLength(2)
  })
})

describe('work-frame-cleanup-001: receipt projection', () => {
  const specimen = 'cmxq8fi9q06efkv9nb8r4hgtf'
  const receiptId = '6529fce0-8f3b-4e76-9ede-0dd8bc9fafc6'
  const seed = (ticket: string, binding?: Row) => {
    // Reproduction of the observed receipt shape; unobserved internal ids are fixture values.
    const evidence = { next: 'openUp', ...(binding ? { practiceWitness: binding } : {}) }
    state.claims.push({ id: 'fixture-claim', ticketId: ticket, sessionId: 'fixture-session' })
    state.nativeMoves.push({ id: 'fixture-move', claimId: 'fixture-claim', ticketId: ticket, move: 'wakeUp', status: 'done', evidence })
    state.receipts.push({ id: receiptId, ticketId: ticket, claimId: 'fixture-claim', sessionId: 'fixture-session', moveId: 'fixture-move', kind: 'move', tool: 'work_advance', evidence })
  }
  it('projects the historical specimen without advancing root or writing anything', async () => {
    state.tickets.set(specimen, { id: specimen, lane: 'chatgpt' })
    for (const n of [1, 2]) {
      const docId = `move-${specimen}-legacy-${n}`
      state.saves.push({ id: `legacy-save-${n}`, data: { provenance: { source: 'log_move', ticket: specimen, move: 'openUp' } } })
      state.heads.push({ docId, saveId: `legacy-save-${n}`, receivedAt: new Date(n) })
    }
    seed(specimen)
    const read = async () => JSON.parse(text((await callLoopMcpTool('next_move', { ticket: specimen }, WHO as never, fakeDb as never))!))
    const before = JSON.stringify(state)
    const first = await read()
    expect(first).toMatchObject({ next: 'wakeUp', frames: [{ frame: 'legacy', status: 'composted', moves: ['openUp', 'openUp'] }],
      workFrame: { status: 'unbound', reason: 'missing_practice_witness', receiptId, completedMove: 'wakeUp', nativeNextAtReceipt: 'openUp', authority: 'none' } })
    expect(await read()).toEqual(first)
    expect(JSON.stringify(state)).toEqual(before)
  })
  it('matches only an explicit accepted practice save, and never changes the legal practice offer', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const h = state.heads[0]
    seed(TICKET, { version: 1, policy: 'practice', intent: 'same-move', ticket: TICKET, frame: 'root', docId: h.docId, saveId: h.saveId })
    expect(await next()).toMatchObject({ next: 'openUp', workFrame: { status: 'matched', authority: 'none' } })
    expect(await next('bar:other')).toMatchObject({ workFrame: { status: 'unbound', reason: 'different_practice_frame' } })
    state.receipts[0].evidence.practiceWitness.saveId = 'stale-save'
    expect(await next()).toMatchObject({ next: 'openUp', workFrame: { status: 'contradictory', reason: 'practice_save_mismatch' } })
  })
  it('refuses a receipt with a foreign claim context without exposing a native next stage', async () => {
    seed(TICKET)
    state.claims[0].ticketId = 'other-ticket'
    expect(await next()).toMatchObject({ next: 'wakeUp', workFrame: { status: 'contradictory', reason: 'native_receipt_context', completedMove: null, nativeNextAtReceipt: null, authority: 'none' } })
  })
})
