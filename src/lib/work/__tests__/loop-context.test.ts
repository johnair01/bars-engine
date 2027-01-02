/**
 * The work loop's context, through the real work_begin, resume and advance (ticket cmxmh95f600mz1lobqt9q9mmy).
 * Runs on an in-memory store always, and again on a real database with the full schema when
 * CONTEXT_TEST_DATABASE_URL names a local one. The Player Context graph is the live one as read back on 2026-12-21.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { callLoopMcpTool } from '@/lib/mcp/loop-tools'

vi.mock('server-only', () => ({}))
// The in-memory store keeps no players; the named worker every claim now carries is a fixed one here.
vi.mock('@/lib/mcp/agent-player', async (orig) => ({ ...(await orig<object>()), getOrCreateAgentPlayer: async () => ({ id: 'p-tiller', created: false }) }))
import { writeTicketEdges } from '@/lib/board/edges-write'
import { amendTicket } from '../amend'
import { breakdownTicket } from '../bounce'
import { CONTEXT_READ_MS } from '../loop'

type Row = Record<string, any>
const PC = 'cmxntz6vw02ickv9n1uxrceew'
const OWNER = 'ctx-test-owner'
const CONTRACT = { repo: 'johnair01/bars-engine', files: ['src/lib/live/'], done: 'Tests pass.' }

/** Just enough of Prisma for the loop and the loader: equality, in, gt/lte, OR, orderBy and the receipt's unique key. */
function memoryDb() {
  const t: Record<string, Row[]> = {}
  const table = (name: string, defaults: () => Row = () => ({})) => {
    const rows = (t[name] = [] as Row[])
    const eq = (a: any, b: any) => (a instanceof Date && b instanceof Date ? +a === +b : (a ?? null) === (b ?? null))
    const hit = (r: Row, w: Row = {}): boolean => Object.entries(w).every(([k, v]) => {
      if (v === undefined) return true
      if (k === 'OR') return v.some((x: Row) => hit(r, x))
      if (v && typeof v === 'object' && !(v instanceof Date)) return Object.entries(v).every(([op, x]: [string, any]) =>
        op === 'in' ? x.includes(r[k]) : op === 'not' ? !eq(r[k], x) : r[k] == null ? false : op === 'gt' ? r[k] > x : op === 'gte' ? r[k] >= x : op === 'lt' ? r[k] < x : op === 'lte' ? r[k] <= x : false)
      return eq(r[k], v)
    })
    const order = (rs: Row[], by: any) => [...rs].sort((a, b) => {
      for (const o of [by ?? []].flat()) for (const [k, d] of Object.entries(o)) { const c = a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0; if (c) return d === 'desc' ? -c : c }
      return 0
    })
    const api = {
      findMany: async ({ where, orderBy, take }: Row = {}) => order(rows.filter(r => hit(r, where)), orderBy).slice(0, take ?? Infinity).map(r => ({ ...r })),
      findFirst: async (a: Row) => (await api.findMany(a))[0] ?? null,
      findUnique: async (a: Row) => (await api.findMany(a))[0] ?? null,
      count: async (a: Row) => (await api.findMany(a)).length,
      create: async ({ data }: Row) => {
        if (name === 'workLoopReceipt' && data.idempotencyKey && rows.some(r => r.claimId === data.claimId && r.idempotencyKey === data.idempotencyKey)) throw Object.assign(new Error('unique'), { code: 'P2002' })
        const r = { ...defaults(), ...data }; rows.push(r); return r
      },
      createMany: async ({ data }: Row) => { for (const d of data) await api.create({ data: d }) },
      update: async ({ where, data }: Row) => Object.assign(rows.find(r => hit(r, where))!, data),
      updateMany: async ({ where, data }: Row) => {
        const h = rows.filter(r => hit(r, where))
        if (name === 'workTicket') for (const r of h) r.updatedAt = new Date(1e12 + ++n)
        for (const r of h) for (const [k, v] of Object.entries(data) as [string, any][]) r[k] = v && typeof v === 'object' && 'increment' in v ? r[k] + v.increment : v
        return { count: h.length }
      },
      upsert: async ({ where, create, update }: Row) => {
        const r = rows.find(x => hit(x, Object.values(where)[0] as Row))
        return r ? Object.assign(r, update) : api.create({ data: create })
      },
      deleteMany: async ({ where }: Row = {}) => { for (const r of rows.filter(x => hit(x, where))) rows.splice(rows.indexOf(r), 1) },
    }
    return api
  }
  let n = 0
  const db: any = {
    boardEdge: table('boardEdge', () => ({ id: `e${++n}`, board: 'council', retiredAt: null, createdAt: new Date() })),
    boardSave: table('boardSave', () => ({ id: `s${String(++n).padStart(6, '0')}`, receivedAt: new Date(1e12 + n) })),
    lensGoal: table('lensGoal', () => ({ status: 'active', cadence: 'quarter', supersededById: null })), campaign: table('campaign'),
    workTicket: table('workTicket', () => ({ id: `t${++n}`, updatedAt: new Date(1e12 + ++n), claimedBy: null, leaseUntil: null, attempts: 0, result: null, createdAt: new Date() })), workLane: table('workLane'),
    workLoopSession: table('workLoopSession', () => ({ endedAt: null, endReason: null, ticketId: null, claimId: null })),
    workLoopClaim: table('workLoopClaim', () => ({ status: 'active', endedAt: null, endReason: null })),
    workLoopMove: table('workLoopMove', () => ({ status: 'open', exemption: null, summary: null })),
    workLoopReceipt: table('workLoopReceipt', () => ({ idempotencyKey: null, evidence: null })),
  }
  db.$transaction = async (fn: any) => fn(db)
  // The queue's one raw statement claims a ready ticket: by, until, now, lane, id.
  db.$queryRaw = async (_sql: unknown, by: string, until: Date, now: Date, lane: string, id: string | null) => {
    const r = await db.workTicket.findFirst({ where: { lane, state: 'ready', id: id ?? undefined } })
    return r ? [await db.workTicket.update({ where: { id: r.id }, data: { state: 'claimed', claimedBy: by, leaseUntil: until, attempts: r.attempts + 1, updatedAt: now } })] : []
  }
  return db as PrismaClient
}

const URL = process.env.CONTEXT_TEST_DATABASE_URL
if (URL && !/@(localhost|127\.0\.0\.1)[:/]/.test(URL)) throw new Error('CONTEXT_TEST_DATABASE_URL must be a local database')

describe.each([['memory', memoryDb], ...(URL ? [['postgres', () => new PrismaClient({ datasources: { db: { url: URL } } })] as const] : [])] as [string, () => PrismaClient][])('work loop context on %s', (_name, open) => {
  let db: PrismaClient
  beforeAll(() => {
    db = open()
    for (const k of ['COUNCIL_MENU_PLAYER_ID', 'BOARD_OWNER_PLAYER_ID']) vi.stubEnv(k, OWNER)
  })
  afterAll(async () => { vi.unstubAllEnvs(); await (db as any).$disconnect?.() })
  beforeEach(async () => {
    for (const m of ['workLoopReceipt', 'workLoopMove', 'workLoopClaim', 'workLoopSession', 'workTicket', 'boardEdge', 'boardSave', 'lensGoal']) await (db as any)[m].deleteMany({})
    await goal('cmwnwho0800kzubo5r5ias89t', 'cmwnwho0800l0ubo573yqpd0m')
  })

  const goal = (id: string, stableKey: string, playerId = OWNER) =>
    db.lensGoal.create({ data: { id, stableKey, playerId, lensId: 'l', domain: 'career', cadence: 'quarter', title: `Title of ${id}` } })
  const ticket = (id: string, basis: Row = {}, state = 'ready') => db.workTicket.create({ data: {
    id, sourceKey: `ctx/${id}`, title: id, brief: 'Work.', lanes: ['freebuff'], lane: 'freebuff', state,
    basis: { ...basis, contract: { ...CONTRACT, goal: 'cmwnwho0800kzubo5r5ias89t', ...basis.contract } },
  } })
  const record = (docId: string, data: Row = {}) => db.boardSave.create({ data: { board: 'council', collection: 'records', docId, data: { kind: 'research', title: docId, ...data } } })
  const edges = (...e: [string, string, string][]) => db.boardEdge.createMany({ data: e.map(([fromNode, kind, toNode]) => ({ board: 'council', fromNode, kind, toNode, source: 'test' })) })
  const retire = (fromNode: string, toNode: string) => db.boardEdge.updateMany({ where: { fromNode, toNode }, data: { retiredAt: new Date() } })
  const native = async (slug: string, status = 'LIVE') => {
    if (URL && open !== memoryDb) return vi.spyOn(db.campaign, 'findMany').mockImplementation((async (a: any) => (a.where.OR[1].slug === slug ? [{ id: `native-${slug}`, status }] : [])) as any)
    await (db as any).campaign.deleteMany({}); await (db as any).campaign.create({ data: { id: `native-${slug}`, slug, status } }); return null
  }
  // Every new claim names its worker (the named-worker gate, record named-worker-gate-ouroboros-openup-001).
  const call = async (name: string, args: Row, who: any = { via: 'council-token' }) => {
    if (name === 'work_begin' && !args.sessionKey && !args.worker) args = { ...args, worker: 'Tiller', summoner: 'Wendell' }
    const r = await callLoopMcpTool(name, args, who, db)
    const v = JSON.parse(r!.content[0].text)
    if (r!.isError) throw new Error(JSON.stringify(v))
    return v
  }
  const begin = (ticketId: string) => call('work_begin', { ticketId, by: 'ctx-test' })
  const resume = (b: Row) => call('work_begin', { sessionKey: b.sessionKey })
  const receipts = (ticketId: string) => db.workLoopReceipt.findMany({ where: { ticketId, kind: 'context' }, orderBy: { createdAt: 'asc' } }) as Promise<any[]>
  const pause = () => new Promise(r => setTimeout(r, 5))
  const DONE_AT = new Date('2026-12-22T00:30:57.025Z')
  const doneTicket = async (id: string, basis: Row = {}) => {
    await ticket(id, basis, 'done')
    return db.workTicket.update({ where: { id }, data: { doneAt: DONE_AT } })
  }
  const terminal = (ticketId: string) => call('reconcile_terminal_attribution', { ticketId })

  const playerContext = async () => {
    await ticket(PC, { contract: { goal: 'career-y1' } })
    await ticket('cmxnnfphz00oekv9nhdoipfdv', { contract: { goal: 'career-y1' } }, 'held')
    await record('player-aware-live-environment-contract-001'); await record('player-aware-live-remediation-001')
    await edges([`ticket:${PC}`, 'cites', 'ticket:cmxnnfphz00oekv9nhdoipfdv'], [`ticket:${PC}`, 'cites', 'record:player-aware-live-environment-contract-001'],
      [`ticket:${PC}`, 'cites', 'record:player-aware-live-remediation-001'], [`ticket:${PC}`, 'serves', 'goal:career-y1'])
  }

  const live = async (from: string) => (await db.boardEdge.findMany({ where: { fromNode: from, kind: { in: ['serves', 'parent'] }, retiredAt: null }, orderBy: { toNode: 'asc' } })).map(e => `${e.kind} ${e.toNode}`)
  const amend = (id: string, a: Row, opts: Row = {}) => amendTicket(db, id, a, 'ctx-test', '', new Date(), opts)
  const SAID = { authority: { ruling: 'Put it under the arcade.', source: 'chat 1' } }

  it('amend_ticket repairs Player Context under authority, and the next claim reads it resolved', async () => {
    await playerContext(); await record('walkable-arcade-campaign-001'); await native('walkable-arcade-campaign-001')
    await db.boardEdge.updateMany({ where: { toNode: 'goal:career-y1' }, data: { source: 'ticket' } })
    const fix = { campaign: 'walkable-arcade-campaign-001', goal: 'cmwnwho0800kzubo5r5ias89t' }
    expect(await amend(PC, fix)).toMatchObject({ ok: false, status: 403 })
    expect(await live(`ticket:${PC}`)).toEqual(['serves goal:career-y1'])
    const r: any = await amend(PC, fix, SAID)
    expect(r).toMatchObject({ ok: true, changed: true, alignment: { collective: { status: 'resolved', campaign: 'walkable-arcade-campaign-001' }, personal: { status: 'resolved' } } })
    expect(r.amendments.at(-1)).toMatchObject({ authority: SAID.authority, changed: { campaign: { from: null, to: 'record:walkable-arcade-campaign-001' } } })
    expect(await live(`ticket:${PC}`)).toEqual(['serves goal:cmwnwho0800kzubo5r5ias89t', 'serves record:walkable-arcade-campaign-001'])
    expect((await begin(PC)).context).toMatchObject({ campaign: 'walkable-arcade-campaign-001', collective: { status: 'resolved' }, personal: { status: 'resolved' } })
  })

  it('amend_ticket binds a parent, whose campaign the child inherits, and changes nothing the second time', async () => {
    await record('walkable-arcade-campaign-001'); await native('walkable-arcade-campaign-001')
    await ticket('up', {}, 'held'); await ticket('kid', {}, 'held')
    await edges(['ticket:up', 'serves', 'record:walkable-arcade-campaign-001'])
    expect(await amend('kid', { parent: 'up' }, SAID)).toMatchObject({ ok: true, alignment: { collective: { campaign: 'walkable-arcade-campaign-001' } } })
    expect(await amend('kid', { parent: 'ticket:up' })).toMatchObject({ ok: true, changed: false })
    expect(await amend('up', { parent: 'kid' }, SAID)).toMatchObject({ ok: false, status: 422, error: expect.stringContaining('already sits under') })
    expect(await amend('up', { parent: 'up' }, SAID)).toMatchObject({ ok: false, status: 422 })
  })

  it('amend_ticket refuses a missing, private or non-campaign target and writes nothing', async () => {
    await ticket('t', {}, 'held'); await record('plain-note-001'); await record('hidden-campaign-001', { visibility: 'private' })
    const before = await db.workTicket.findUnique({ where: { id: 't' } })
    for (const a of [{ campaign: 'nowhere-campaign-001' }, { campaign: 'plain-note-001' }, { campaign: 'hidden-campaign-001' }, { parent: 'nobody' }, { goal: 'career-y1' }])
      expect(await amend('t', a, SAID)).toMatchObject({ ok: false, status: 422 })
    expect(await db.workTicket.findUnique({ where: { id: 't' } })).toEqual(before)
  })

  it('replacing a goal that still resolves needs authority, then retires only the link this writer made', async () => {
    await goal('g2', 'k2'); await ticket('t', {}, 'held')
    await edges(['ticket:t', 'serves', 'goal:by-hand'])
    await writeTicketEdges(db, (await db.workTicket.findUnique({ where: { id: 't' } }))!)
    expect(await amend('t', { goal: 'g2' })).toMatchObject({ ok: false, status: 403 })
    expect(await amend('t', { goal: 'g2' }, SAID)).toMatchObject({ ok: true })
    expect(await live('ticket:t')).toEqual(['serves goal:by-hand', 'serves goal:g2'])
  })

  it('two amendments at once: one lands, the other is told to retry, and no authority check is skipped', async () => {
    await goal('g2', 'k2'); await goal('g3', 'k3'); await ticket('t', { contract: { goal: 'gone' } }, 'held')
    const both: any[] = await Promise.all([amend('t', { goal: 'g2' }), amend('t', { goal: 'g3' })])
    expect(both.filter(r => r.ok)).toHaveLength(1)
    expect(both.find(r => !r.ok)).toMatchObject({ status: 409 })
    const basis = (await db.workTicket.findUnique({ where: { id: 't' } }))!.basis as Row
    expect(basis.amendments).toHaveLength(1)
    expect(await amend('t', { goal: basis.contract.goal === 'g2' ? 'g3' : 'g2' })).toMatchObject({ ok: false, status: 403 })
  })

  it('a goal respelled by its other id is not a replacement and needs no authority', async () => {
    await goal('g2', 'k2'); await ticket('t', { contract: { goal: 'k2' } }, 'held')
    expect(await amend('t', { goal: 'g2' })).toMatchObject({ ok: true, changed: true })
  })

  it('breaking a ticket into quests keeps its campaign, and binding one keeps an older breakdown', async () => {
    await record('walkable-arcade-campaign-001'); await ticket('t', {}, 'held')
    await amend('t', { campaign: 'walkable-arcade-campaign-001' }, SAID)
    expect(await breakdownTicket(db, 't')).toMatchObject({ ok: true, already: false })
    const t = (await db.workTicket.findUnique({ where: { id: 't' } }))!
    expect(t.basis).toMatchObject({ campaign: 'record:walkable-arcade-campaign-001', breakdown: { quests: expect.any(Array) } })
    await writeTicketEdges(db, t)
    expect(await live('ticket:t')).toContain('serves record:walkable-arcade-campaign-001')
    await ticket('old', { campaign: { quests: ['q1'] } }, 'held')
    await amend('old', { campaign: 'walkable-arcade-campaign-001' }, SAID)
    expect((await db.workTicket.findUnique({ where: { id: 'old' } }))!.basis).toMatchObject({ campaign: 'record:walkable-arcade-campaign-001', breakdown: { quests: ['q1'] } })
  })

  it('a campaign that changes and changes back is receipted each time, and only a repeat replays', async () => {
    await ticket('t'); await record('a-campaign-001'); await record('b-campaign-001')
    const b = await begin('t')
    const to = async (c: string) => {
      const t: any = await db.workTicket.findUnique({ where: { id: 't' } })
      await db.workTicket.update({ where: { id: 't' }, data: { basis: { ...t.basis, campaign: `${c}-campaign-001` } } })
      const spy = await native(`${c}-campaign-001`); await pause()
      const r = (await resume(b)).context; spy?.mockRestore()
      return [r.campaign, r.reconcile.status, r.reconcile.replayed]
    }
    for (const c of ['a', 'b', 'a', 'b']) expect(await to(c)).toEqual([`${c}-campaign-001`, 'stale', false])
    expect(await to('b')).toEqual(['b-campaign-001', 'current', false])
    expect(await to('b')).toEqual(['b-campaign-001', 'current', true])
    expect((await receipts('t')).at(-1).evidence.inherited.campaign).toBe('b-campaign-001')
  })

  it('an unpublished native campaign reads as missing to a lane token, and resolved to the council', async () => {
    await record('draft-campaign-001'); const spy = await native('draft-campaign-001', 'DRAFT')
    await ticket('t', { campaign: 'draft-campaign-001' }); await ticket('t2', { campaign: 'draft-campaign-001' })
    const lane = await call('work_begin', { ticketId: 't', by: 'ctx-test' }, { via: 'lane-token', lane: 'freebuff' })
    expect(lane.context.collective).toMatchObject({ campaign: 'draft-campaign-001', native: { status: 'missing', id: null } })
    expect(JSON.stringify(lane)).not.toContain('native-draft-campaign-001')
    expect((await begin('t2')).context.collective.native).toMatchObject({ status: 'resolved', id: 'native-draft-campaign-001' })
    spy?.mockRestore()
  })

  it('a graph that never answers does not hold back the claim or its session key', async () => {
    await ticket('t')
    const spy = vi.spyOn(db.boardEdge, 'findMany').mockImplementation((() => new Promise(() => {})) as any)
    const b = await begin('t'); spy.mockRestore()
    expect(b.sessionKey).toBeTruthy()
    expect(b.context).toMatchObject({ status: 'unavailable' })
    expect((await resume(b)).context.status).toBe('reconciled')
  }, CONTEXT_READ_MS + 5000)

  it('terminal attribution does not see the execution lane', async () => {
    await db.workTicket.create({ data: { id: 'box', sourceKey: 'ctx/box', title: 'box', brief: 'b', lanes: ['box-execution'], lane: 'box-execution', state: 'done', basis: {} } })
    await expect(terminal('box')).rejects.toThrow('no-ticket')
    expect(await receipts('box')).toHaveLength(0)
  })

  it('Player Context: the live graph answers typed unresolved on both alignments, not a bare null', async () => {
    await playerContext()
    const b = await begin(PC)
    expect(b.context).toMatchObject({ status: 'reconciled', campaign: null, quest: null,
      collective: { status: 'unresolved', reason: 'the ticket has no parent or serves link to a campaign or quest' },
      personal: { status: 'unresolved', declared: 'career-y1', goal: null, reason: 'no LensGoal has this id or stable key' },
      reconcile: { status: 'unmapped', proposal: 'retain', changes: [], replayed: false } })
    expect(b.context.collective.citedOnly).toEqual(['record:player-aware-live-environment-contract-001', 'record:player-aware-live-remediation-001', 'ticket:cmxnnfphz00oekv9nhdoipfdv'])
    expect((await resume(b)).context.reconcile).toMatchObject({ replayed: true, receiptId: b.context.reconcile.receiptId })
    expect(await receipts(PC)).toHaveLength(1)
  })

  it('Player Context after an authorized repair: the child inherits through its parent ticket, and the goal stays apart', async () => {
    await playerContext()
    const b = await begin(PC)
    await record('heaven-campaign-001')
    await edges([`ticket:${PC}`, 'parent', 'ticket:cmxnnfphz00oekv9nhdoipfdv'], ['ticket:cmxnnfphz00oekv9nhdoipfdv', 'serves', 'record:heaven-campaign-001'])
    await pause()
    const r = await resume(b)
    expect(r.context).toMatchObject({ campaign: 'heaven-campaign-001', collective: { status: 'resolved', native: { status: 'missing', id: null } }, personal: { status: 'unresolved', goal: null } })
    // No native Campaign is bound, so the delta is shown and nothing is refreshed.
    expect(r.context.reconcile).toMatchObject({ status: 'unmapped', proposal: 'retain' })
    expect(r.context.reconcile.changes.map((c: Row) => c.kind)).toContain('campaign')
    const spy = await native('heaven-campaign-001'); await pause()
    const n = await resume(b)
    expect(n.context).toMatchObject({ collective: { native: { status: 'resolved', id: 'native-heaven-campaign-001' } }, reconcile: { status: 'stale', proposal: 'refresh_inheritance' } })
    await pause()
    expect((await resume(b)).context.reconcile).toMatchObject({ status: 'current', proposal: 'retain', changes: [] })
    spy?.mockRestore()
    const kept = await receipts(PC)
    expect(kept.map(k => k.evidence.delta.status)).toEqual(['unmapped', 'unmapped', 'stale', 'current'])
    expect(kept[2].evidence).toMatchObject({ schema: 'context-reconcile-1', before: null, inherited: { campaign: 'heaven-campaign-001' }, event: n.context.reconcile.event })
    expect(JSON.stringify(kept)).not.toMatch(/bounty|amount|vibeulon|payout/i)
  })

  it('campaign M1 to M2 plus a campaign inside it: nearest wins, the outer one is named', async () => {
    for (const c of ['living-engine-technical-debt-campaign-001', 'living-binding-capacity-campaign-001', 'walkable-infinite-arcade-campaign-001']) await record(c)
    await record('living-binding-capacity-m2-001', { kind: 'bar', barType: 'quest' }); await record('walkable-infinite-arcade-m1-001', { kind: 'bar', barType: 'quest' })
    await edges(['record:living-binding-capacity-campaign-001', 'parent', 'record:living-engine-technical-debt-campaign-001'],
      ['record:walkable-infinite-arcade-campaign-001', 'parent', 'record:living-binding-capacity-campaign-001'],
      ['record:living-binding-capacity-m2-001', 'parent', 'record:living-binding-capacity-campaign-001'], ['record:living-binding-capacity-m2-001', 'serves', 'record:living-binding-capacity-campaign-001'],
      ['record:walkable-infinite-arcade-m1-001', 'parent', 'record:walkable-infinite-arcade-campaign-001'], ['record:walkable-infinite-arcade-m1-001', 'serves', 'record:living-binding-capacity-campaign-001'],
      ['ticket:t-m2', 'parent', 'record:living-binding-capacity-m2-001'], ['ticket:t-arcade', 'parent', 'record:walkable-infinite-arcade-m1-001'])
    await ticket('t-m2'); await ticket('t-arcade')
    expect((await begin('t-m2')).context).toMatchObject({ campaign: 'living-binding-capacity-campaign-001', quest: 'living-binding-capacity-m2-001', personal: { status: 'resolved', goal: 'cmwnwho0800kzubo5r5ias89t' }, collective: { within: ['living-engine-technical-debt-campaign-001'] } })
    expect((await begin('t-arcade')).context).toMatchObject({ campaign: 'walkable-infinite-arcade-campaign-001', quest: 'walkable-infinite-arcade-m1-001', collective: { status: 'resolved' } })
  })

  it('explicit conflict: a declared campaign and the graph disagree, and nobody picks', async () => {
    await record('a-campaign-001'); await record('b-campaign-001')
    await ticket('t-conf', { campaign: 'a-campaign-001' }); await edges(['ticket:t-conf', 'serves', 'record:b-campaign-001'])
    const b = await begin('t-conf')
    expect(b.context).toMatchObject({ campaign: null, collective: { status: 'ambiguous', candidates: ['a-campaign-001', 'b-campaign-001'] }, reconcile: { status: 'conflict', proposal: 'defer' } })
  })

  it('a private campaign is unauthorized, leaks nothing, and is withdrawn from a context that held it', async () => {
    await record('p-campaign-001'); await ticket('t-priv'); await edges(['ticket:t-priv', 'serves', 'record:p-campaign-001'])
    const spy = await native('p-campaign-001')
    const b = await begin('t-priv')
    expect(b.context.reconcile.proposal).toBe('refresh_inheritance')
    await pause()
    await record('p-campaign-001', { visibility: 'private', title: 'HIDDEN TITLE' }); await pause()
    const r = await resume(b)
    expect(r.context).toMatchObject({ campaign: null, collective: { status: 'unauthorized', campaign: null }, reconcile: { status: 'unmapped', withheld: 1 } })
    expect(r.context.reconcile.changes.map((c: Row) => c.kind)).toContain('identity_withdrawn')
    expect(JSON.stringify(r)).not.toContain('HIDDEN TITLE')
    spy?.mockRestore()
  })

  it('a record that only mentions a campaign, a dangling id, prose and a loop never become identity', async () => {
    await record('campaign-milestone-accelerate-continuation-gate-001'); await ticket('t-gate'); await edges(['ticket:t-gate', 'serves', 'record:campaign-milestone-accelerate-continuation-gate-001'])
    expect((await begin('t-gate')).context.collective).toMatchObject({ status: 'unresolved', reason: 'the typed ancestry reaches no campaign' })
    await ticket('t-dang', { campaign: 'made-up-campaign-009', quest: 'Dress the village' })
    expect((await begin('t-dang')).context).toMatchObject({ campaign: null, quest: null, collective: { status: 'unresolved', reason: expect.stringContaining('made-up-campaign-009') } })
    await record('x-campaign-001'); await record('y-campaign-001'); await ticket('t-loop')
    await edges(['ticket:t-loop', 'serves', 'record:x-campaign-001'], ['record:x-campaign-001', 'parent', 'record:y-campaign-001'], ['record:y-campaign-001', 'parent', 'record:x-campaign-001'])
    expect((await begin('t-loop')).context.collective).toMatchObject({ status: 'ambiguous' })
  })

  it('an independent claim replays the same repair event; a retired link is seen; advance carries the context', async () => {
    await record('z-campaign-001'); await ticket('t-ind'); await edges(['ticket:t-ind', 'serves', 'record:z-campaign-001'])
    const one = await begin('t-ind')
    const adv = await call('work_advance', { sessionKey: one.sessionKey, claimId: one.claim.id, fencingToken: one.claim.fencingToken, summary: 'read it' })
    expect(adv.context).toMatchObject({ campaign: 'z-campaign-001', reconcile: { replayed: true } })
    await call('work_release', { sessionKey: one.sessionKey, claimId: one.claim.id, fencingToken: one.claim.fencingToken, exit: 'no-energy', reason: 'hand over' })
    const two = await begin('t-ind')
    expect(two.claim.id).not.toBe(one.claim.id)
    expect(two.context.reconcile).toMatchObject({ event: one.context.reconcile.event, replayed: false })
    await retire('ticket:t-ind', 'record:z-campaign-001')
    expect((await resume(two)).context).toMatchObject({ campaign: null, collective: { status: 'unresolved' } })
  })

  it('terminal attribution: the completed custody specimen stays unresolved and done, with no claim, award or reopened work', async () => {
    const id = 'cmxkv616n03tr2oehaql2w19d'
    await doneTicket(id, { contract: { goal: '' } })
    await record('portal-village-aesthetic-bar-foundry-001-receipt')
    await record('move-cmxkv616n03tr2oehaql2w19d-wakeup-2026-12-22-217a770364', { kind: 'bar', move: 'wakeUp', ticket: id, agent: 'claude', rulesVersion: 'npg-15/1' })
    // The live specimen has only an incoming citation: no typed ancestry and no goal binding.
    await edges(['record:portal-village-aesthetic-bar-foundry-001-receipt', 'cites', `ticket:${id}`])
    const before = await db.workTicket.findUnique({ where: { id } })
    const claims = await db.workLoopClaim.count({})
    const moves = await db.workLoopMove.count({})
    const edgeCount = await db.boardEdge.count({})
    const docCount = (await db.boardSave.findMany({})).length
    const goalCount = await db.lensGoal.count({})

    const first = await terminal(id)
    expect(first).toMatchObject({
      ok: true,
      ticket: { id, state: 'done', lane: 'freebuff', doneAt: DONE_AT.toISOString(), claimedBy: null },
      attribution: {
        schema: 'terminal-attribution-1',
        collective: { status: 'unresolved', campaign: null, quest: null, reason: 'the ticket has no parent or serves link to a campaign or quest' },
        personal: { status: 'unresolved', declared: null, goal: null, reason: 'the ticket names no goal' },
        historicalGoal: { status: 'unresolved', goal: null, eligibleForFutureWork: false },
        reconcile: { status: 'unmapped', proposal: 'retain', changes: [] },
        before: null, applied: false,
      },
      preserved: { reopened: false, claimed: false, executed: false, awarded: false },
      receipt: { replayed: false },
    })
    expect(first.attribution.reconcile.held).toContain('the ticket has no parent or serves link')

    const after = await db.workTicket.findUnique({ where: { id } })
    expect(after).toMatchObject({ state: 'done', claimedBy: null, attempts: before!.attempts, result: before!.result, lane: before!.lane })
    expect(+after!.doneAt!).toBe(+before!.doneAt!)
    expect(after!.basis).toEqual(before!.basis)
    expect(await db.workLoopClaim.count({})).toBe(claims)
    expect(await db.workLoopMove.count({})).toBe(moves)
    expect(await db.boardEdge.count({})).toBe(edgeCount)
    expect((await db.boardSave.findMany({})).length).toBe(docCount)
    expect(await db.lensGoal.count({})).toBe(goalCount)

    const kept = await receipts(id)
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ claimId: `terminal:${id}`, kind: 'context', tool: 'reconcile_terminal_attribution',
      idempotencyKey: `context:${first.attribution.event}` })
    expect(kept[0].evidence).toMatchObject({ schema: 'terminal-attribution-1', applied: false, inherited: null,
      preserved: { state: 'done', doneAt: DONE_AT.toISOString(), lane: 'freebuff', claimedBy: null } })
    expect(JSON.stringify(kept[0])).not.toMatch(/vibeulon|payout|bounty|amount/i)

    const second = await terminal(id)
    expect(second.attribution.event).toBe(first.attribution.event)
    expect(second.receipt).toEqual({ id: first.receipt.id, replayed: true })
    expect(await receipts(id)).toHaveLength(1)
  })

  it('terminal attribution resolves a closed goal as history only, proposes no refresh and preserves the ticket, claim and edges', async () => {
    const id = 't-terminal-history'
    await db.lensGoal.create({ data: { id: 'hist-goal', stableKey: 'hist-key', playerId: OWNER, lensId: 'l', domain: 'career', cadence: 'quarter', title: 'Title of hist-goal', status: 'superseded', supersededById: 'next-goal' } })
    await db.lensGoal.create({ data: { id: 'next-goal', stableKey: 'next-key', playerId: OWNER, lensId: 'l', domain: 'career', cadence: 'quarter', title: 'Title of next-goal' } })
    await doneTicket(id, { contract: { goal: 'hist-key' } })
    await record('terminal-campaign-001')
    await edges([`ticket:${id}`, 'serves', 'record:terminal-campaign-001'])
    const spy = await native('terminal-campaign-001')
    const claim = await db.workLoopClaim.create({ data: { id: 'claim-old', ticketId: id, sessionId: 's-old', playerId: OWNER, actor: 'old', lane: 'freebuff', claimant: 'old', fencingToken: 1, status: 'completed', claimedAt: DONE_AT, leaseUntil: DONE_AT, endedAt: DONE_AT, endReason: 'completed' } })
    await db.workLoopMove.create({ data: { id: 'move-old', claimId: claim.id, ticketId: id, move: 'showUp', ordinal: 5, status: 'done', summary: 'done' } })
    const before = await db.workTicket.findUnique({ where: { id } })
    const edgeCount = await db.boardEdge.count({})

    const first = await terminal(id)
    expect(first.attribution.collective).toMatchObject({ status: 'resolved', campaign: 'terminal-campaign-001', native: { status: 'resolved', id: 'native-terminal-campaign-001' } })
    expect(first.attribution.personal).toMatchObject({ status: 'resolved', declared: 'hist-key', goal: 'hist-goal', title: 'Title of hist-goal',
      eligibleForFutureWork: false, goalStatus: 'superseded', supersededBy: 'next-goal', historicalOnly: true })
    expect(first.attribution.personal.reason).toContain('historical identity only')
    expect(first.attribution.historicalGoal).toMatchObject({ status: 'resolved', goal: 'hist-goal', eligibleForFutureWork: false,
      goalStatus: 'superseded', supersededBy: 'next-goal', historicalOnly: true })
    // The delta is shown, but a terminal read records it and applies nothing.
    expect(first.attribution.reconcile.status).toBe('stale')
    expect(first.attribution.reconcile.proposal).toBe('refresh_inheritance')
    expect(first.attribution.reconcile.changes.map((c: Row) => c.kind).sort()).toEqual(['ancestor_added', 'campaign', 'personal_goal'])
    expect(first.attribution.applied).toBe(false)
    expect(first.preserved).toMatchObject({ reopened: false, claimed: false, executed: false, awarded: false })

    const after = await db.workTicket.findUnique({ where: { id } })
    expect(after).toMatchObject({ state: 'done', lane: before!.lane, claimedBy: before!.claimedBy, attempts: before!.attempts, result: before!.result })
    expect(+after!.doneAt!).toBe(+before!.doneAt!)
    expect(after!.basis).toEqual(before!.basis)
    expect((after!.basis as Row).contract.goal).toBe('hist-key')
    expect(await db.workLoopClaim.count({})).toBe(1)
    expect((await db.workLoopClaim.findUnique({ where: { id: 'claim-old' } }))?.status).toBe('completed')
    expect(await db.workLoopMove.count({})).toBe(1)
    expect((await db.workLoopMove.findUnique({ where: { id: 'move-old' } }))?.claimId).toBe('claim-old')
    expect(await db.boardEdge.count({})).toBe(edgeCount)
    expect(await db.boardEdge.findMany({ where: { fromNode: `ticket:${id}`, kind: 'serves' } })).toHaveLength(1)
    expect((await db.lensGoal.findUnique({ where: { id: 'hist-goal' } }))?.status).toBe('superseded')

    const kept = await receipts(id)
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ claimId: claim.id, sessionId: 's-old' })
    expect(kept[0].evidence).toMatchObject({ schema: 'terminal-attribution-1', applied: false, inherited: null })
    expect(kept[0].evidence.delta.proposal).toBe('refresh_inheritance')
    const second = await terminal(id)
    expect(second.attribution.event).toBe(first.attribution.event)
    expect(second.receipt).toEqual({ id: first.receipt.id, replayed: true })
    expect(await receipts(id)).toHaveLength(1)
    spy?.mockRestore()
  })

  it('terminal attribution keeps an unauthorized goal unauthorized, leaks no title and refuses a non-terminal ticket', async () => {
    const id = 't-terminal-private'
    await db.lensGoal.create({ data: { id: 'other-goal', stableKey: 'other-key', playerId: 'someone-else', lensId: 'l', domain: 'career', cadence: 'quarter', title: 'HIDDEN GOAL TITLE' } })
    await doneTicket(id, { contract: { goal: 'other-key' } })
    const r = await terminal(id)
    expect(r.attribution.personal).toMatchObject({ status: 'unauthorized', goal: null })
    expect(r.attribution.historicalGoal).toMatchObject({ status: 'unauthorized', goal: null, eligibleForFutureWork: false })
    expect(r.attribution.reconcile).toMatchObject({ status: 'unmapped', proposal: 'retain' })
    expect(JSON.stringify(r)).not.toContain('HIDDEN GOAL TITLE')
    expect(await receipts(id)).toHaveLength(1)

    await ticket('t-still-open')
    const refused = await callLoopMcpTool('reconcile_terminal_attribution', { ticketId: 't-still-open' }, { via: 'council-token' }, db)
    expect(refused!.isError).toBe(true)
    expect(JSON.parse(refused!.content[0].text)).toMatchObject({ ok: false, code: 'not-terminal', status: 409 })
    expect(await receipts('t-still-open')).toHaveLength(0)
  })

  it('two resumes at once keep one receipt, and a graph that cannot be read leaves the claim standing', async () => {
    await ticket('t-race'); const b = await begin('t-race')
    await goal('g2', 'g2-key'); const t: any = await db.workTicket.findUnique({ where: { id: 't-race' } })
    await db.workTicket.update({ where: { id: 't-race' }, data: { basis: { ...t.basis, contract: { ...CONTRACT, goal: 'g2-key' } } } })
    const both = await Promise.all([resume(b), resume(b)])
    expect(new Set(both.map(x => x.context.reconcile.receiptId)).size).toBe(1)
    expect(both[0].context.personal).toMatchObject({ status: 'resolved', goal: 'g2' })
    expect(await receipts('t-race')).toHaveLength(2)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = vi.spyOn(db.boardEdge, 'findMany').mockRejectedValue(new Error('store down') as never)
    expect((await resume(b))).toMatchObject({ claim: { id: b.claim.id }, context: { status: 'unavailable', campaign: null } })
    down.mockRestore(); quiet.mockRestore()
  })
})
