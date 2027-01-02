import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  CHATGPT_CAPABILITIES, chatgptLaneGrant, claimChatgptWork, checkpointChatgptWork, completeChatgptWork,
  clientSha256, contextDigest, evidenceGaps, inheritChatgptContext, laneAvailability, laneGrant, laneOfTool, laneSession,
  releaseChatgptWork, renewChatgptWork, type LaneWho, GEMINI_ENROLLED_CLIENT_SHA256, workLaneGrant,
} from '../chatgpt-lane'
import { DEFAULT_LANES, LANES, laneTokenName, lanePullRefusal, parseExplicitLanes, routeLane } from '../lanes'

const CLIENT = 'chatgpt-connector-fixture'
const ENV = { CHATGPT_LANE_PLAYER_ID: 'test-admin', CHATGPT_LANE_CLIENT_SHA256: createHash('sha256').update(CLIENT).digest('hex') }
const WHO: LaneWho = { via: 'oauth', playerId: 'test-admin', clientId: CLIENT, scope: 'council' }
const NOW = new Date('2026-12-11T20:00:00Z')

type Row = Record<string, any>

function matches(t: Row, where: Row): boolean {
  if (!where) return true
  if (Array.isArray(where.AND)) return where.AND.every((w: Row) => matches(t, w))
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue
    if (k === 'lane' && v && typeof v === 'object' && 'not' in v) { if (t.lane === (v as Row).not) return false; continue }
    if (k === 'claimedBy' && v && typeof v === 'object' && 'not' in v) { if (t.claimedBy === (v as Row).not) return false; continue }
    if (k === 'state' && v && typeof v === 'object' && 'in' in v) { if (!(v as Row).in.includes(t.state)) return false; continue }
    if (k === 'leaseUntil' && v && typeof v === 'object') {
      const w = v as Row
      if (w.lt && !(t.leaseUntil instanceof Date && t.leaseUntil < w.lt)) return false
      if (w.lte && !(t.leaseUntil instanceof Date && t.leaseUntil <= w.lte)) return false
      if (w.gt && !(t.leaseUntil instanceof Date && t.leaseUntil > w.gt)) return false
      if (w.gte && !(t.leaseUntil instanceof Date && t.leaseUntil >= w.gte)) return false
      continue
    }
    if (k === 'updatedAt' && v && typeof v === 'object' && 'gte' in v) { if (!(t.updatedAt >= (v as Row).gte)) return false; continue }
    if (k === 'attempts' && v && typeof v === 'object' && 'gte' in v) { if (!(t.attempts >= (v as Row).gte)) return false; continue }
    if (t[k] !== v) return false
  }
  return true
}

function fakeDb(tickets: Row[], lanes: Row[] = []) {
  const tally = (rows: Row[], by: string[]) => {
    const m = new Map<string, Row>()
    for (const t of rows) {
      const key = by.map(b => String(t[b])).join('|')
      const e = m.get(key) ?? Object.fromEntries(by.map(b => [b, t[b]]))
      e._count = { _all: (e._count?._all ?? 0) + 1 }
      e._max = { updatedAt: t.updatedAt }
      m.set(key, e)
    }
    return [...m.values()]
  }
  const db: any = {
    workLane: {
      findUnique: async ({ where }: Row) => lanes.find(l => l.lane === where.lane) ?? null,
      findMany: async () => lanes.filter(l => l.dry),
      upsert: async ({ create }: Row) => { const i = lanes.findIndex(l => l.lane === create.lane); if (i >= 0) lanes[i] = { ...lanes[i], ...create }; else lanes.push(create) },
    },
    // No note is left on this work (notes.ts).
    workLoopClaim: { findFirst: async () => null },
    boardEdge: { findFirst: async () => null, findMany: async () => [] },
    workTicket: {
      findUnique: async ({ where }: Row) => tickets.find(t => matches(t, where)) ?? null,
      findFirst: async ({ where, orderBy }: Row) => {
        const rows = tickets.filter(t => matches(t, where))
        return rows.sort((a, b) => orderBy?.createdAt === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt)[0] ?? null
      },
      findMany: async ({ where }: Row) => tickets.filter(t => matches(t, where)),
      create: async ({ data }: Row) => {
        const t = { id: 't' + (tickets.length + 1), state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0,
          createdAt: new Date(NOW.getTime() + tickets.length), updatedAt: NOW, basis: {}, lanes: ['chatgpt'], ...data }
        tickets.push(t); return t
      },
      update: async ({ where, data }: Row) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); t.updatedAt = NOW; return t },
      updateMany: async ({ where, data }: Row) => { const hit = tickets.filter(t => matches(t, where)); hit.forEach(t => Object.assign(t, data)); return { count: hit.length } },
      count: async ({ where }: Row) => tickets.filter(t => matches(t, where)).length,
      groupBy: async ({ by, where }: Row) => tally(tickets.filter(t => matches(t, where)), by),
    },
    $queryRaw: async (_s: TemplateStringsArray, ...v: unknown[]) => {
      const lane = v[3] as string, id = v[4] as string | null
      const row = tickets.filter(t => t.lane === lane && t.state === 'ready' && (!id || t.id === id))
        .sort((a, b) => a.createdAt - b.createdAt)[0]
      if (!row) return []
      row.state = 'claimed'; row.claimedBy = v[0] as string; row.leaseUntil = v[1] as Date
      row.attempts += 1; row.updatedAt = v[2] as Date
      return [row]
    },
  }
  return { db: db as never, tickets, lanes }
}

/** A successful claim, for the assertions below; the union also carries an empty-deck answer. */
type ClaimOk = { ok: true; claim: { claimId: string; fencingToken: number; claimant: string } }
const claimOf = (r: unknown): ClaimOk => r as ClaimOk

type ContextOk = { ok: true; checkpoints: { summary: string }[]; contextDigest: string; withheld: number; filing: string }
const contextOf = (r: unknown): ContextOk => r as ContextOk

const ticket = (over: Row = {}): Row => ({
  id: 't1', title: 'Q03.1 Recover Qualification', brief: 'Recover the qualification quest.', basis: { rows: ['q03-1'] },
  lane: 'chatgpt', lanes: ['chatgpt'], state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0,
  createdAt: new Date('2026-12-11T19:00:00Z'), updatedAt: NOW, result: null, ...over,
})

describe('Admission', () => {
  it('takes the lane only for the allowlisted OAuth principal', () => {
    expect(chatgptLaneGrant(WHO, ENV)).toMatchObject({ lane: 'chatgpt', claimant: 'chatgpt:test-admin' })
    for (const who of [
      { ...WHO, via: 'council-token' },
      { ...WHO, scope: 'council:read' },
      { ...WHO, playerId: 'someone-else' },
      { ...WHO, clientId: 'another-client' },
    ] as LaneWho[]) expect(chatgptLaneGrant(who, ENV)).toBeNull()
    expect(chatgptLaneGrant(WHO, {})).toBeNull()
  })

  it('refuses a claim from a caller that is not the lane, and writes nothing', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const r = await claimChatgptWork(db, { who: { via: 'council-token' }, now: NOW, env: ENV })
    expect(r).toMatchObject({ ok: false, status: 403, reason: 'unauthorized-lane-identity' })
    expect(tickets[0].state).toBe('ready')
  })

  it('claims the named ticket and attributes it to the principal', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const r = await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(claimOf(r).claim.claimant).toBe('chatgpt:test-admin')
    expect(claimOf(r).claim.fencingToken).toBe(1)
    expect(tickets[0]).toMatchObject({ state: 'claimed', claimedBy: 'chatgpt:test-admin', attempts: 1 })
  })

  it('refuses a dark lane and an unsupported capability', async () => {
    const dark = fakeDb([ticket()], [{ lane: 'chatgpt', dry: true, dryUntil: null, updatedAt: NOW }])
    expect(await claimChatgptWork(dark.db, { who: WHO, now: NOW, env: ENV }))
      .toMatchObject({ ok: false, status: 409, reason: 'lane-dark' })

    const unsupported = fakeDb([ticket({ basis: { rows: [], capabilities: ['claim', 'deploy-production'] } })])
    expect(await claimChatgptWork(unsupported.db, { who: WHO, ticketId: 't1', now: NOW, env: ENV }))
      .toMatchObject({ ok: false, reason: 'unsupported-capability' })
    expect(unsupported.tickets[0].state).toBe('ready')
  })

  it('reports the interactive lane apart from the unattended ones', async () => {
    const { db } = fakeDb([], [
      { lane: 'claude', dry: false, dryUntil: null, updatedAt: NOW },
      { lane: 'chatgpt', dry: true, dryUntil: null, updatedAt: NOW },
    ])
    const r = await laneAvailability(db, NOW)
    const by = Object.fromEntries(r.lanes.map(l => [l.lane, l]))
    expect(by.chatgpt).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true, lit: false, available: false })
    expect(by.claude).toMatchObject({ kind: 'unattended', requiresOwnIdentity: false, lit: true, available: true })
    expect(CHATGPT_CAPABILITIES).toContain('checkpoint')
  })

  it('reports the FreeMilk lane as an attended pull lane, always open with no heartbeat needed', async () => {
    expect(LANES).toContain('freemilk')
    const { db } = fakeDb([], [
      { lane: 'freemilk', dry: true, dryUntil: new Date(NOW.getTime() + 3_600_000), note: null, updatedAt: NOW },
      { lane: 'freebuff', dry: false, dryUntil: null, note: null, updatedAt: NOW },
    ])
    const by = Object.fromEntries((await laneAvailability(db, NOW)).lanes.map(l => [l.lane, l]))
    expect(by.freemilk).toMatchObject({ kind: 'attended', lit: true, available: true, requiresOwnIdentity: false, needsHeartbeat: false })
    expect(by.freemilk.note).toContain('Attended pull lane')
    expect(by.freebuff).toMatchObject({ kind: 'attended', lit: true, needsHeartbeat: false })
  })

  it('reads DeepAI unlit when no worker has beaten, the same fact worker_health reports', async () => {
    const { db } = fakeDb([], [
      { lane: 'deepai', dry: false, dryUntil: null, note: null, updatedAt: NOW },
      { lane: 'zo', dry: false, dryUntil: null, note: 'beat', updatedAt: NOW },
    ])
    const by = Object.fromEntries((await laneAvailability(db, NOW)).lanes.map(l => [l.lane, l]))
    expect(by.deepai).toMatchObject({ lit: false, available: false, needsHeartbeat: true, lastBeatAt: null })
    expect(by.zo).toMatchObject({ needsHeartbeat: false })
  })
})

describe('Continuity', () => {
  it('lets exactly one claim hold a ticket and treats a repeat as the same claim', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const [a, b] = await Promise.all([
      claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV }),
      claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV }),
    ])
    expect(a.ok && b.ok).toBe(true)
    // Exactly one of two racing claims wins the ticket; the other reads an empty deck and claims nothing.
    const winners = [a, b].filter(r => r.ok && 'claim' in r)
    expect(winners).toHaveLength(1)
    expect(tickets.filter(t => t.state === 'claimed')).toHaveLength(1)
    expect(tickets[0].attempts).toBe(1)
    // A later conversation holding the same identity resumes that one claim instead of making a second.
    const again = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV }))
    expect(again.claim.claimId).toBe(claimOf(winners[0]).claim.claimId)
  })

  it('keeps a checkpoint after the session ends and reads it in another conversation', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const claim = await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })
    const c = claimOf(claim).claim
    const cp = await checkpointChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, summary: 'Recovered the Q03.1 fixture and read its ticket.', revision: 'b0f820d', now: NOW, env: ENV })
    expect(cp).toMatchObject({ ok: true, checkpoints: 1 })

    // The claim ends with the conversation; the next conversation reads the durable context before claiming again.
    const released = await releaseChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, now: NOW, env: ENV })
    expect(released).toMatchObject({ ok: true, state: 'ready' })
    const inherited = contextOf(await inheritChatgptContext(db, { who: WHO, ticketId: 't1', env: ENV }))
    expect(inherited.checkpoints.map(x => x.summary)).toEqual([
      'Recovered the Q03.1 fixture and read its ticket.',
    ])
    expect(inherited.contextDigest).toBe(contextDigest([...laneSession(tickets[0].basis)!.checkpoints]))
  })

  it('tells the lane to file evidence as a record, not a causes row', async () => {
    const { db } = fakeDb([ticket()])
    const inherited = contextOf(await inheritChatgptContext(db, { who: WHO, ticketId: 't1', env: ENV }))
    expect(inherited.filing).toContain('post_board_docs')
    expect(inherited.filing).toContain('records')
    expect(inherited.filing).toContain('2026-12-21')
  })

  it('renews the lease and refuses renewal from a stale fence', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const claim = await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })
    const c = claimOf(claim).claim
    const later = new Date(NOW.getTime() + 60_000)
    const r = await renewChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, now: later, env: ENV })
    expect(r.ok).toBe(true)
    expect(tickets[0].leaseUntil > later).toBe(true)

    const stale = await renewChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken + 1, now: later, env: ENV })
    expect(stale).toMatchObject({ ok: false, reason: 'stale-fencing-token' })
  })

  it('recovers a dormant claim with a new fence and refuses the expired claimant', async () => {
    const expired = new Date(NOW.getTime() - 60 * 60 * 1000)
    const { db, tickets } = fakeDb([ticket({ state: 'claimed', claimedBy: 'chatgpt:test-admin', leaseUntil: expired, attempts: 1,
      basis: { laneSession: { claimId: 'old-claim', fencingToken: 1, claimant: 'chatgpt:test-admin', principal: 'test-admin',
        clientHash: 'x', claimedAt: expired.toISOString(), leaseUntil: expired.toISOString(), renewals: 0, checkpoints: [] } } })])
    const before = await completeChatgptWork(db, { who: WHO, ticketId: 't1', claimId: 'old-claim', fencingToken: 1, now: NOW, env: ENV,
      evidence: { revision: 'b0f820d', summary: 'late', commands: [{ command: 'npm test', exit: 0 }] } })
    expect(before).toMatchObject({ ok: false, reason: 'expired-claim' })

    const claim = await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })
    expect(claim.ok).toBe(true)
    expect(claimOf(claim).claim.fencingToken).toBe(2)
    expect(claimOf(claim).claim.claimId).not.toBe('old-claim')
    expect(tickets[0].state).toBe('claimed')

    const old = await checkpointChatgptWork(db, { who: WHO, ticketId: 't1', claimId: 'old-claim', fencingToken: 1,
      summary: 'the recovered claimant must not mutate it', now: NOW, env: ENV })
    expect(old).toMatchObject({ ok: false, reason: 'wrong-claim' })
    // The old fencing token under the new claim id is still refused: the fence moved even though the identity did not.
    const staleFence = await checkpointChatgptWork(db, { who: WHO, ticketId: 't1', claimId: claimOf(claim).claim.claimId, fencingToken: 1,
      summary: 'stale fence', now: NOW, env: ENV })
    expect(staleFence).toMatchObject({ ok: false, reason: 'stale-fencing-token' })
    const oldDone = await completeChatgptWork(db, { who: WHO, ticketId: 't1', claimId: 'old-claim', fencingToken: 1, now: NOW, env: ENV,
      evidence: { revision: 'b0f820d', summary: 'old claimant completes recovered work', commands: [{ command: 'npm test', exit: 0 }] } })
    expect(oldDone).toMatchObject({ ok: false, reason: 'wrong-claim' })
  })

  it('withholds a private checkpoint from an authorized successor of another principal', async () => {
    const other = 'test-admin-2'
    const env2 = { ...ENV, CHATGPT_LANE_PLAYER_ID: other }
    const who2: LaneWho = { ...WHO, playerId: other }
    const { db } = fakeDb([ticket()])
    const c = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })).claim
    await checkpointChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, summary: 'public step', now: NOW, env: ENV })
    await checkpointChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, summary: 'private scratch', private: true, now: NOW, env: ENV })
    const mine = contextOf(await inheritChatgptContext(db, { who: WHO, ticketId: 't1', env: ENV }))
    const theirs = contextOf(await inheritChatgptContext(db, { who: who2, ticketId: 't1', env: env2 }))
    expect(mine.checkpoints).toHaveLength(2)
    expect(theirs.checkpoints.map(x => x.summary)).toEqual(['public step'])
    expect(theirs.withheld).toBe(1)
  })
})

describe('Completion', () => {
  it('refuses evidence that names no revision or no test result', () => {
    expect(evidenceGaps({ summary: 'done' })).toContain('revision (7 to 40 hex characters)')
    expect(evidenceGaps({ revision: 'b0f820d', summary: 'done', commands: [{ command: 'npm test', exit: 1 }] }))
      .toContain('every command must exit 0')
    expect(evidenceGaps({ revision: 'b0f820d', summary: 'done', commands: [{ command: 'npm test', exit: 0 }] })).toEqual([])
  })

  it('completes with a receipt that names the lane, and a repeat writes nothing', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const c = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })).claim
    const evidence = { revision: 'b0f820d', summary: 'The lane claim, checkpoint and completion ran on the exact revision.',
      commands: [{ command: 'npx vitest run chatgpt-lane', exit: 0 }] }
    const done = await completeChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, now: NOW, env: ENV, evidence }) as { ok: true; receipt: { completedAt: string; lane: string; principal: string; revision: string } }
    expect(done.receipt).toMatchObject({ lane: 'chatgpt', principal: 'test-admin', revision: 'b0f820d' })
    expect(tickets[0]).toMatchObject({ state: 'done' })
    expect(JSON.parse(tickets[0].result as string).claimId).toBe(c.claimId)

    const again = await completeChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, now: new Date(NOW.getTime() + 1000), env: ENV, evidence })
    expect(again).toMatchObject({ ok: true, alreadyDone: true })
    expect((again as { receipt: { completedAt: string } }).receipt.completedAt).toBe(done.receipt.completedAt)
    expect(tickets).toHaveLength(1)
  })

  it('refuses completion without valid evidence and leaves the ticket claimed', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const c = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })).claim
    const r = await completeChatgptWork(db, { who: WHO, ticketId: 't1', claimId: c.claimId,
      fencingToken: c.fencingToken, now: NOW, env: ENV, evidence: { summary: 'no revision' } })
    expect(r).toMatchObject({ ok: false, status: 400, reason: 'invalid-evidence' })
    expect(tickets[0].state).toBe('claimed')
  })

  it('gates a typed practice at the checkpoint boundary: reject writes nothing, valid steps and flags are kept', async () => {
    const { db, tickets } = fakeDb([ticket()])
    const claim = await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })
    const c = claimOf(claim).claim
    const base = { who: WHO, ticketId: 't1', claimId: c.claimId, fencingToken: c.fencingToken, now: NOW, env: ENV }
    // The premature Grow Up: no Wake Up recovered anything.
    const premature = await checkpointChatgptWork(db, { ...base, summary: 'Proposing a new runner.', practice: { move: 'Grow Up', mode: 'observation' } })
    expect(premature).toMatchObject({ ok: false, status: 422, reason: 'invalid-practice' })
    expect(laneSession(tickets[0].basis)!.checkpoints).toHaveLength(0)
    // Not shaped like a practice at all.
    expect(await checkpointChatgptWork(db, { ...base, summary: 'x', practice: { move: 'Accelerate' } })).toMatchObject({ ok: false, status: 400, reason: 'invalid-practice' })
    // Valid: Wake Up recovers, then Open Up executes with a revision the claim checkpointed.
    expect(await checkpointChatgptWork(db, { ...base, summary: 'Recovered.', practice: { move: 'Wake Up', mode: 'observation', recovered: ['accelerate-practice-003'] } })).toMatchObject({ ok: true })
    const exec = await checkpointChatgptWork(db, { ...base, summary: 'Built it.', revision: 'b0f820d',
      practice: { move: 'Open Up', mode: 'execution', receipt: { revision: 'b0f820d', outcome: 'success' } } })
    expect(exec).toMatchObject({ ok: true, checkpoints: 2 })
    // A receipt revision the claim never checkpointed is a fabricated receipt.
    const fake = await checkpointChatgptWork(db, { ...base, summary: 'Done.', practice: { move: 'Clean Up', mode: 'execution', receipt: { revision: 'deadbeef', outcome: 'success' } } })
    expect(fake).toMatchObject({ ok: false, reason: 'invalid-practice' })
    // A flag does not block, and it stays on the checkpoint.
    const flagged = await checkpointChatgptWork(db, { ...base, summary: 'Looked again.', practice: { move: 'Open Up', mode: 'observation', receipt: { outcome: 'success' } } })
    expect(flagged).toMatchObject({ ok: true })
    expect(laneSession(tickets[0].basis)!.checkpoints[2].flags?.[0].rule).toBe('observation-claims-execution')
  })

  it('holds an Implementation to the ticket, its logged moves and the budget the first run bound, across claims', async () => {
    const contract = { repo: 'johnair01/bars-engine', files: ['src/lib/work/'], done: 'd', goal: 'g' }
    const { db, tickets } = fakeDb([ticket({ basis: { contract } })])
    const moves: Row = { 'move-t1-showup-1': 'showUp', 'move-t1-showup-2': 'showUp' }
    const moveReader = async () => (id: string) => moves[id] ?? null
    const claim = async () => {
      const c = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env: ENV })).claim
      return { who: WHO, ticketId: 't1', claimId: c.claimId, fencingToken: c.fencingToken, now: NOW, env: ENV }
    }
    const { base: run } = JSON.parse(readFileSync('backend/tests/test_contracts/fixtures/implementation_runs.json', 'utf8')) as { base: Row }
    const send = (on: Row, implementation: Row, revision = 'b0f820d') => checkpointChatgptWork(db, { ...on, moveReader, summary: 'A round.', revision,
      practice: { move: 'Show Up', mode: 'execution', receipt: { revision, outcome: 'success' }, implementation } } as never)
    const evidence = { summary: 'Done.', revision: 'b0f820d', commands: [{ command: 'npm test', exit: 0 }] }
    let on = await claim()

    // Refused, and nothing is written: outside the contract, a receipt no move wrote, and a run that accepts itself.
    for (const bad of [{ target: { ...run.target, paths: ['src/lib/pay/'] }, rounds: [{ ...run.rounds[0], touched: ['src/lib/pay/a.ts'] }] },
      { rounds: [{ ...run.rounds[0], actions: [{ ...run.rounds[0].actions[0], receipt_id: 'move-made-up' }] }] }, { exit: 'accepted' }])
      expect(await send(on, { ...run, ...bad })).toMatchObject({ ok: false, status: 422, reason: 'invalid-practice' })
    expect(laneSession(tickets[0].basis)!.checkpoints).toHaveLength(0)

    // One round of two, stopped short. The ticket cannot be called finished on it.
    const short = { ...run, exit: 'obstructed', exit_detail: 'the receiver is down' }
    expect(await send(on, short)).toMatchObject({ ok: true, checkpoints: 1 })
    expect(await completeChatgptWork(db, { ...on, evidence } as never)).toMatchObject({ ok: false, status: 409, reason: 'invalid-evidence' })
    expect(tickets[0].state).toBe('claimed')

    // A new claim inherits the rounds and the budget: starting over is refused, going on is not.
    await releaseChatgptWork(db, on)
    on = await claim()
    const again = { ...run.rounds[0], before: 'b0f820d', after: 'c0f820d', actions: [{ ...run.rounds[0].actions[0], receipt_id: 'move-t1-showup-2' }] }
    expect(await send(on, run)).toMatchObject({ ok: false, reason: 'invalid-practice' })
    const going = { ...run, previous_run_receipt: 'checkpoint:1', prior_rounds: run.rounds, rounds: [again] }
    expect(await send(on, { ...going, budget: { ...run.budget, max_rounds: 5 } }, 'c0f820d')).toMatchObject({ ok: false, reason: 'invalid-practice' })
    expect(await send(on, going, 'c0f820d')).toMatchObject({ ok: true, checkpoints: 2 })
    expect(tickets[0].state).toBe('claimed')
    expect(await completeChatgptWork(db, { ...on, evidence: { ...evidence, revision: 'c0f820d' } } as never)).toMatchObject({ ok: true, state: 'done' })
  })
})

describe('The claude-team lane (Claude Team account, 2026-12-15)', () => {
  const TEAM_CLIENT = 'https://claude.ai/oauth/mcp-oauth-client-metadata'
  const TEAM_PLAYER = 'team-admin'
  const TEAM: LaneWho = { via: 'oauth', playerId: TEAM_PLAYER, clientId: TEAM_CLIENT, scope: 'council' }
  const TEAM_ENV = { ...ENV, CLAUDE_TEAM_LANE_PLAYER_ID: TEAM_PLAYER, CLAUDE_TEAM_LANE_CLIENT_SHA256: clientSha256(TEAM_CLIENT) }
  const teamTicket = (over: Row = {}) => ticket({ lane: 'claude-team', lanes: ['claude-team'], ...over })

  it('admits only its own allowlist, never the ChatGPT one', () => {
    expect(laneGrant('claude-team', TEAM, TEAM_ENV)).toMatchObject({ lane: 'claude-team', claimant: 'claude-team:team-admin' })
    expect(laneGrant('claude-team', WHO, TEAM_ENV)).toBeNull()
    expect(laneGrant('chatgpt', TEAM, TEAM_ENV)).toBeNull()
    expect(laneGrant('claude-team', TEAM, ENV)).toBeNull()
    expect(laneGrant('claude-team', { ...TEAM, scope: 'council:read' }, TEAM_ENV)).toBeNull()
    expect(laneGrant('claude-team', { via: 'council-token' }, TEAM_ENV)).toBeNull()
  })

  it('takes a list of client hashes, and one malformed entry closes the lane', () => {
    const two = { ...TEAM_ENV, CLAUDE_TEAM_LANE_CLIENT_SHA256: `${clientSha256('cli-on-mac')}, ${clientSha256(TEAM_CLIENT)}` }
    expect(laneGrant('claude-team', TEAM, two)).not.toBeNull()
    expect(laneGrant('claude-team', { ...TEAM, clientId: 'cli-on-mac' }, two)).not.toBeNull()
    expect(laneGrant('claude-team', TEAM, { ...two, CLAUDE_TEAM_LANE_CLIENT_SHA256: `${clientSha256(TEAM_CLIENT)},nothex` })).toBeNull()
  })

  it('claims, checkpoints and completes in its own lane with a receipt that names it', async () => {
    const { db, tickets } = fakeDb([teamTicket()])
    const c = claimOf(await claimChatgptWork(db, { lane: 'claude-team', who: TEAM, ticketId: 't1', now: NOW, env: TEAM_ENV })).claim
    expect(c.claimant).toBe('claude-team:team-admin')
    expect(tickets[0]).toMatchObject({ state: 'claimed', claimedBy: 'claude-team:team-admin' })
    const fence = { lane: 'claude-team' as const, who: TEAM, ticketId: 't1', claimId: c.claimId, fencingToken: c.fencingToken, now: NOW, env: TEAM_ENV }
    expect(await checkpointChatgptWork(db, { ...fence, summary: 'first step' })).toMatchObject({ ok: true })
    expect(contextOf(await inheritChatgptContext(db, { lane: 'claude-team', who: TEAM, ticketId: 't1', env: TEAM_ENV })).checkpoints)
      .toHaveLength(1)
    const done = await completeChatgptWork(db, { ...fence, evidence: { revision: 'b0f820d', summary: 'built',
      commands: [{ command: 'npx vitest run', exit: 0 }] } })
    expect(done).toMatchObject({ ok: true, receipt: { lane: 'claude-team', principal: 'team-admin' } })
  })

  it('keeps the two lanes apart even for the same person', async () => {
    const same = { ...TEAM_ENV, CLAUDE_TEAM_LANE_PLAYER_ID: 'test-admin', CLAUDE_TEAM_LANE_CLIENT_SHA256: ENV.CHATGPT_LANE_CLIENT_SHA256 }
    const { db, tickets } = fakeDb([ticket(), teamTicket({ id: 't2' })])
    expect(await claimChatgptWork(db, { lane: 'claude-team', who: WHO, ticketId: 't1', now: NOW, env: same }))
      .toMatchObject({ ok: false, reason: 'not-claude-team-lane' })
    const c = claimOf(await claimChatgptWork(db, { lane: 'claude-team', who: WHO, ticketId: 't2', now: NOW, env: same })).claim
    expect(await renewChatgptWork(db, { who: WHO, ticketId: 't2', claimId: c.claimId, fencingToken: c.fencingToken, now: NOW, env: same }))
      .toMatchObject({ ok: false, reason: 'not-chatgpt-lane' })
    expect(tickets[0].state).toBe('ready')
  })

  it('is read as interactive, needs its own identity, and names its claim tool', async () => {
    const { db } = fakeDb([], [{ lane: 'claude-team', dry: false, dryUntil: null, updatedAt: NOW }])
    const by = Object.fromEntries((await laneAvailability(db, NOW)).lanes.map(l => [l.lane, l]))
    expect(by['claude-team']).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true, lit: true })
    expect(by['claude-team'].note).toContain('claude_team_claim')
    expect(laneOfTool('claude_team_claim')).toBe('claude-team')
    expect(laneOfTool('chatgpt_claim')).toBe('chatgpt')
    expect(laneOfTool('post_rows')).toBeNull()
  })

  it('is never pulled by a token, never routed by overflow, and taken when named', () => {
    expect(LANES).toContain('claude-team')
    expect(DEFAULT_LANES).not.toContain('claude-team')
    expect(laneTokenName('claude-team')).toBe('WORK_TOKEN_CLAUDE_TEAM')
    expect(lanePullRefusal('claude-team', 'council')).toContain('claude_team_claim')
    expect(lanePullRefusal('claude-team', 'lane')).toContain('claude_team_claim')
    const lit = new Set(LANES)
    expect(routeLane(['claude'], lit, { claude: 99, freebuff: 99, deepai: 99, calrunian: 0, chatgpt: 0, 'claude-team': 0 })?.lane)
      .not.toBe('claude-team')
    expect(routeLane(['claude-team', 'claude'], lit, {})?.lane).toBe('claude')
    expect(routeLane(['claude-team'], lit, {}, 20, 'build', true)).toMatchObject({ lane: 'claude-team', reason: 'order' })
    expect(routeLane(['claude-team', 'claude'], lit, {}, 20, 'build', true)).toMatchObject({ lane: 'claude-team', reason: 'order' })
    expect(routeLane(['claude-team', 'claude'], new Set(['claude']), {}, 20, 'build', true)).toMatchObject({ lane: 'claude' })
    expect(parseExplicitLanes(['claude-team'])).toMatchObject({ ok: true, lanes: ['claude-team'], explicit: true })
  })
})

describe('The gemini lane (Gemini Council Board chat, 2026-12-20)', () => {
  // The enrolled Google client's id is not ours to hold, so the enrolled-client checks pass its hash as whoami read it.
  const GOOGLE: LaneWho = { via: 'oauth', playerId: 'test-admin', clientId: 'google-oauth-client', scope: 'council' }
  const GEM = GEMINI_ENROLLED_CLIENT_SHA256
  // A Gemini session the tests can sign in with: its own client, allowlisted through the settings.
  const GEM_CLIENT = 'gemini-fixture-client'
  const GEMINI: LaneWho = { via: 'oauth', playerId: 'test-admin', clientId: GEM_CLIENT, scope: 'council' }
  const GEM_ENV = { ...ENV, GEMINI_LANE_CLIENT_SHA256: clientSha256(GEM_CLIENT) }
  const gemTicket = (over: Row = {}) => ticket({ lane: 'gemini', lanes: ['gemini'], ...over })

  it('resolves the enrolled Google client to the gemini lane, with no settings at all', () => {
    expect(GEM).toBe('eb0084f2f5fe6f4df28dd284605c930377377b62f038663f67e00c962a06b069')
    expect(laneGrant('gemini', GOOGLE, {}, GEM)).toMatchObject({ lane: 'gemini', claimant: 'gemini:test-admin', clientHash: GEM })
    expect(workLaneGrant(GOOGLE, {}, GEM)?.lane).toBe('gemini')
    expect(workLaneGrant(GOOGLE, ENV, GEM)?.lane).toBe('gemini')
  })

  it('admits the enrolled client only as its own player, with a council grant, and in no other lane', () => {
    expect(laneGrant('gemini', { ...GOOGLE, playerId: 'someone-else' }, {}, GEM)).toBeNull()
    expect(laneGrant('gemini', { ...GOOGLE, scope: 'council:read' }, {}, GEM)).toBeNull()
    expect(laneGrant('gemini', { via: 'council-token' }, {}, GEM)).toBeNull()
    expect(laneGrant('gemini', GOOGLE, {})).toBeNull()
    expect(laneGrant('gemini', GOOGLE, { GEMINI_LANE_PLAYER_ID: 'someone-else' }, GEM)).toBeNull()
    expect(laneGrant('gemini', GOOGLE, { GEMINI_LANE_CLIENT_SHA256: 'nothex' }, GEM)).toBeNull()
    expect(laneGrant('chatgpt', GOOGLE, ENV, GEM)).toBeNull()
    expect(laneGrant('claude-team', GOOGLE, { CLAUDE_TEAM_LANE_PLAYER_ID: 'test-admin', CLAUDE_TEAM_LANE_CLIENT_SHA256: clientSha256('x') }, GEM)).toBeNull()
    // The ChatGPT client resolves to chatgpt, never to gemini.
    expect(workLaneGrant(WHO, ENV)?.lane).toBe('chatgpt')
    expect(laneGrant('gemini', WHO, ENV)).toBeNull()
  })

  it('claims, checkpoints, renews, releases and completes in its own lane with a receipt that names it', async () => {
    const { db, tickets } = fakeDb([gemTicket(), gemTicket({ id: 't2', createdAt: new Date('2026-12-11T19:30:00Z') })])
    const c = claimOf(await claimChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't1', now: NOW, env: GEM_ENV })).claim
    expect(c.claimant).toBe('gemini:test-admin')
    expect(tickets[0]).toMatchObject({ state: 'claimed', claimedBy: 'gemini:test-admin' })
    const fence = { lane: 'gemini' as const, who: GEMINI, ticketId: 't1', claimId: c.claimId, fencingToken: c.fencingToken, now: NOW, env: GEM_ENV }
    expect(await checkpointChatgptWork(db, { ...fence, summary: 'first step', revision: 'abc1234' })).toMatchObject({ ok: true })
    expect(await renewChatgptWork(db, fence)).toMatchObject({ ok: true })
    expect(contextOf(await inheritChatgptContext(db, { lane: 'gemini', who: GEMINI, ticketId: 't1', env: GEM_ENV })).checkpoints)
      .toHaveLength(1)
    expect(await releaseChatgptWork(db, { ...fence, reason: 'handing back' })).toMatchObject({ ok: true })
    expect(tickets[0].state).toBe('ready')
    const again = claimOf(await claimChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't2', now: NOW, env: GEM_ENV })).claim
    const fence2 = { ...fence, ticketId: 't2', claimId: again.claimId, fencingToken: again.fencingToken }
    const done = await completeChatgptWork(db, { ...fence2, evidence: { revision: 'b0f820d', summary: 'built',
      commands: [{ command: 'npx vitest run', exit: 0 }] } })
    expect(done).toMatchObject({ ok: true, receipt: { lane: 'gemini', principal: 'test-admin', claimant: 'gemini:test-admin' } })
    expect(tickets[1].state).toBe('done')
  })

  it('refuses cross-lane claims both ways and shares no claim state', async () => {
    const team = { CLAUDE_TEAM_LANE_PLAYER_ID: 'test-admin', CLAUDE_TEAM_LANE_CLIENT_SHA256: clientSha256('team-client') }
    const TEAM: LaneWho = { ...GEMINI, clientId: 'team-client' }
    const env = { ...GEM_ENV, ...team }
    const { db, tickets } = fakeDb([ticket(), ticket({ id: 't2', lane: 'claude-team', lanes: ['claude-team'] }), gemTicket({ id: 't3' })])
    // Gemini cannot take a chatgpt or claude-team ticket.
    expect(await claimChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't1', now: NOW, env })).toMatchObject({ ok: false, reason: 'not-gemini-lane' })
    expect(await claimChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't2', now: NOW, env })).toMatchObject({ ok: false, reason: 'not-gemini-lane' })
    // The ChatGPT and Claude Team grants cannot work the gemini lane.
    expect(await claimChatgptWork(db, { lane: 'gemini', who: WHO, ticketId: 't3', now: NOW, env })).toMatchObject({ ok: false, reason: 'unauthorized-lane-identity' })
    expect(await claimChatgptWork(db, { lane: 'gemini', who: TEAM, ticketId: 't3', now: NOW, env })).toMatchObject({ ok: false, reason: 'unauthorized-lane-identity' })
    // Nor can a Gemini grant be used in their lanes.
    expect(await claimChatgptWork(db, { lane: 'chatgpt', who: GEMINI, ticketId: 't1', now: NOW, env })).toMatchObject({ ok: false, reason: 'unauthorized-lane-identity' })
    expect(await claimChatgptWork(db, { lane: 'claude-team', who: GEMINI, ticketId: 't2', now: NOW, env })).toMatchObject({ ok: false, reason: 'unauthorized-lane-identity' })
    expect(tickets.map(t => t.state)).toEqual(['ready', 'ready', 'ready'])
    // A chatgpt claim's fence does not move a gemini ticket, and a gemini fence does not move a chatgpt ticket.
    const cg = claimOf(await claimChatgptWork(db, { who: WHO, ticketId: 't1', now: NOW, env })).claim
    const gm = claimOf(await claimChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't3', now: NOW, env })).claim
    expect(await renewChatgptWork(db, { lane: 'gemini', who: GEMINI, ticketId: 't1', claimId: cg.claimId, fencingToken: cg.fencingToken, now: NOW, env }))
      .toMatchObject({ ok: false, reason: 'not-gemini-lane' })
    expect(await releaseChatgptWork(db, { who: WHO, ticketId: 't3', claimId: gm.claimId, fencingToken: gm.fencingToken, now: NOW, env }))
      .toMatchObject({ ok: false, reason: 'not-chatgpt-lane' })
    expect(tickets[0]).toMatchObject({ state: 'claimed', claimedBy: 'chatgpt:test-admin' })
    expect(tickets[2]).toMatchObject({ state: 'claimed', claimedBy: 'gemini:test-admin' })
    expect(tickets[1].state).toBe('ready')
  })

  it('is read as interactive and pull-only, needs its own identity, and names its claim tool', async () => {
    const { db } = fakeDb([], [{ lane: 'gemini', dry: false, dryUntil: null, updatedAt: NOW }])
    const by = Object.fromEntries((await laneAvailability(db, NOW)).lanes.map(l => [l.lane, l]))
    expect(by.gemini).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true, lit: true })
    expect(by.gemini.note).toContain('gemini_claim')
    expect(by.gemini.note).toContain('pull-only')
    expect(by.chatgpt).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true })
    expect(by['claude-team']).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true })
    expect(laneOfTool('gemini_claim')).toBe('gemini')
    expect(laneOfTool('claude_team_claim')).toBe('claude-team')
  })

  it('is never pulled by a token, never routed by overflow, and taken when named', () => {
    expect(LANES).toContain('gemini')
    expect(DEFAULT_LANES).not.toContain('gemini')
    expect(lanePullRefusal('gemini', 'council')).toContain('gemini_claim')
    expect(lanePullRefusal('gemini', 'lane')).toContain('gemini_claim')
    const lit = new Set(LANES)
    expect(routeLane(['claude'], lit, { claude: 99, freebuff: 99, deepai: 99, calrunian: 0, chatgpt: 0, 'claude-team': 0, gemini: 0 })?.lane)
      .not.toBe('gemini')
    expect(routeLane(['gemini', 'claude'], lit, {})?.lane).toBe('claude')
    expect(routeLane(['gemini'], lit, {}, 20, 'build', true)).toMatchObject({ lane: 'gemini', reason: 'order' })
    expect(parseExplicitLanes(['gemini'])).toMatchObject({ ok: true, lanes: ['gemini'], explicit: true })
  })
})
