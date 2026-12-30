/**
 * The qualification path on a real PostgreSQL with the current schema: filed by a session with no database, held or routed,
 * claimed through the work loop, run, verified by another chat, and returned to the ticket that asked, for two campaigns.
 *   scripts/local/dev.sh run -- sh -c 'QUALIFICATION_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/lib/work/__tests__/qualification-db.test.ts'
 * It writes to the database it is given, so it takes a local host only.
 */
import { PrismaClient } from '@prisma/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { obligationKey, QUALIFICATION_RECIPES, receiptKey } from '../../../../scripts/box/capability-routing.mjs'
import { advanceLoopWork, beginLoopWork, type LoopWho } from '../loop'
import { claimTicket, pushTicket, retryTicket, returnLapsed, returnQualifications, steerTicket, unholdTicket } from '../queue'
import { hashOf, PROBE_TTL_MS, type Obligation } from '../queue-shared'

vi.mock('server-only', () => ({}))
const URL_ = process.env.QUALIFICATION_TEST_DATABASE_URL
const WHO = { via: 'council-token' } as LoopWho
const RID = 'postgres/local-build@1', RECIPE = (QUALIFICATION_RECIPES as Record<string, any>)[RID]
const GOAL = 'qdb-goal', MIN = 60_000
const CAMPAIGNS = { a: 'record:qdb-great-cultivation', b: 'record:qdb-desire-to-movement' }

describe.skipIf(!URL_)('qualification on real PostgreSQL', () => {
  let db: PrismaClient, db2: PrismaClient
  let T0: Date, n = 0
  const at = (min: number) => new Date(T0.getTime() + min * MIN)

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(URL_!).hostname)) throw new Error('local database only')
    db = new PrismaClient({ datasources: { db: { url: URL_ } } }); db2 = new PrismaClient({ datasources: { db: { url: URL_ } } })
  })
  afterAll(async () => { await clean(); await db.$disconnect(); await db2.$disconnect() })
  const clean = async () => {
    const mine = await db.workTicket.findMany({ where: { OR: [{ id: { startsWith: 'qdb' } }, { title: { startsWith: 'qdb ' } }] }, select: { id: true } })
    const ids = mine.map(t => t.id), claims = await db.workLoopClaim.findMany({ where: { ticketId: { in: ids } }, select: { id: true, sessionId: true } })
    await db.workLoopReceipt.deleteMany({ where: { ticketId: { in: ids } } })
    await db.workLoopMove.deleteMany({ where: { ticketId: { in: ids } } })
    await db.workLoopClaim.deleteMany({ where: { ticketId: { in: ids } } })
    await db.workLoopSession.deleteMany({ where: { id: { in: claims.map(c => c.sessionId) } } })
    await db.boardEdge.deleteMany({ where: { OR: ids.flatMap(id => [{ fromNode: `ticket:${id}` }, { toNode: `ticket:${id}` }]) } })
    await db.workTicket.deleteMany({ where: { id: { in: ids } } })
  }
  beforeEach(async () => {
    await clean(); n = 0
    T0 = new Date(Date.now() - 3 * 60 * MIN)
    vi.stubEnv('QUALIFICATION_GRANTS', `claude=${RID}`)
    await origin('qdba', CAMPAIGNS.a, { state: 'ready', attempts: 1, result: 'released: no PostgreSQL in that session' })
    await origin('qdbb', CAMPAIGNS.b, { state: 'held', attempts: 3, result: 'auto-held: claimed 3 times' })
  })
  afterEach(() => { vi.unstubAllEnvs() })

  const origin = async (id: string, campaign: string, over: object) => {
    await db.workTicket.create({ data: { id, sourceKey: `qdb/${id}`, title: `qdb origin ${id}`, brief: 'x', lanes: ['chatgpt'], lane: 'chatgpt',
      basis: { contract: { repo: 'johnair01/bars-engine', files: ['src/'], done: 'd', goal: GOAL }, keep: 'history' }, ...over } })
    await db.boardEdge.create({ data: { fromNode: `ticket:${id}`, toNode: campaign, kind: 'serves', source: 'ticket' } })
  }
  const obligation = (id = 'qdba', over: Record<string, unknown> = {}): Obligation => ({ version: 'qualification/v1',
    origin: { campaign_ref: id === 'qdba' ? CAMPAIGNS.a : CAMPAIGNS.b, ticket_ref: `ticket:${id}`, goal_ref: `goal:${GOAL}`, native_offer_ref: `next_move:${id}#root#wakeUp` },
    operation: 'postgres/verify@1', recipe: RID, recipe_digest: RECIPE.digest, target: { kind: 'git', repo: 'johnair01/bars-engine', revision: 'a'.repeat(40), schema_baseline: 'schema.prisma' },
    phase: 'component', privacy: 'public_fixture', isolation: 'disposable_db', checks: [{ check_id: 'hold-edges', min_assertions: 2 }], ...over }) as never
  // As post_ticket files it: words, and the obligation in the brief. No database, no lane named.
  const file = (o: Obligation) => pushTicket(db, { sourceKey: `qdb/${++n}`, title: `qdb qualify ${n}`, brief: `Qualify it.\n\n\`\`\`qualification\n${JSON.stringify(o)}\n\`\`\`\n`,
    basis: { rows: [], answer: '', label: '', steer: '', savedAt: '' } as never, lanes: ['claude'], explicitLanes: false })
  const plain = (lane: string) => db.workTicket.create({ data: { id: `qdbw${++n}`, sourceKey: `qdb/w${n}`, title: `qdb work ${n}`, brief: 'x', basis: { contract: { repo: 'a/b', files: ['x'], done: 'd', goal: GOAL } }, lanes: [lane], lane } })
  const begin = async (ticketId: string, now: Date) => {
    const r = await beginLoopWork(db, { ticketId, who: WHO, by: `qdb-chat-${++n}`, now, env: {} }); if (!r.ok) throw new Error(`${r.code}: ${r.error}`)
    return r
  }
  type Held = Awaited<ReturnType<typeof begin>>
  const advance = async (h: Held, evidence: Record<string, unknown>, now: Date) => {
    const r = await advanceLoopWork(db, { sessionKey: h.sessionKey, claimId: h.claim.id, fencingToken: h.claim.fencingToken, who: WHO, summary: 'ran it', evidence, now, env: {} })
    if (!r.ok) throw new Error(`${r.code}: ${r.error}`)
    return r.receipt.id
  }
  const probeOf = (over: Record<string, unknown> = {}) => ({ recipe: RID, recipe_digest: RECIPE.digest, isolation: 'disposable_db', environment: 'container-1', db: { host: '127.0.0.1', name: 'bars_probe' },
    revision: 'c'.repeat(40), tree: 'd'.repeat(40), commands: RECIPE.commands.map((command: string) => ({ command, exit: 0 })), ...over })
  const verdict = async (receipt: string, payload: string, now: Date, verified = true) =>
    advance(await begin((await plain('freebuff')).id, now), { qualificationVerdict: { receipt, payload, verified, evidence_ref: 'https://example.test/run' } }, now)
  /** A lane proves itself: a real claim, a probe on its receipt, and another chat's yes. */
  const prove = async (over: Record<string, unknown> = {}, from = 0) => {
    const p = probeOf(over), id = await advance(await begin((await plain('claude')).id, at(from)), { qualificationProbe: p }, at(from))
    return { id, verified: () => verdict(id, hashOf(p), at(from + 1)) }
  }
  const run = (o: Obligation, h: Held, over: Record<string, unknown> = {}, check: Record<string, unknown> = {}) => ({ request_key: obligationKey(o), start_receipt_ref: `loop-receipt:${h.receipt.id}`, route_id: 'lane:claude', principal: 'lane:claude',
    target: (o as any).target, recipe_digest: RECIPE.digest, isolation: 'disposable_db', actual_environment_ref: 'container-1', isolation_evidence_ref: 'log:dev.sh-up', ended_at: at(12).toISOString(), evidence_digest: 'e'.repeat(64),
    checks: [{ check_id: 'hold-edges', passed: 2, failed: 0, skipped: 0, exit_code: 0, evidence_ref: 'log:vitest', ...check }], ...over })
  const ticket = (id: string) => db.workTicket.findUniqueOrThrow({ where: { id } })
  const returnsOf = async (id: string) => ((await ticket(id)).basis as any).qualificationReturns ?? []
  const pass = (min: number) => returnQualifications(db, at(min))
  /** Prove the lane, file, claim and run; hand back what a verdict needs. */
  const ran = async (o: Obligation, over = {}, check = {}) => {
    await (await prove()).verified()
    const filed = await file(o); expect(filed.ticket).toMatchObject({ state: 'ready', lane: 'claude' })
    const h = await begin(filed.ticket.id, at(10)), body = run(o, h, over, check)
    const id = await advance(h, { qualification: body }, at(13))
    return { filed: filed.ticket.id, h, body, id, settle: () => verdict(id, receiptKey(body), at(14)) }
  }

  // pushTicket reads the wall clock, so the lane is proved in the last hours and every step below falls inside its window.
  it('holds an obligation until a lane is granted, probed and verified, naming each thing missing', async () => {
    vi.stubEnv('QUALIFICATION_GRANTS', '')
    const { ticket: t } = await file(obligation())
    expect(t).toMatchObject({ state: 'held', result: expect.stringContaining('claude:recipe-not-granted') })
    expect(await claimTicket(db, t.lane, 'w', new Date(), t.id)).toBeNull()
    vi.stubEnv('QUALIFICATION_GRANTS', `claude=${RID}`)
    const lift = async () => { await db.workTicket.update({ where: { id: t.id }, data: { lane: 'claude' } }); return unholdTicket(db, t.id) as Promise<any> }
    expect(await lift()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('claude:no-fresh-probe') })
    expect(await steerTicket(db, t.id, 'claude', 'x')).toMatchObject({ ok: false, status: 409 })
    const p = await prove()
    expect((await lift()).error).toContain('claude:probe-not-verified')
    await p.verified()
    expect(await lift()).toMatchObject({ ok: true, ticket: { state: 'ready', lane: 'claude' } })
    expect(await steerTicket(db, t.id, 'freebuff', 'x')).toMatchObject({ ok: false, error: expect.stringContaining('Steer it to claude') })
    await db.workTicket.update({ where: { id: t.id }, data: { state: 'failed' } })
    vi.stubEnv('QUALIFICATION_GRANTS', '')
    expect(await retryTicket(db, t.id, 'aar', 'x')).toMatchObject({ ok: false, status: 409 })
  })
  it('a chat cannot verify its own probe, a hosted database proves nothing, and a newer failure outranks an older pass', async () => {
    const p = probeOf(), h = await begin((await plain('claude')).id, at(0)), id = await advance(h, { qualificationProbe: p }, at(0))
    await advance(h, { qualificationVerdict: { receipt: id, payload: hashOf(p), verified: true, evidence_ref: 'x' } }, at(1))
    expect((await file(obligation())).ticket.result).toContain('probe-not-verified')
    await (await prove({ db: { host: 'db.prisma.io', name: 'postgres' } }, 3)).verified()
    expect((await file(obligation('qdba', { checks: [{ check_id: 'two', min_assertions: 1 }] }))).ticket.result).toContain('probe-not-on-a-disposable-local-database')
    await (await prove({}, 5)).verified(); await prove({ commands: [] }, 8)
    expect((await file(obligation('qdba', { checks: [{ check_id: 'three', min_assertions: 1 }] }))).ticket.result).toContain('probe-did-not-pass')
  })
  it('refuses a wrong campaign, goal, offer or recipe and private work a lane may not hold', async () => {
    await (await prove()).verified()
    const o = obligation() as any
    for (const [over, why] of [[{ origin: { ...o.origin, campaign_ref: CAMPAIGNS.b } }, 'origin-campaign-not-linked'], [{ origin: { ...o.origin, goal_ref: 'goal:other' } }, 'origin-serves-another-goal'],
      [{ origin: { ...o.origin, native_offer_ref: 'next_move:qdba#root#showUp' } }, 'native-offer-not-made'], [{ origin: { ...o.origin, ticket_ref: 'ticket:qdb-none' } }, 'origin-ticket-unknown'],
      [{ recipe_digest: 'f'.repeat(64) }, 'recipe-not-registered'], [{ recipe: 'postgres/other@1' }, 'recipe-not-registered'], [{ privacy: 'private' }, 'private_access_denied']] as const)
      expect((await file(obligation('qdba', over as never))).ticket, why).toMatchObject({ state: 'held', result: expect.stringContaining(why) })
  })
  it('files the same obligation once, and at pickup refuses proof that expired after filing', async () => {
    await (await prove()).verified()
    const first = await file(obligation()), again = await file(obligation())
    expect([first.created, again.created, again.ticket.id]).toEqual([true, false, first.ticket.id])
    const late = new Date(T0.getTime() + PROBE_TTL_MS + MIN)
    expect(await claimTicket(db, 'claude', 'late', late, first.ticket.id)).toBeNull()
    expect(await ticket(first.ticket.id)).toMatchObject({ state: 'held', attempts: 0, result: expect.stringContaining('claude:no-fresh-probe') })
  })
  it('two chats at once: one claim on one qualification', async () => {
    await (await prove()).verified()
    const { ticket: t } = await file(obligation())
    const got = await Promise.all([db, db2].map((d, i) => beginLoopWork(d, { ticketId: t.id, who: WHO, by: `race-${i}`, now: at(5), env: {} })))
    expect(got.filter(g => g.ok)).toHaveLength(1)
    expect((await ticket(t.id)).attempts).toBe(1)
  })
  it('returns a pass to its own campaign once, with the move the engine names, and changes nothing else', async () => {
    const o = obligation(), r = await ran(o), before = await ticket('qdba')
    expect(await pass(13)).toEqual([expect.objectContaining({ state: 'unverified', reasons: ['awaiting-independent-verdict'], written: false })])
    await r.settle()
    const both = (await Promise.all([returnQualifications(db, at(15)), returnQualifications(db2, at(15))])).flat()
    expect(both.filter(x => x.written)).toHaveLength(1)
    expect((await pass(16)).some(x => x.written)).toBe(false)
    expect(await returnsOf('qdba')).toEqual([expect.objectContaining({ from: `ticket:${r.filed}`, state: 'qualified', continuation: 'call_native_next_move', receipt: `loop-receipt:${r.id}`,
      request_key: obligationKey(o), receipt_key: receiptKey(r.body), nextMove: { frame: 'root', next: 'wakeUp' } })])
    const after = await ticket('qdba')
    expect([after.state, after.lane, after.attempts, after.result, (after.basis as any).keep]).toEqual([before.state, before.lane, before.attempts, before.result, 'history'])
    expect(await returnsOf('qdbb')).toEqual([])
    expect(await db.boardEdge.count({ where: { fromNode: `ticket:${r.filed}`, toNode: 'ticket:qdba', kind: 'cites', retiredAt: null } })).toBe(1)
  })
  it('returns a skipped check to the second campaign as a failure, and leaves its hold and three attempts standing', async () => {
    const r = await ran(obligation('qdbb'), {}, { skipped: 1 }); await r.settle()
    await returnLapsed(db, at(15))
    expect(await returnsOf('qdbb')).toEqual([expect.objectContaining({ state: 'failed_checks', reasons: ['hold-edges'], continuation: 'retain_obligation' })])
    expect(await ticket('qdbb')).toMatchObject({ state: 'held', attempts: 3, result: 'auto-held: claimed 3 times' })
    expect(await returnsOf('qdba')).toEqual([])
  })
  it.each([
    ['another revision', { target: { kind: 'git', repo: 'johnair01/bars-engine', revision: 'b'.repeat(40), schema_baseline: 'schema.prisma' } }, 'wrong_execution_scope'],
    ['another start', { start_receipt_ref: 'loop-receipt:other' }, 'wrong_receipt_origin'],
    ['another check', { checks: [{ check_id: 'green-ci', passed: 9, failed: 0, skipped: 0, exit_code: 0, evidence_ref: 'x' }] }, 'missing_or_unrequested_checks'],
  ])('writes nothing for a run of %s', async (_n, over, why) => {
    const r = await ran(obligation(), over); await r.settle()
    expect((await pass(15))[0]).toMatchObject({ state: 'unverified', reasons: expect.arrayContaining([why]), written: false })
    expect(await returnsOf('qdba')).toEqual([])
  })
  it('writes nothing once the grant is taken away, the verdict is taken back, or a newer claim holds the fence', async () => {
    const r = await ran(obligation()); await r.settle()
    vi.stubEnv('QUALIFICATION_GRANTS', '')
    expect((await pass(15))[0]).toMatchObject({ state: 'unverified', reasons: expect.arrayContaining(['claude:recipe-not-granted']) })
    vi.stubEnv('QUALIFICATION_GRANTS', `claude=${RID}`)
    await verdict(r.id, receiptKey(r.body), at(16), false)
    expect((await pass(17))[0].reasons).toEqual(['awaiting-independent-verdict'])
    await verdict(r.id, receiptKey(r.body), at(18))
    await returnLapsed(db, at(50))
    await db.workTicket.update({ where: { id: 'qdba' }, data: { basis: { contract: { goal: GOAL } } } })
    await begin(r.filed, at(51))
    expect((await pass(52))[0]).toMatchObject({ state: 'unverified', reasons: expect.arrayContaining(['unverified_evidence_or_authority']), written: false })
    expect(await returnsOf('qdba')).toEqual([])
  })
})
