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
    receipts: [] as Row[], nativeMoves: [] as Row[], claims: [] as Row[], witnesses: [] as Row[],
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
    vibulonMark: { createMany: async () => ({ count: 0 }) },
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
    fruitMoveWitness: {
      create: async ({ data }: Row) => { state.witnesses.push(data); return data },
      findUnique: async ({ where }: Row) => state.witnesses.find(w => w.moveRecordId === where.moveRecordId) ?? null,
    },
    boardEdge: {
      upsert: async ({ create }: Row) => { state.edges.push(create); return create },
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    $transaction: async (fn: any) => (typeof fn === 'function' ? fn(fakeDb) : Promise.all(fn)),
    // The EA roll's advisory lock (ea-roll.ts); real locking is proven on PostgreSQL in ea-roll.test.ts.
    $executeRaw: async () => 0,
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
const RECEIPT = {
  plot: { domain: 'SKILLFUL_ORGANIZING', campaign: TICKET },
  options: [{ option: 'one rule module', state: 'chosen', why: 'one place' }, { option: 'a second document', state: 'parked', why: 'it drifts' }],
  chosenBy: { by: 'agent' }, answeredBy: { q1: { by: 'record' }, q3: { by: 'record' } },
}
const OPEN = {
  ...RECEIPT,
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
const seedRecord = (docId: string, data: Row) => fakeDb.boardSave.create({ data: { board: 'council', collection: 'records', docId, data } })
const moveSaves = () => state.saves.filter(s => s.docId.startsWith(`move-${TICKET}-`))

beforeEach(() => {
  for (const k of ['saves', 'heads', 'edges', 'bars', 'vibulons', 'receipts', 'nativeMoves', 'claims', 'witnesses'] as const) state[k].length = 0
  state.seq = 0
  state.tickets.clear()
  state.tickets.set(TICKET, { id: TICKET, title: 'NPG-15', lane: 'claude-team' })
  state.players.set('p-person', { id: 'p-person', creatorType: 'human' })
})

describe('next_move', () => {
  it('writes a trusted source witness only for a native picked Show Up with an output BAR', async () => {
    state.bars.push({ id: 'output-bar', creatorId: 'p-person', moveType: 'showUp' })
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)
    const show = JSON.parse(text(await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'used',
      bar: 'output-bar', builds: ['bar:output-bar'], shows: ['https://example.test/play'], reached: 'picked', ...SKIPS, dry: false }, WHO)))
    expect(show.fruitSource).toBe(show.docId)
    expect(state.witnesses).toMatchObject([{ moveRecordId: show.docId, sourceBarId: 'output-bar',
      ownerPlayerId: 'p-person', boardSaveId: expect.any(String) }])
    await seedRecord('move-fake-showup-2026-12-27-abcdef1234', { provenance: {
      source: 'log_move', move: 'showUp', bar: 'output-bar', record: { move: 'showUp', reached: 'picked' } } })
    expect(state.witnesses).toHaveLength(1)
  })
  it('answers wakeUp on an empty ledger, follows the logged moves, and returned after the frame\'s Show Up', async () => {
    expect(await next()).toMatchObject({ ticket: TICKET, frame: 'root', next: 'wakeUp', needs: ['cites'], frames: [] })
    expect((await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)).isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'openUp', frames: [{ frame: 'root', status: 'open', moves: ['wakeUp'] }] })
    expect((await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)).isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'cleanUp' })
    const show = await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'pr', builds: ['a.ts'], shows: ['https://example.test/pr/1'], reached: 'picked', ...SKIPS, dry: false }, WHO)
    expect(show.isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'returned', frames: [{ frame: 'root', status: 'returned', moves: ['wakeUp', 'openUp', 'showUp'] }] })
  })

  it('answers an Open Up example that log_move takes once the two rolled feelings are filled in', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const { example } = await next()
    const call = (args: Row, dry: boolean) => logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...args, dry }, WHO)
    example.args.plot.campaign = TICKET
    const said = text(await call(example.args, true))
    const rolled = JSON.parse(said.slice(said.indexOf('rolled: ') + 8)) as { q2: string; q4: string }
    const filled = JSON.parse(JSON.stringify(example.args).replace('<q2 rolled>', rolled.q2).replace('<q4 rolled>', rolled.q4))
    const live = await call(filled, false)
    expect(live.isError, text(live)).toBe(false)
    expect((await next()).example).toBeUndefined()
  })

  it('still refuses an Open Up the short form in the tool list no longer spells out', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const u = OPEN.unpacking
    for (const bad of [{ ...u, q6: undefined }, { ...u, q1: { answer: 'no sources' } }, { ...u, q2: [{ feeling: 'Triumph', origin: 'guessed' }] }, { ...u, q1: { answer: 'x'.repeat(4001), sources: ['s'] } }])
      expect((await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, unpacking: bad, dry: false }, WHO)).isError).toBe(true)
    expect(moveSaves()).toHaveLength(1)
  })

  it('marks a Wake Up logged after the building began as late, on the record and in next_move, and refuses nothing', async () => {
    const wake = JSON.parse(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)))
    // Every move, not only Show Up, answers with its own charge card, and the card cites the move record.
    expect(wake.closingRead.id).toBe(`move-charge-${wake.docId.replace(/^move-/, '')}`)
    expect(state.saves.find(s => s.docId === wake.closingRead.id)?.data).toMatchObject({ cardKind: 'charge', links: [{ to: `record:${wake.docId}`, kind: 'cites' }] })
    expect(wake.late).toBeUndefined()
    await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)
    expect((await next()).late).toBeUndefined()
    await seedRecord('weed-1', { status: 'weed' })
    const built = '2020-01-01T00:00:00Z'
    const grow = JSON.parse(text(await logMoveTool({ ticket: TICKET, move: 'growUp', result: 'grown', feedings: [{ face: 'regent', compost: 'weed-1', capability: 'c' }], buildStarted: built, skipped: [{ move: 'cleanUp', reason: 'none' }], dry: false }, WHO)))
    expect(grow.late.map((l: Row) => l.move)).toEqual(['wakeUp', 'openUp'])
    expect(moveSaves().at(-1)!.data.provenance.late[0]).toMatchObject({ move: 'wakeUp', buildStarted: '2020-01-01T00:00:00.000Z' })
    expect((await next()).late).toHaveLength(2)
    const show = JSON.parse(text(await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'pr', builds: ['a.ts'], shows: ['https://example.test/pr/1'], reached: 'picked', dry: false }, WHO)))
    expect(show.late).toHaveLength(2)
  })

  it('marks a Wake Up late in its own record when it says the building had begun', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], buildStarted: '2020-01-01T00:00:00Z', dry: false }, WHO)
    expect(moveSaves().at(-1)!.data.provenance.late).toHaveLength(1)
    expect((await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'x', cites: [TICKET], buildStarted: 'soon' }, WHO)).isError).toBe(true)
  })

  it('opens a child frame after the root returns, nesting a BAR frame in its parent BAR\'s frame (NPG-15b)', async () => {
    state.bars.push({ id: 'barparent', parentId: null }, { id: 'barchild', parentId: 'barparent' })
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', ...OPEN, dry: false }, WHO)
    await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'pr', builds: ['a.ts'], shows: ['https://example.test/pr/1'], reached: 'picked', ...SKIPS, dry: false }, WHO)
    expect(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'more', cites: [TICKET], dry: false }, WHO))).toContain('this frame has returned')
    const child = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'follow-up', cites: ['bar:barparent'], frame: 'bar:barparent', dry: false }, WHO)
    expect(child.isError).toBe(false)
    const grandchild = await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'deeper', cites: ['bar:barchild'], frame: 'bar:barchild', dry: false }, WHO)
    expect(grandchild.isError).toBe(false)
    const frames = (await next()).frames
    expect(frames).toEqual([
      { frame: 'root', parent: null, status: 'returned', moves: ['wakeUp', 'openUp', 'showUp'], reached: 'picked' },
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
      const r = await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'done', builds: ['a.ts'], shows: ['https://example.test/pr/1'], reached: 'picked', dry }, WHO)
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

describe('log_move roll: true (the native EA d20 roll)', () => {
  const rollSaves = () => state.saves.filter(s => s.docId.startsWith(`ea-roll-${TICKET}-`))
  const body = (r: { content: unknown[] }) => JSON.parse(text(r))
  const AGENT = { ticket: TICKET, move: 'openUp', result: 'six', agent: 'claude/t', roll: true, ...RECEIPT }
  const base = (q5: unknown[]) => ({ ...OPEN.unpacking, q2: undefined, q4: undefined, q5 })

  it('rolls on the dry call, replays on the live one, writes one Open Up that cites its rolls, and mints nothing', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    // First call, dry, before q5 is written: the rolls are made and stored; the record is refused naming the feelings.
    const first = await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'unknown yet', logic: 'x', simulated: true }]) }, WHO)
    expect(first.isError).toBe(true)
    const rolled = JSON.parse(text(first).split(' | rolled: ')[1])
    expect(rolled).toMatchObject({ replayed: false, receipts: [{ role: 'desired', question: 'q2' }, { role: 'present', question: 'q4' }] })
    expect(rollSaves()).toHaveLength(2)
    expect(moveSaves()).toHaveLength(1)
    expect(rollSaves()[0].data.provenance.roll).toMatchObject({ actor: 'agent', roller: 'claude/t', ticket: TICKET, move: 'openUp', award: 'none' })
    // Live call with q5 for the rolled feelings: same receipts, Open Up written with the server's rolls.
    const q5 = [{ feeling: rolled.q2, logic: 'a', simulated: true }, { feeling: rolled.q4, logic: 'b', simulated: true }]
    const live = await logMoveTool({ ...AGENT, unpacking: base(q5), dry: false }, WHO)
    expect(live.isError).toBe(false)
    expect(body(live).rolled).toMatchObject({ replayed: true, q2: rolled.q2, q4: rolled.q4 })
    expect(rollSaves()).toHaveLength(2)
    const open = moveSaves().find(s => s.docId.includes('-openup-'))!
    const rec = (open.data as { provenance: { record: { rolls: { faceId: string; dieSha: string; method: string }[] } } }).provenance.record
    expect(rec.rolls.map(r => r.faceId)).toEqual(rolled.receipts.map((r: { faceId: string }) => r.faceId))
    expect(rec.rolls.every(r => r.dieSha === SHA && /randomInt/.test(r.method))).toBe(true)
    expect(state.vibulons).toHaveLength(0)
    expect(await next()).toMatchObject({ next: 'cleanUp' })
  })

  it('replays delegated dice with sourced human logic, reservations and choice without simulating those answers', async () => {
    const said = { by: 'person', source: 'retained interview chat' }
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const first = await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'unknown yet', logic: 'x', simulated: true }]) }, WHO)
    expect(first.isError).toBe(true)
    const rolled = JSON.parse(text(first).split(' | rolled: ')[1])
    const ids = rolled.receipts.map((r: { receiptId: string }) => r.receiptId)
    const q5 = [{ feeling: rolled.q2, logic: 'Human desired logic', simulated: false },
      { feeling: rolled.q4, logic: 'Human present logic', simulated: false }]
    const q6 = { answer: 'Human reservation', simulated: false }
    const answeredBy = { q1: said, q3: said, q5: said, q6: said }
    const mixed = { ...AGENT, answeredBy, chosenBy: said, unpacking: { ...base(q5), q6 } }

    // Neither missing provenance nor relabeling simulation as a human response can settle the frame.
    const missingSource = await logMoveTool({ ...mixed, answeredBy: { ...answeredBy, q5: { by: 'person' }, q6: { by: 'person' } }, dry: true }, WHO)
    expect(missingSource.isError).toBe(true)
    expect(text(missingSource)).toContain('answeredBy.q5 says a person gave it: name where')
    expect(text(missingSource)).toContain('answeredBy.q6 says a person gave it: name where')
    const spoofed = await logMoveTool({ ...mixed, unpacking: { ...base(q5.map(e => ({ ...e, simulated: true }))),
      q6: { ...q6, simulated: true } }, dry: true }, WHO)
    expect(spoofed.isError).toBe(true)
    expect(text(spoofed)).toContain('answeredBy.q5 says person, and every q5 answer is marked simulated')
    expect(text(spoofed)).toContain('answeredBy.q6 says person, and q6 is marked simulated')
    expect(moveSaves()).toHaveLength(1)

    const dry = await logMoveTool({ ...mixed, dry: true }, WHO)
    expect(dry.isError, text(dry)).toBe(false)
    expect(body(dry).rolled).toMatchObject({ replayed: true, receipts: rolled.receipts })
    const live = await logMoveTool({ ...mixed, dry: false }, WHO)
    expect(live.isError, text(live)).toBe(false)
    const open = moveSaves().find(s => s.docId.includes('-openup-'))!
    expect(open.data.provenance.rollReceipts).toEqual(ids)
    expect(open.data.provenance.record).toMatchObject({ chosenBy: said, answeredBy: {
      ...answeredBy, q2: { by: 'roll' }, q4: { by: 'roll' },
    }, unpacking: { q2: [{ feeling: rolled.q2, origin: 'rolled' }], q4: [{ feeling: rolled.q4, origin: 'rolled' }], q5, q6 } })
    expect(open.data.provenance.record.simulated).toBeUndefined()
    expect(rollSaves()).toHaveLength(2)
    expect(state.vibulons).toHaveLength(0)
    const nextMove = await next()
    expect(nextMove.next).toBe('cleanUp')
    expect(nextMove.simulated).toBeUndefined()
    expect(nextMove.audit).toBeUndefined()
  })

  it('refuses a roll outside Open Up, beside rolls of the caller\'s own, on a missing ticket, and for a locked player', async () => {
    expect(text(await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'r', cites: [TICKET], roll: true }, WHO))).toContain('roll belongs to an Open Up')
    expect(text(await logMoveTool({ ...AGENT, rolls: OPEN.rolls }, WHO))).toContain('send no rolls of your own')
    expect(text(await logMoveTool({ ...AGENT, ticket: 'cmxnosuchticket' }, WHO))).toContain('not a ticket the store holds')
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const person: Principal = { via: 'oauth', playerId: 'p-person', scope: 'council' } as Principal
    expect(text(await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'six', roll: true }, person))).toContain('not unlocked')
    expect(rollSaves()).toHaveLength(0)
  })
  it('draws nothing for an Open Up that is out of order or in a frame that takes no move', async () => {
    const r = await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'x', logic: 'x', simulated: true }]) }, WHO)
    expect(text(r)).toContain('nothing rolled')
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    expect(text(await logMoveTool({ ...AGENT, frame: 'legacy' }, WHO))).toContain('nothing rolled')
    expect(rollSaves()).toHaveLength(0)
  })

  it('cites the receipts from the Open Up record and its BAR, and lets a locked person answer over the roll', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const first = await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'x', logic: 'x', simulated: true }]) }, WHO)
    const rolled = JSON.parse(text(first).split(' | rolled: ')[1])
    const ids = rolled.receipts.map((r: { receiptId: string }) => r.receiptId)
    state.players.set('test-admin', { id: 'test-admin' })
    const bar = await callCustomBarMcpTool('create_custom_bar', { title: 'Open', description: 'd', moveType: 'openUp', ticket: TICKET,
      agent: 'claude/t', provenance: { source: 'test' } }, { via: 'council-token' })
    expect(body(bar!).rollReceipts).toEqual(ids)
    expect(JSON.parse(state.bars.at(-1)!.strandMetadata).rollReceipts).toEqual(ids)

    const q5 = [{ feeling: rolled.q2, logic: 'a', simulated: true }, { feeling: rolled.q4, logic: 'b', simulated: true }]
    const agentCall = { ...AGENT, unpacking: base(q5), dry: false }
    expect((await logMoveTool(agentCall, WHO)).isError).toBe(false)
    const open = moveSaves().find(s => s.docId.includes('-openup-'))!
    expect(open.data.provenance.rollReceipts).toEqual(ids)
    expect(open.data.links).toEqual(expect.arrayContaining(ids.map((id: string) => ({ to: `record:${id}`, kind: 'cites' }))))
    for (const id of ids) expect(state.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ toNode: `record:${id}`, fromNode: `record:${open.docId}`, kind: 'cites' }),
      expect.objectContaining({ toNode: `record:${id}`, fromNode: `bar:${state.bars.at(-1)!.id}`, kind: 'cites' })]))

    const before = JSON.stringify(open)
    const person: Principal = { via: 'oauth', playerId: 'p-person', scope: 'council' } as Principal
    const own = await logMoveTool({ ticket: TICKET, move: 'openUp', result: 'my own answer', roll: true, dry: false, plot: RECEIPT.plot, options: RECEIPT.options, chosenBy: { by: 'person' }, unpacking: {
      ...OPEN.unpacking, q2: [{ feeling: 'Calm', origin: 'reported' }], q4: [{ feeling: 'Tired', origin: 'reported' }],
      q5: [{ feeling: 'Calm', logic: 'a' }, { feeling: 'Tired', logic: 'b' }] } }, person)
    expect(own.isError).toBe(false)
    const mine = moveSaves().filter(s => s.docId.includes('-openup-')).at(-1)!
    expect(mine.docId).not.toBe(open.docId)
    expect(mine.data.provenance.record.unpacking.q2).toEqual([{ feeling: 'Calm', origin: 'reported' }, { feeling: rolled.q2, origin: 'rolled', superseded: true }])
    expect(JSON.stringify(open)).toBe(before)
    expect(rollSaves()).toHaveLength(2)
  })

  it('refuses an agent that marks its own rolled line superseded to skip q5', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const rolled = JSON.parse(text(await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'x', logic: 'x', simulated: true }]) }, WHO)).split(' | rolled: ')[1])
    const r = await logMoveTool({ ...AGENT, unpacking: { ...base([{ feeling: rolled.q4, logic: 'b', simulated: true }]),
      q2: [{ feeling: rolled.q2, origin: 'rolled', superseded: true }] } }, WHO)
    expect(text(r)).toContain('superseded only by a person')
  })

  it('still replays after the frame has returned, so a retried call is answered', async () => {
    await logMoveTool({ ticket: TICKET, move: 'wakeUp', result: 'read', cites: [TICKET], dry: false }, WHO)
    const rolled = JSON.parse(text(await logMoveTool({ ...AGENT, unpacking: base([{ feeling: 'x', logic: 'x', simulated: true }]) }, WHO)).split(' | rolled: ')[1])
    const q5 = [{ feeling: rolled.q2, logic: 'a', simulated: true }, { feeling: rolled.q4, logic: 'b', simulated: true }]
    const call = { ...AGENT, unpacking: base(q5), dry: false }
    await logMoveTool(call, WHO)
    await logMoveTool({ ticket: TICKET, move: 'showUp', result: 'done', builds: ['a.ts'], shows: ['x'], reached: 'picked', dry: false,
      skipped: [{ move: 'cleanUp', reason: 'r' }, { move: 'growUp', reason: 'r' }] }, WHO)
    expect(await next()).toMatchObject({ next: 'returned' })
    const again = body(await logMoveTool(call, WHO))
    expect(again).toMatchObject({ already: true, rolled: { replayed: true, q2: rolled.q2, q4: rolled.q4 } })
    expect(rollSaves()).toHaveLength(2)
  })
})

describe('a move leaves a receipt the game can audit (ticket cmy4pqrjl0ug09o99bssmtcem)', () => {
  const log = (args: Row) => logMoveTool({ ticket: TICKET, result: 'r', agent: 'claude/t', dry: false, ...args }, WHO)
  const wake = () => log({ move: 'wakeUp', cites: [TICKET] })
  const record = () => moveSaves().at(-1)!.data.provenance.record

  it('refuses an Open Up with no plot, options or answerers, and one whose campaign the board does not hold', async () => {
    await wake()
    const bare = text(await log({ move: 'openUp', unpacking: OPEN.unpacking, rolls: OPEN.rolls }))
    for (const word of ['plot: { domain, campaign }', 'options: [', 'who gave q1, q3']) expect(bare).toContain(word)
    expect(text(await log({ move: 'openUp', ...OPEN, plot: { ...RECEIPT.plot, campaign: 'nowhere' } }))).toContain('plot.campaign nowhere is not')
    expect(text(await log({ move: 'openUp', ...OPEN, chosenBy: undefined }))).toContain('says who chose it')
    expect(moveSaves()).toHaveLength(1)
  })

  it('stores who gave each answer, links the campaign, and calls an Open Up no person took part in simulated', async () => {
    await seedRecord('camp-1', {})
    await wake()
    const r = JSON.parse(text(await log({ move: 'openUp', ...OPEN, simulated: false, plot: { ...RECEIPT.plot, campaign: 'camp-1' } })))
    expect(r.simulated).toContain('No person')
    expect(record()).toMatchObject({ simulated: true, plot: { campaign: 'record:camp-1' }, answeredBy: {
      q1: { by: 'record' }, q2: { by: 'roll' }, q3: { by: 'record' }, q4: { by: 'roll' }, q5: { by: 'agent' }, q6: { by: 'agent' } } })
    expect(moveSaves().at(-1)!.data.links).toContainEqual({ to: 'record:camp-1', kind: 'cites' })
    expect((await next()).simulated).toContain('No person')
    expect((await next()).audit).toBeUndefined()
  })

  it('takes a person\'s answer from an agent only with where it was given, and then is not simulated', async () => {
    await wake()
    const his = (source?: string) => ({ ...OPEN, answeredBy: { ...RECEIPT.answeredBy, q1: { by: 'person', ...(source ? { source } : {}) } } })
    expect(text(await log({ move: 'openUp', ...his() }))).toContain('answeredBy.q1 says a person gave it: name where')
    expect((await log({ move: 'openUp', ...his('chat 2026-12-26') })).isError).toBe(false)
    expect(record().simulated).toBeUndefined()
    expect((await next()).simulated).toBeUndefined()
  })

  it('refuses a Grow Up fed nothing, something missing or another move\'s record, and links what it was fed', async () => {
    await wake()
    await log({ move: 'openUp', ...OPEN })
    const cleaned = JSON.parse(text(await log({ move: 'cleanUp', block: 'b', card: 'fire_earth' })))
    const grow = (compost?: string) => log({ move: 'growUp', ...(compost ? { feedings: [{ face: 'regent', compost, capability: 'say which holds' }] } : {}) })
    expect(text(await grow())).toContain('names what it fed')
    expect(text(await grow('gone'))).toContain('compost gone (regent) is not a record or BAR')
    expect(text(await grow(moveSaves()[1].docId))).toContain('is from an Open Up')
    state.bars.push({ id: 'bar-clean', moveType: 'cleanUp' }, { id: 'bar-wake', moveType: 'wakeUp' })
    expect(text(await grow('bar-wake'))).toContain('is from a Wake Up')
    expect((await log({ move: 'growUp', feedings: [
      { face: 'regent', compost: cleaned.docId, capability: 'x' }, { face: 'sage', compost: 'bar-clean', capability: 'y' }] })).isError).toBe(false)
    const links = moveSaves().at(-1)!.data.links
    expect(links).toContainEqual({ to: `record:${cleaned.docId}`, kind: 'cites' })
    expect(links).toContainEqual({ to: 'bar:bar-clean', kind: 'cites' })
  })

  it('logs a Grow Up from a chat holding the pre-batch-9 tool list, whose client sends feedings as text', async () => {
    await wake()
    await log({ move: 'openUp', ...OPEN })
    const cleaned = JSON.parse(text(await log({ move: 'cleanUp', block: 'b', card: 'fire_earth' })))
    // The pre-#1628 log_move schema has no feedings field, so the client serialized the array it was given.
    const feedings = JSON.stringify([{ face: 'regent', compost: cleaned.docId, capability: 'say which holds' }])
    const out = await log({ move: 'growUp', builds: ['a.ts'], feedings })
    expect(out.isError).toBe(false)
    const answer = JSON.parse(text(out))
    expect(answer.staleToolList.readAsJson).toEqual(['feedings'])
    expect(answer.staleToolList.serverVersion).toMatch(/^\d+\.\d+\.\d+\+tools\.[0-9a-f]{12}$/)
    expect(answer.staleToolList.recovery).toContain('Reconnect')
    expect(moveSaves().at(-1)!.data.links).toContainEqual({ to: `record:${cleaned.docId}`, kind: 'cites' })
  })

  it('refuses feedings sent as text that is not an array, naming the stale tool list and how to recover, and writes nothing', async () => {
    await wake()
    await log({ move: 'openUp', ...OPEN })
    await log({ move: 'cleanUp', block: 'b', card: 'fire_earth' })
    const before = state.saves.length
    const out = await log({ move: 'growUp', builds: ['a.ts'], feedings: 'regent fed the clean up' })
    expect(out.isError).toBe(true)
    expect(text(out)).toContain('feedings came as text, and the server takes an array')
    expect(text(out)).toContain("This chat's tool list is older than the server's (version ")
    expect(text(out)).toContain('Reconnect the Council Board connector')
    expect(state.saves.length).toBe(before)
  })

  it('adds the stale-list recovery line to a refusal that names a field the chat may not know', async () => {
    await wake()
    await log({ move: 'openUp', ...OPEN })
    await log({ move: 'cleanUp', block: 'b', card: 'fire_earth' })
    const out = text(await log({ move: 'growUp', builds: ['a.ts'] }))
    expect(out).toContain('names what it fed')
    expect(out).toContain("If this chat's tool list has no feedings or skipped field")
    expect(out.match(/Reconnect the Council Board connector/g)).toHaveLength(1)
  })

  it('keeps a frame open from planted to picked, refuses to stand still, and returns it when picked', async () => {
    await wake()
    await log({ move: 'openUp', ...OPEN })
    const show = (reached?: string, extra: Row = {}) => log({ move: 'showUp', builds: ['a.ts'], shows: ['x'], ...(reached ? { reached } : {}), result: `to ${reached}`, ...extra })
    expect(text(await show(undefined, SKIPS))).toContain('how far it reached')
    // Before it is live it asks the move's own charge card; how it landed is asked once it is live.
    expect(JSON.parse(text(await show('watered', SKIPS))).closingRead.id).toMatch(/^move-charge-/)
    expect(await next()).toMatchObject({ next: 'showUp', needs: ['builds (what it made or did)', 'shows', 'reached (ripened, picked)'], frames: [{ status: 'open', reached: 'watered' }] })
    expect(text(await show('planted'))).toContain('the next one goes further (ripened, picked)')
    expect((await show('ripened')).isError).toBe(false)
    expect((await show('picked')).isError).toBe(false)
    expect(await next()).toMatchObject({ next: 'returned', frames: [{ status: 'returned', reached: 'picked' }] })
    expect(text(await show('picked', { result: 'again' }))).toContain('this frame has returned')
  })
})
