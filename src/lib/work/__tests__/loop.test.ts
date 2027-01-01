import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { advanceLoopWork, authorizedResetAfter, beginLoopWork, resolveNamedWorkActor, finishLoopWork, laneSlotState, LOOP_LEASE_MS, recordLoopWork, releaseLoopWork, type LoopDeps, type LoopWho } from '../loop'
import { returnLapsed } from '../queue'
import { retryTicket, steerTicket } from '../queue-recover'
import { LANE_SLOT_RULE, LANES, laneSlotPolicy } from '../lanes'
import { AgentOuroborosInterviewSchema, checkMove, nextMove, type MoveRecord } from '@/lib/board/move-rules'
import { verifyNamedInterviewScope } from '@/lib/mcp/interview-acceptance'
import { buildMoveLog } from '@/lib/board/move-log'
import { LOOP_TOOLS } from '@/lib/mcp/loop-tools'

// Node tests exercise the actual server store; Next supplies this marker at runtime.
vi.mock('server-only', () => ({}))

const NOW = new Date('2026-12-18T12:00:00Z')
type Row = Record<string, any>

function fakeLoopDb(tickets: Row[], lanes: Row[] = []) {
  const sessions: Row[] = [], claims: Row[] = [], moves: Row[] = [], receipts: Row[] = []
  let sequence = 0
  const copy = (v: unknown): any => v instanceof Date ? new Date(v.getTime())
    : Array.isArray(v) ? v.map(copy)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)]))
        : v
  const pick = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => row[k] === v)
  const conditions = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && Array.isArray(v.in)) return v.in.includes(row[k])
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      if ('gt' in v) return row[k] instanceof Date && row[k] > v.gt
      if ('gte' in v) return row[k] instanceof Date && row[k] >= v.gte
      if ('lt' in v) return row[k] instanceof Date && row[k] < v.lt
      if ('lte' in v) return row[k] instanceof Date && row[k] <= v.lte
    }
    if (v === null) return row[k] == null
    return row[k] === v
  })
  const snapshot = () => ({ tickets: copy(tickets), sessions: copy(sessions), claims: copy(claims), moves: copy(moves), receipts: copy(receipts) })
  const restore = (s: ReturnType<typeof snapshot>) => {
    for (const [arr, saved] of [[tickets, s.tickets], [sessions, s.sessions], [claims, s.claims], [moves, s.moves], [receipts, s.receipts]] as [Row[], Row[]][]) {
      arr.length = 0
      arr.push(...saved)
    }
  }
  const db: any = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const snap = snapshot()
      try { return await fn(db) } catch (e) { restore(snap); throw e }
    },
    workTicket: {
      findUnique: async ({ where }: Row) => tickets.find(t => t.id === where.id) ?? null,
      findFirst: async ({ where }: Row) => tickets.find(t => pick(t, where)) ?? null,
      findMany: async ({ where }: Row) => tickets.filter(t => !where || conditions(t, where)),
      count: async ({ where }: Row) => tickets.filter(t => !where || conditions(t, where)).length,
      update: async ({ where, data }: Row) => {
        const t = tickets.find(x => x.id === where.id)!
        Object.assign(t, copy(data))
        return t
      },
      updateMany: async ({ where, data }: Row) => {
        const hit = tickets.filter(t => conditions(t, where))
        hit.forEach(t => Object.assign(t, copy(data)))
        return { count: hit.length }
      },
    },
    workLane: {
      findUnique: async ({ where }: Row) => lanes.find(l => l.lane === where.lane) ?? null,
      findMany: async () => lanes,
    },
    workLoopSession: {
      create: async ({ data }: Row) => { const row = { createdAt: NOW, updatedAt: NOW, endedAt: null, endReason: null, ticketId: null, claimId: null, leaseUntil: null, ...copy(data) }; sessions.push(row); return row },
      findUnique: async ({ where }: Row) => sessions.find(s => s.id === where.id) ?? null,
      findMany: async ({ where }: Row) => sessions.filter(s => conditions(s, where ?? {})),
      count: async ({ where }: Row) => sessions.filter(s => conditions(s, where)).length,
      update: async ({ where, data }: Row) => { const row = sessions.find(s => s.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = sessions.filter(s => conditions(s, where))
        hit.forEach(s => Object.assign(s, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopClaim: {
      create: async ({ data }: Row) => { const row = { status: 'active', endedAt: null, endReason: null, ...copy(data) }; claims.push(row); return row },
      findUnique: async ({ where }: Row) => claims.find(c => c.id === where.id) ?? null,
      findMany: async ({ where }: Row) => claims.filter(c => conditions(c, where)),
      update: async ({ where, data }: Row) => { const row = claims.find(c => c.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = claims.filter(c => conditions(c, where))
        hit.forEach(c => Object.assign(c, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopMove: {
      create: async ({ data }: Row) => {
        sequence += 1
        const row = { id: data.id ?? `m${sequence}`, status: 'open', exemption: null, summary: null, evidence: null, openedAt: NOW, closedAt: null, ...copy(data) }
        moves.push(row); return row
      },
      findMany: async ({ where }: Row) => moves.filter(m => conditions(m, where)).sort((a, b) => a.ordinal - b.ordinal),
      update: async ({ where, data }: Row) => { const row = moves.find(m => m.id === where.id)!; Object.assign(row, copy(data)); return row },
      updateMany: async ({ where, data }: Row) => {
        const hit = moves.filter(m => conditions(m, where))
        hit.forEach(m => Object.assign(m, copy(data)))
        return { count: hit.length }
      },
    },
    workLoopReceipt: {
      create: async ({ data }: Row) => { const row = { createdAt: NOW, ...copy(data) }; receipts.push(row); return row },
      findFirst: async ({ where, orderBy }: Row) => {
        const rows = receipts.filter(r => pick(r, where))
        return rows.sort((a, b) => orderBy?.createdAt === 'desc' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt)[0] ?? null
      },
      findUnique: async ({ where }: Row) => receipts.find(r => r.id === where.id) ?? null,
    },
  }
  const deps: LoopDeps = {
    claimTicket: (async (_db: unknown, lane: string, by: string, now: Date, id?: string) => {
      const t = tickets.find(x => x.lane === lane && x.state === 'ready' && (!id || x.id === id))
      if (!t) return null
      t.state = 'claimed'; t.claimedBy = by; t.attempts += 1; t.leaseUntil = new Date(now.getTime() + 6 * 60 * 60 * 1000)
      return { ...t }
    }) as never,
    moveTicket: (async (_db: unknown, id: string, lane: string | null, move: string, result: string | null, now: Date) => {
      const t = tickets.find(x => x.id === id)!
      if (t.state !== 'claimed' || (lane && t.lane !== lane)) return { ok: false as const, status: 409, error: 'not claimed in lane' }
      if (move === 'release') {
        t.state = 'ready'; t.claimedBy = null; t.result = result; t.leaseUntil = null
        return { ok: true as const, ticket: { ...t } }
      }
      if (move !== 'done') return { ok: false as const, status: 400, error: 'test only closes and releases' }
      t.state = 'done'; t.result = result; t.doneAt = now; t.leaseUntil = null
      return { ok: true as const, ticket: { ...t } }
    }) as never,
  }
  return { db, deps, tickets, lanes, sessions, claims, moves, receipts }
}

const ticket = (id: string, over: Row = {}): Row => ({
  id, title: `Ticket ${id}`, brief: 'Do the work.', basis: { rows: ['r1'] }, lane: 'claude', lanes: ['claude'],
  state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0, result: null, ...over,
})
const WHO: LoopWho = { via: 'council-token' }
const FB_WHO: LoopWho = { via: 'lane-token', lane: 'freebuff' }
const keyOf = (r: { sessionKey: string }) => r.sessionKey
const fullContract = {
  contract: { repo: 'johnair01/bars-engine', files: ['src/a.ts'], done: 'The check passes.', goal: 'work' },
}
const fbTicket = (id: string, over: Row = {}) => ticket(id, { lane: 'freebuff', lanes: ['freebuff'], basis: fullContract, ...over })
const fmTicket = (id: string, over: Row = {}) => ticket(id, { lane: 'freemilk', lanes: ['freemilk'], basis: fullContract, ...over })

describe('work loop service', () => {
  it('begins one per-chat session, claims one ticket, opens Wake Up and resumes without a second claim', async () => {
    const { db, deps, tickets, claims, moves, receipts } = fakeLoopDb([ticket('t1')])
    const r = await beginLoopWork(db, { ticketId: 't1', by: 'freebuff-chat', who: WHO, now: NOW }, deps)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nextStage).toBe('wakeUp')
    expect(r.session.playerId).toMatch(/^chat-/)
    expect(r.session.identityLevel).toBe('shared-chat')
    expect(r.claim.fencingToken).toBe(1)
    expect(r.moves.map(m => [m.move, m.status])).toEqual([['wakeUp', 'open']])
    expect(r.slots).toMatchObject({ lane: 'claude', floor: 1, ceiling: 8, capacity: 1, liveChats: 0, liveSlots: 1, heldClaimIds: [r.claim.id], limiter: null })
    expect(r.ticket.lacks).toContain('repo')
    expect(tickets[0]).toMatchObject({ state: 'claimed', attempts: 1 })
    expect(tickets[0].leaseUntil.getTime()).toBe(NOW.getTime() + LOOP_LEASE_MS)
    expect(claims).toHaveLength(1)
    expect(moves).toHaveLength(1)
    expect(receipts[0].kind).toBe('begin')

    const resumed = await beginLoopWork(db, { sessionKey: keyOf(r), who: WHO, now: NOW }, deps)
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.claim.id).toBe(r.claim.id)
    expect(resumed.sessionKey).toBe(r.sessionKey)
    expect(resumed.slots).toMatchObject({ lane: 'claude', floor: 1, ceiling: 8, capacity: 1, liveChats: 0, liveSlots: 1, heldClaimIds: [r.claim.id], limiter: null })
    expect(tickets[0].attempts).toBe(1)
    expect(claims).toHaveLength(1)
  })

  it('keeps Show Up open, refuses an unexempted skip, and closes with a failed check result', async () => {
    const { db, deps, tickets, moves } = fakeLoopDb([ticket('t1')])
    const begun = await beginLoopWork(db, { ticketId: 't1', who: WHO, now: NOW }, deps)
    expect(begun.ok).toBe(true)
    if (!begun.ok) return
    const fence = { sessionKey: begun.sessionKey, claimId: begun.claim.id, fencingToken: begun.claim.fencingToken, who: WHO }

    const early = await finishLoopWork(db, { ...fence, summary: 'tried to close', evidence: { url: 'https://example.com/pr/1' }, now: NOW }, deps)
    expect(early).toMatchObject({ ok: false, status: 409, code: 'show-up-required' })

    const wake = await advanceLoopWork(db, {
      ...fence, summary: 'Read the ticket and source.', now: NOW,
      exemptions: [{ move: 'cleanUp', reason: 'Nothing blocks the edit.' }, { move: 'growUp', reason: 'One file change.' }],
    })
    expect(wake).toMatchObject({ ok: true, nextStage: 'openUp' })

    const badSkip = await advanceLoopWork(db, { ...fence, summary: 'Need no Clean Up.', skips: [{ move: 'growUp', reason: 'One line.' }], now: NOW })
    expect(badSkip).toMatchObject({ ok: false, status: 409, code: 'move-cannot-skip' })
    expect(badSkip.ok ? '' : badSkip.error).toMatch(/cannot skip growUp while cleanUp/)

    const open = await advanceLoopWork(db, {
      ...fence, summary: 'Shared the options.', now: NOW,
      skips: [{ move: 'cleanUp', reason: 'Nothing blocks the edit.' }, { move: 'growUp', reason: 'One line.' }],
    })
    expect(open.ok).toBe(true)
    if (!open.ok) return
    expect(open.nextStage).toBe('showUp')
    expect(open.steps.map(s => [s.move, s.status])).toEqual([['cleanUp', 'skipped'], ['growUp', 'skipped'], ['showUp', 'open']])

    const noEvidence = await finishLoopWork(db, { ...fence, summary: 'Opened the PR.', evidence: {}, now: NOW }, deps)
    expect(noEvidence).toMatchObject({ ok: false, status: 400, code: 'evidence-required' })

    const finished = await finishLoopWork(db, {
      ...fence, summary: 'Opened https://github.com/johnair01/bars-engine/pull/1', evidence: { check: { command: 'npm test', exit: 1 } }, now: NOW,
    }, deps)
    expect(finished.ok).toBe(true)
    if (!finished.ok) return
    expect(finished.alreadyDone).toBe(false)
    expect(finished.ticket.state).toBe('done')
    expect(finished.ticket.result).toContain('check: npm test (exit 1)')
    expect(tickets[0].result).toContain('https://github.com/johnair01/bars-engine/pull/1')

    const repeat = await finishLoopWork(db, {
      ...fence, summary: 'Opened the PR.', evidence: { url: 'https://github.com/johnair01/bars-engine/pull/1' }, now: NOW,
    }, deps)
    expect(repeat).toMatchObject({ ok: true, alreadyDone: true, receipt: { id: finished.receipt.id } })
    expect(moves.find(m => m.move === 'showUp')).toMatchObject({ status: 'done' })
  })

  it('records a write once by idempotency key and rejects a stale fence', async () => {
    const { db, deps, receipts } = fakeLoopDb([ticket('t1')])
    const begun = await beginLoopWork(db, { ticketId: 't1', who: WHO, now: NOW }, deps)
    if (!begun.ok) throw new Error(begun.error)
    const fence = { sessionKey: begun.sessionKey, claimId: begun.claim.id, fencingToken: begun.claim.fencingToken, who: WHO }
    const first = await recordLoopWork(db, { ...fence, tool: 'put_content', summary: 'Put the draft.', idempotencyKey: 'write-1', payloadHash: 'abc', now: NOW })
    expect(first).toMatchObject({ ok: true, already: false, nextStage: 'wakeUp' })
    const again = await recordLoopWork(db, { ...fence, tool: 'put_content', summary: 'Put the draft.', idempotencyKey: 'write-1', now: NOW })
    expect(again).toMatchObject({ ok: true, already: true, nextStage: 'wakeUp' })
    expect(receipts.filter(r => r.kind === 'write')).toHaveLength(1)

    const stale = await recordLoopWork(db, { ...fence, fencingToken: 99, tool: 'put_content', now: NOW })
    expect(stale).toMatchObject({ ok: false, status: 409, code: 'stale-fencing-token' })
  })

  it('refuses held tickets, bad session keys, and a session used by another principal', async () => {
    const held = fakeLoopDb([ticket('h1', { state: 'held' })])
    expect(await beginLoopWork(held.db, { ticketId: 'h1', who: WHO, now: NOW }, held.deps)).toMatchObject({ ok: false, code: 'triage-required' })
    const good = fakeLoopDb([ticket('t1')])
    expect(await beginLoopWork(good.db, { sessionKey: 'session-1234.badbadbadbadbadbadbadbadbadbad', who: WHO, now: NOW }, good.deps))
      .toMatchObject({ ok: false, status: 401, code: 'invalid-session-key' })
    const begun = await beginLoopWork(good.db, { ticketId: 't1', who: WHO, now: NOW }, good.deps)
    if (!begun.ok) throw new Error(begun.error)
    const other = await beginLoopWork(good.db, { sessionKey: begun.sessionKey, who: FB_WHO, now: NOW }, good.deps)
    expect(other).toMatchObject({ ok: false, status: 403, code: 'lane-not-allowed' })
  })
})

describe('a named worker takes a ticket', () => {
  const called = (deps: LoopDeps) => ({ ...deps, workerPlayer: async (_db: unknown, name: string) => ({ id: `player-${name.toLowerCase()}` }) }) as LoopDeps

  it('keeps his identity across two chats while each chat keeps its own lock', async () => {
    const { db, deps, tickets, receipts } = fakeLoopDb([ticket('t1'), ticket('t2')])
    const first = await beginLoopWork(db, { ticketId: 't1', worker: 'tiller', summoner: 'Wendell', by: 'chat-a', who: WHO, now: NOW }, called(deps))
    const second = await beginLoopWork(db, { ticketId: 't2', worker: 'Tiller', by: 'chat-b', who: WHO, now: NOW }, called(deps))
    if (!first.ok || !second.ok) throw new Error(JSON.stringify([first, second]))
    expect(first.session.playerId).toBe('player-tiller')
    expect(second.session.playerId).toBe('player-tiller')
    expect(first.claim.claimant).toMatch(/^claude:chat-[0-9a-f]{12}$/)
    expect(first.claim.claimant).not.toBe(second.claim.claimant)
    expect(tickets[0].claimedBy).toBe(first.claim.claimant)
    expect(receipts[0].evidence).toEqual({ worker: { id: 'player-tiller', name: 'Tiller' }, summoner: 'Wendell' })
    expect(second).toMatchObject({ worker: { name: 'Tiller' }, summoner: 'chat-b' })
  })

  it('resumes as the same worker and refuses to become another', async () => {
    const { db, deps } = fakeLoopDb([ticket('t1')])
    const r = await beginLoopWork(db, { ticketId: 't1', worker: 'Tiller', who: WHO, now: NOW }, called(deps))
    if (!r.ok) throw new Error(r.error)
    expect(await beginLoopWork(db, { sessionKey: keyOf(r), worker: 'tiller', who: WHO, now: NOW }, called(deps))).toMatchObject({ ok: true, worker: { name: 'Tiller' } })
    expect(await beginLoopWork(db, { sessionKey: keyOf(r), who: WHO, now: NOW }, called(deps))).toMatchObject({ ok: true, worker: { name: 'Tiller' } })
    expect(await beginLoopWork(db, { sessionKey: keyOf(r), worker: 'Surveyor', who: WHO, now: NOW }, called(deps))).toMatchObject({ ok: false, code: 'worker-fixed' })
  })

  it('refuses a name that is a chat\'s or a lane\'s before it claims anything', async () => {
    const { db, deps, tickets } = fakeLoopDb([ticket('t1')])
    for (const worker of ['claude/x', 'claude', ''])
      expect(await beginLoopWork(db, { ticketId: 't1', worker, who: WHO, now: NOW }, called(deps))).toMatchObject({ ok: false, code: 'worker-name' })
    expect(tickets[0].state).toBe('ready')
  })
})

describe('work loop lane access', () => {
  it('lets a lane token work its own lane only, and lets a signed-in operator session start the attended Freebuff lane', async () => {
    const fb = fakeLoopDb([fbTicket('t1'), fbTicket('t2')])
    const begun = await beginLoopWork(fb.db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, fb.deps)
    expect(begun).toMatchObject({ ok: true, session: { lane: 'freebuff', identityLevel: 'shared-chat' }, slots: { kind: 'attended', alwaysOpen: true } })

    const cross = await beginLoopWork(fb.db, { lane: 'claude', who: FB_WHO, now: NOW, env: {} }, fb.deps)
    expect(cross).toMatchObject({ ok: false, status: 403, code: 'lane-not-allowed' })

    // The council token is a signed-in operator session: it starts an attended lane claim through work_begin.
    const council = await beginLoopWork(fb.db, { ticketId: 't2', who: WHO, now: NOW, env: {} }, fb.deps)
    expect(council).toMatchObject({ ok: true, session: { lane: 'freebuff', playerId: expect.stringMatching(/^chat-/) }, slots: { kind: 'attended', alwaysOpen: true } })

    const claudeFbToken = fakeLoopDb([ticket('c1')])
    expect(await beginLoopWork(claudeFbToken.db, { ticketId: 'c1', who: FB_WHO, now: NOW, env: {} }, claudeFbToken.deps))
      .toMatchObject({ ok: false, status: 403, code: 'lane-not-allowed' })
  })

  it('lets a council OAuth grant work an open lane, refuses a read-only grant, and keeps restricted lanes on their allowlists', async () => {
    const oauthWrite: LoopWho = { via: 'oauth', playerId: 'player-1', clientId: 'client-1', scope: 'council' }
    const oauthRead: LoopWho = { via: 'oauth', playerId: 'player-1', clientId: 'client-1', scope: 'council:read' }
    const claude = fakeLoopDb([ticket('t1')])
    expect(await beginLoopWork(claude.db, { ticketId: 't1', who: oauthRead, now: NOW, env: {} }, claude.deps))
      .toMatchObject({ ok: false, status: 403, code: 'read-only-scope' })
    expect(await beginLoopWork(claude.db, { ticketId: 't1', who: oauthWrite, now: NOW, env: {} }, claude.deps))
      .toMatchObject({ ok: true, session: { identityLevel: 'oauth-chat' } })

    const chatgpt = fakeLoopDb([ticket('g1', { lane: 'chatgpt', lanes: ['chatgpt'] }), ticket('g2', { lane: 'chatgpt', lanes: ['chatgpt'] })])
    expect(await beginLoopWork(chatgpt.db, { ticketId: 'g1', who: oauthWrite, now: NOW, env: {} }, chatgpt.deps))
      .toMatchObject({ ok: false, status: 403, code: 'unauthorized-lane-identity' })
    expect(await beginLoopWork(chatgpt.db, { ticketId: 'g1', who: WHO, now: NOW, env: {} }, chatgpt.deps))
      .toMatchObject({ ok: false, status: 403, code: 'unauthorized-lane-identity' })
    const clientHash = createHash('sha256').update('client-1').digest('hex')
    const allowEnv = { CHATGPT_LANE_PLAYER_ID: 'player-1', CHATGPT_LANE_CLIENT_SHA256: clientHash }
    expect(await beginLoopWork(chatgpt.db, { ticketId: 'g2', who: oauthWrite, now: NOW, env: allowEnv }, chatgpt.deps))
      .toMatchObject({ ok: true, session: { lane: 'chatgpt' } })

    const team = fakeLoopDb([ticket('ct1', { lane: 'claude-team', lanes: ['claude-team'] })])
    expect(await beginLoopWork(team.db, { ticketId: 'ct1', who: oauthWrite, now: NOW, env: {} }, team.deps))
      .toMatchObject({ ok: false, status: 403, code: 'unauthorized-lane-identity' })
    expect(await beginLoopWork(team.db, { ticketId: 'ct1', who: { via: 'lane-token', lane: 'claude-team' }, now: NOW, env: {} }, team.deps))
      .toMatchObject({ ok: false, status: 403, code: 'unauthorized-lane-identity' })

    // An OAuth write grant is a signed-in chat session: it starts the attended Freebuff lane through work_begin.
    const fb = fakeLoopDb([fbTicket('t1')])
    expect(await beginLoopWork(fb.db, { ticketId: 't1', who: oauthWrite, now: NOW, env: {} }, fb.deps))
      .toMatchObject({ ok: true, session: { lane: 'freebuff', identityLevel: 'oauth-chat' } })
    const fbRead = fakeLoopDb([fbTicket('t2')])
    expect(await beginLoopWork(fbRead.db, { ticketId: 't2', who: oauthRead, now: NOW, env: {} }, fbRead.deps))
      .toMatchObject({ ok: false, status: 403, code: 'read-only-scope' })
  })

  it('claims an attended lane with no heartbeat, and keeps an automated heartbeat lane fenced without one', async () => {
    // Freebuff is attended: no lane row and no heartbeat. Its claim succeeds and reports the lane always open.
    const attended = fakeLoopDb([fbTicket('t1')])
    const claimed = await beginLoopWork(attended.db, { ticketId: 't1', who: WHO, by: 'phone-session', now: NOW, env: {} }, attended.deps)
    expect(claimed).toMatchObject({ ok: true, nextStage: 'wakeUp', slots: { lane: 'freebuff', kind: 'attended', alwaysOpen: true, limiter: null } })
    if (!claimed.ok) return
    expect(claimed.slots.alwaysOpen).toBe(true)
    expect(attended.tickets[0]).toMatchObject({ state: 'claimed', attempts: 1 })
    expect(attended.claims).toHaveLength(1)

    // FreeMilk is attended on the same terms: its ticket starts from this signed-in session with no heartbeat at all.
    const milk = fakeLoopDb([fmTicket('m1')])
    const began = await beginLoopWork(milk.db, { ticketId: 'm1', who: WHO, by: 'freemilk: the phone', now: NOW, env: {} }, milk.deps)
    expect(began).toMatchObject({ ok: true, nextStage: 'wakeUp', slots: { lane: 'freemilk', kind: 'attended', alwaysOpen: true, limiter: null } })
    expect(milk.tickets[0]).toMatchObject({ state: 'claimed', attempts: 1 })

    // DeepAI is automated with a standing worker: a missing heartbeat still fences it through the slot check.
    const automated = fakeLoopDb([ticket('d1', { lane: 'deepai', lanes: ['deepai'], basis: fullContract })])
    const refused = await beginLoopWork(automated.db, { ticketId: 'd1', who: WHO, now: NOW, env: {} }, automated.deps)
    expect(refused).toMatchObject({ ok: false, status: 409, code: 'no_slots_available' })
    if (!refused.ok) expect(refused.details).toMatchObject({ lane: 'deepai', kind: 'automated', alwaysOpen: false, limiter: 'usage_limit' })
    expect(automated.tickets[0].state).toBe('ready')
  })
})

describe('lane slots', () => {
  const liveSession = (id: string, lane = 'freebuff', leaseUntil = new Date(NOW.getTime() + 20 * 60 * 1000), claimId: string | null = null): Row => ({
    id, lane, actor: 'chat', identityLevel: 'shared-chat', principal: 'council-token', playerId: `chat-${id}`,
    secretHash: 'x', endedAt: null, endReason: null, ticketId: claimId ? `old-${id}` : null, claimId, leaseUntil, createdAt: NOW, updatedAt: NOW,
  })
  const liveClaim = (id: string, sessionId: string, lane = 'freebuff', leaseUntil = new Date(NOW.getTime() + 20 * 60 * 1000)): Row => ({
    id, lane, sessionId, ticketId: `old-${id}`, playerId: `chat-${sessionId}`, actor: 'chat', claimant: 'freebuff:old',
    fencingToken: 1, status: 'active', claimedAt: NOW, leaseUntil, endedAt: null, endReason: null,
  })

  it('starts Freebuff at four, grows with live unclaimed chats, and respects an environment ceiling', async () => {
    expect(laneSlotPolicy('freebuff', {})).toEqual({ floor: 4, ceiling: 8 })
    expect(laneSlotPolicy('freebuff', { WORK_LANE_CEILINGS: 'freebuff=6' })).toEqual({ floor: 4, ceiling: 6 })
    const { db, sessions } = fakeLoopDb([])
    for (let i = 0; i < 4; i += 1) sessions.push(liveSession(`s${i}`))
    expect(await laneSlotState(db, 'freebuff', NOW, {})).toMatchObject({ floor: 4, ceiling: 8, liveChats: 4, capacity: 4 })
    sessions.push(liveSession('s4'))
    expect(await laneSlotState(db, 'freebuff', NOW, {})).toMatchObject({ liveChats: 5, capacity: 5 })
    for (let i = 5; i < 12; i += 1) sessions.push(liveSession(`s${i}`))
    expect(await laneSlotState(db, 'freebuff', NOW, {})).toMatchObject({ liveChats: 12, capacity: 8, limiter: null })
  })

  // Wendell, 2026-12-24: "This isn't a fixed number", then "This isn't up for interpretation harden the contract".
  it.each(LANES.map(l => [l]))('LANE_SLOT_RULE: %s opens a slot for every chat that asks, up to its ceiling, whatever its floor', async (lane) => {
    const { db, sessions, claims } = fakeLoopDb([], [{ lane, dry: false, dryUntil: null, lastBeatAt: NOW, updatedAt: NOW }])
    const { ceiling } = laneSlotPolicy(lane, {})
    expect(ceiling).toBeGreaterThanOrEqual(8)
    for (let held = 0; held <= ceiling; held += 1) {
      const s = await laneSlotState(db, lane, NOW, {}, 1)
      expect(s.liveSlots).toBe(held)
      if (held < ceiling) expect(s.capacity, `${lane} with ${held} held`).toBeGreaterThan(held)
      if (s.limiter !== 'usage_limit') expect(s.limiter).toBe(held < ceiling ? null : 'environment_at_capacity')
      const claim = liveClaim(`c${held}`, `s${held}`, lane)
      sessions.push(liveSession(`s${held}`, lane, claim.leaseUntil as Date, claim.id as string))
      claims.push(claim)
    }
  })

  it('a second claude chat claims while the first still holds its slot', async () => {
    const two = fakeLoopDb([ticket('c1'), ticket('c2')])
    const first = await beginLoopWork(two.db, { ticketId: 'c1', who: WHO, now: NOW, env: {} }, two.deps)
    const second = await beginLoopWork(two.db, { ticketId: 'c2', who: WHO, now: NOW, env: {} }, two.deps)
    expect(first).toMatchObject({ ok: true })
    expect(second).toMatchObject({ ok: true, slots: { lane: 'claude', ceiling: 8, liveSlots: 2, limiter: null } })
  })

  it('four claimed chats past a floor of four still leave room for a fifth', async () => {
    const seed = fakeLoopDb([fbTicket('t-new')])
    for (let i = 0; i < 4; i += 1) {
      const claim = liveClaim(`c${i}`, `s${i}`)
      seed.sessions.push(liveSession(`s${i}`, 'freebuff', claim.leaseUntil, claim.id))
      seed.claims.push(claim)
    }
    const state = await laneSlotState(seed.db, 'freebuff', NOW, {})
    expect(state).toMatchObject({ floor: 4, ceiling: 8, liveChats: 0, liveSlots: 4 })
    const r = await beginLoopWork(seed.db, { ticketId: 't-new', who: FB_WHO, now: NOW, env: {} }, seed.deps)
    expect(r).toMatchObject({ ok: true, slots: { lane: 'freebuff', liveSlots: 5, ceiling: 8 } })
  })

  it('refuses at capacity with the lane, cap, held claims, limiter and next lease expiry', async () => {
    const seed = fakeLoopDb([fbTicket('t-new')])
    for (let i = 0; i < 8; i += 1) {
      const claim = liveClaim(`c${i}`, `s${i}`)
      seed.sessions.push(liveSession(`s${i}`, 'freebuff', claim.leaseUntil, claim.id))
      seed.claims.push(claim)
    }
    const r = await beginLoopWork(seed.db, { ticketId: 't-new', who: FB_WHO, now: NOW, env: {} }, seed.deps)
    expect(r).toMatchObject({ ok: false, status: 409, code: 'no_slots_available' })
    if (r.ok) return
    expect(r.details).toMatchObject({ lane: 'freebuff', capacity: 8, ceiling: 8, liveSlots: 8, limiter: 'environment_at_capacity' })
    expect((r.details?.heldClaimIds as string[]).length).toBe(8)
    expect(r.details?.nextLeaseExpiresAt).toBeDefined()
    expect(r.error).toContain('freebuff')
    expect(r.error).toContain('held claims')
    expect(r.error).toContain('next lease expires')
    expect(r.error).toContain('set WORK_LANE_CEILINGS (freebuff=9 or higher)')
    expect(r.error).toContain(LANE_SLOT_RULE)
    expect(seed.tickets[0].state).toBe('ready')
  })

  it('keeps an attended lane always open, and still refuses an automated lane whose heartbeat is missing', async () => {
    const reset = new Date(NOW.getTime() + 3 * 60 * 60 * 1000)
    // An attended lane is always open: a dry row and a missing heartbeat do not refuse its claim.
    const { db, deps, sessions, tickets } = fakeLoopDb([fbTicket('t1')], [{ lane: 'freebuff', dry: true, dryUntil: reset, updatedAt: NOW }])
    sessions.push(liveSession('s0'))
    const r = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(r).toMatchObject({ ok: true, slots: { lane: 'freebuff', kind: 'attended', alwaysOpen: true, liveChats: 1, capacity: 4, liveSlots: 1, limiter: null, usageResetsAt: null } })
    expect(tickets[0].state).toBe('claimed')

    // DeepAI is an automated heartbeat lane: with no heartbeat row dryLanes calls it dark, so the slot check reports usage_limit too.
    const silent = fakeLoopDb([ticket('d1', { lane: 'deepai', lanes: ['deepai'], basis: fullContract })])
    const s = await beginLoopWork(silent.db, { ticketId: 'd1', who: WHO, now: NOW, env: {} }, silent.deps)
    expect(s).toMatchObject({ ok: false, status: 409, code: 'no_slots_available' })
    if (!s.ok) expect(s.details).toMatchObject({ lane: 'deepai', kind: 'automated', alwaysOpen: false, limiter: 'usage_limit' })
  })

  it('returns the current lane slot state from work_begin every time it is called', async () => {
    const { db, deps } = fakeLoopDb([fbTicket('t1')])
    const first = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.slots).toMatchObject({
      lane: 'freebuff', floor: 4, ceiling: 8, capacity: 4, liveChats: 0, liveSlots: 1,
      heldClaimIds: [first.claim.id], limiter: null,
    })
    const resumed = await beginLoopWork(db, { sessionKey: first.sessionKey, who: FB_WHO, now: NOW, env: {} }, deps)
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.slots).toMatchObject({
      lane: 'freebuff', floor: 4, ceiling: 8, capacity: 4, liveChats: 0, liveSlots: 1,
      heldClaimIds: [first.claim.id], limiter: null,
    })
  })

  it('frees a slot on close and lets the next chat claim', async () => {
    const env = { WORK_LANE_FLOORS: 'freebuff=1', WORK_LANE_CEILINGS: 'freebuff=1' }
    const { db, deps } = fakeLoopDb([fbTicket('t1'), fbTicket('t2')])
    const first = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env }, deps)
    if (!first.ok) throw new Error(first.error)
    expect(await beginLoopWork(db, { ticketId: 't2', who: FB_WHO, now: NOW, env }, deps)).toMatchObject({ ok: false, code: 'no_slots_available' })
    const fence = { sessionKey: first.sessionKey, claimId: first.claim.id, fencingToken: first.claim.fencingToken, who: FB_WHO }
    const wake = await advanceLoopWork(db, { ...fence, summary: 'Read it.', now: NOW, exemptions: [{ move: 'cleanUp', reason: 'none' }, { move: 'growUp', reason: 'small' }] })
    if (!wake.ok) throw new Error(wake.error)
    const open = await advanceLoopWork(db, { ...fence, summary: 'Shared it.', now: NOW, skips: [{ move: 'cleanUp', reason: 'none' }, { move: 'growUp', reason: 'small' }] })
    if (!open.ok) throw new Error(open.error)
    const closed = await finishLoopWork(db, { ...fence, summary: 'Shipped.', evidence: { url: 'https://example.com/pr/1' }, now: NOW }, deps)
    if (!closed.ok) throw new Error(closed.error)
    expect(await beginLoopWork(db, { ticketId: 't2', who: FB_WHO, now: NOW, env }, deps)).toMatchObject({ ok: true, nextStage: 'wakeUp' })
  })

  it('frees a slot on release and when a heartbeat lease lapses', async () => {
    const env = { WORK_LANE_FLOORS: 'freebuff=1', WORK_LANE_CEILINGS: 'freebuff=1' }
    const { db, deps, sessions, claims } = fakeLoopDb([fbTicket('t1'), fbTicket('t2'), fbTicket('t3')])
    const first = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env }, deps)
    if (!first.ok) throw new Error(first.error)
    const released = await releaseLoopWork(db, {
      sessionKey: first.sessionKey, claimId: first.claim.id, fencingToken: first.claim.fencingToken, reason: 'switching ticket', who: FB_WHO, now: NOW,
    }, deps)
    expect(released).toMatchObject({ ok: true, ticket: { id: 't1' } })
    const repeat = await releaseLoopWork(db, {
      sessionKey: first.sessionKey, claimId: first.claim.id, fencingToken: first.claim.fencingToken, reason: 'switching ticket', who: FB_WHO, now: NOW,
    }, deps)
    expect(repeat).toMatchObject({ ok: true, alreadyDone: true, receipt: { id: released.ok ? released.receipt.id : '' } })
    const second = await beginLoopWork(db, { ticketId: 't2', who: FB_WHO, now: NOW, env }, deps)
    expect(second.ok).toBe(true)
    if (!second.ok) return
    const later = new Date(NOW.getTime() + LOOP_LEASE_MS + 1000)
    // No heartbeat renewed the second claim. Its session and claim leases are now in the past.
    expect(sessions.filter(s => s.leaseUntil && s.leaseUntil > later).length).toBe(0)
    expect(claims.filter(c => c.status === 'active' && c.leaseUntil > later).length).toBe(0)
    expect(await beginLoopWork(db, { ticketId: 't3', who: FB_WHO, now: later, env }, deps)).toMatchObject({ ok: true, nextStage: 'wakeUp' })
  })

  it('reconciles a lapsed active claim before a fresh Wake Up and keeps the old move and receipts', async () => {
    const { db, deps, tickets, sessions, claims, moves, receipts } = fakeLoopDb([fbTicket('t1')])
    const first = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, by: 'chat-1', now: NOW, env: {} }, deps)
    if (!first.ok) throw new Error(first.error)
    const later = new Date(NOW.getTime() + LOOP_LEASE_MS + 1000)
    claims[0].leaseUntil = new Date(NOW.getTime() - 1000)
    sessions[0].leaseUntil = new Date(NOW.getTime() - 1000)
    Object.assign(tickets[0], { state: 'ready', claimedBy: null, leaseUntil: null })
    const second = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, by: 'chat-2', now: later, env: {} }, deps)
    expect(second).toMatchObject({ ok: true, nextStage: 'wakeUp', claim: { fencingToken: 2 } })
    if (!second.ok) return
    expect(claims.find(c => c.id === first.claim.id)).toMatchObject({ status: 'expired', endReason: 'lease-expired' })
    expect(sessions.find(s => s.id === first.sessionKey.split('.')[0])).toMatchObject({ endReason: 'lease-expired' })
    expect(moves.find(m => m.claimId === first.claim.id)).toMatchObject({ status: 'expired' })
    expect(moves.find(m => m.claimId === second.claim.id)).toMatchObject({ move: 'wakeUp', status: 'open' })
    expect(receipts.some(r => r.id === first.receipt.id && r.kind === 'begin')).toBe(true)
    expect(receipts.filter(r => r.kind === 'reconcile')).toHaveLength(1)
    expect(claims.filter(c => c.status === 'active')).toHaveLength(1)
  })
})

describe('work loop atomicity and invariants', () => {
  it('rolls back the session, claim, move and ticket when a write fails mid-begin', async () => {
    const { db, deps, tickets, sessions, claims, moves, receipts } = fakeLoopDb([fbTicket('t1')])
    db.workLoopReceipt.create = async () => { throw new Error('receipt write failed') }
    await expect(beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)).rejects.toThrow('receipt write failed')
    expect(sessions).toHaveLength(0)
    expect(claims).toHaveLength(0)
    expect(moves).toHaveLength(0)
    expect(receipts).toHaveLength(0)
    expect(tickets[0]).toMatchObject({ state: 'ready', claimedBy: null, attempts: 0 })
  })

  it('catches a unique-constraint race on the active claim and leaves no session behind', async () => {
    const { db, deps, tickets, sessions, claims } = fakeLoopDb([fbTicket('t1')])
    db.workLoopClaim.create = async () => { throw Object.assign(new Error('unique'), { code: 'P2002' }) }
    const r = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(r).toMatchObject({ ok: false, status: 409, code: 'already-claimed' })
    expect(sessions).toHaveLength(0)
    expect(claims).toHaveLength(0)
    expect(tickets[0]).toMatchObject({ state: 'ready', claimedBy: null })
  })

  it('refuses a second work_begin without the session key for the same ticket', async () => {
    const { db, deps, claims } = fakeLoopDb([fbTicket('t1')])
    const first = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(first.ok).toBe(true)
    const second = await beginLoopWork(db, { ticketId: 't1', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(second).toMatchObject({ ok: false, status: 409, code: 'ticket-not-ready' })
    expect(claims).toHaveLength(1)
  })

  it('ships partial unique indexes for one live claim per session and per ticket plus slot indexes', () => {
    const sql = readFileSync('prisma/migrations/20261218120000_work_loop/migration.sql', 'utf8')
    expect(sql).toMatch(/CREATE UNIQUE INDEX "work_loop_claims_one_active_per_session_idx" ON "work_loop_claims"\("session_id"\) WHERE "status" = 'active'/)
    expect(sql).toMatch(/CREATE UNIQUE INDEX "work_loop_claims_one_active_per_ticket_idx" ON "work_loop_claims"\("ticket_id"\) WHERE "status" = 'active'/)
    expect(sql).toContain('work_loop_sessions_lane_ended_at_lease_until_idx')
    expect(sql).toContain('work_loop_claims_lane_status_lease_until_idx')
  })

  it('checks the contract when ticketId is omitted and rolls the claim back when it fails', async () => {
    const { db, deps, tickets, sessions, claims } = fakeLoopDb([fbTicket('t1', { basis: {} })])
    const r = await beginLoopWork(db, { lane: 'freebuff', who: FB_WHO, now: NOW, env: {} }, deps)
    expect(r).toMatchObject({ ok: false, status: 409, code: 'contract-incomplete' })
    expect(sessions).toHaveLength(0)
    expect(claims).toHaveLength(0)
    expect(tickets[0]).toMatchObject({ state: 'ready', claimedBy: null, attempts: 0 })
  })

  it('retries a partial finish idempotently and returns the first receipt', async () => {
    const { db, deps, tickets } = fakeLoopDb([ticket('t1')])
    const begun = await beginLoopWork(db, { ticketId: 't1', who: WHO, now: NOW }, deps)
    if (!begun.ok) throw new Error(begun.error)
    const fence = { sessionKey: begun.sessionKey, claimId: begun.claim.id, fencingToken: begun.claim.fencingToken, who: WHO }
    await advanceLoopWork(db, { ...fence, summary: 'Read it.', now: NOW, exemptions: [{ move: 'cleanUp', reason: 'none' }, { move: 'growUp', reason: 'small' }] })
    await advanceLoopWork(db, { ...fence, summary: 'Shared it.', now: NOW, skips: [{ move: 'cleanUp', reason: 'none' }, { move: 'growUp', reason: 'small' }] })
    const first = await finishLoopWork(db, { ...fence, summary: 'Shipped.', evidence: { url: 'https://example.com/pr/1' }, now: NOW }, deps)
    if (!first.ok) throw new Error(first.error)
    // Simulate a partial finish from before the transaction fix: the claim and receipt exist, but the session is still open.
    const session = await db.workLoopSession.findUnique({ where: { id: begun.sessionKey.split('.')[0] } })
    await db.workLoopSession.update({ where: { id: session.id }, data: { endedAt: null, endReason: null, leaseUntil: new Date(NOW.getTime() + LOOP_LEASE_MS) } })
    const retry = await finishLoopWork(db, { ...fence, summary: 'Shipped.', evidence: { url: 'https://example.com/pr/1' }, now: NOW }, deps)
    expect(retry).toMatchObject({ ok: true, alreadyDone: true, receipt: { id: first.receipt.id }, ticket: { id: 't1', state: 'done' } })
    expect(tickets[0].state).toBe('done')
  })
})

const PG_TEST_URL = process.env.WORK_LOOP_TEST_DATABASE_URL
const PG_TICKETS_DDL = `
CREATE TABLE "work_tickets" (
  "id" TEXT NOT NULL,
  "source_key" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "brief" TEXT NOT NULL,
  "basis" JSONB NOT NULL,
  "lanes" TEXT[],
  "lane" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'ready',
  "claimed_by" TEXT,
  "lease_until" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "result" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "done_at" TIMESTAMP(3),
  CONSTRAINT "work_tickets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "work_tickets_source_key_key" ON "work_tickets"("source_key");
CREATE INDEX "work_tickets_lane_state_created_at_idx" ON "work_tickets"("lane", "state", "created_at");
CREATE TABLE "work_lanes" (
  "lane" TEXT NOT NULL,
  "dry" BOOLEAN NOT NULL DEFAULT false,
  "dry_until" TIMESTAMP(3),
  "note" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "work_lanes_pkey" PRIMARY KEY ("lane")
);
`

async function runPgSql(db: PrismaClient, sql: string) {
  const cleaned = sql.replace(/^\s*--.*$/gm, '')
  for (const part of cleaned.split(';')) {
    const statement = part.trim()
    if (statement) await db.$executeRawUnsafe(statement)
  }
}


describe('authorized reset of the claim fence', () => {
  const claim = { claimedAt: new Date('2026-12-21T03:19:07Z'), fencingToken: 3 }
  const after = new Date('2026-12-21T18:00:00Z')
  const steer = { action: 'steer', at: '2026-12-21T14:12:25.450Z', by: 'mcp', attemptsBefore: 3, attemptsAfter: 0 }

  it('names the recorded steer that reset the fence after the claim began', () => {
    expect(authorizedResetAfter({ recoveries: [steer] }, claim, after)).toMatchObject({ kind: 'recovery', action: 'steer', attemptsBefore: 3 })
    expect(authorizedResetAfter({ attempts: [{ at: steer.at, by: 'c', aar: 'aar.md', attemptsBefore: 3 }] }, claim, after))
      .toMatchObject({ kind: 'retry', action: 'retry' })
  })

  it('refuses a reset before the claim, after now, below the fence, unrecorded or unshaped', () => {
    expect(authorizedResetAfter({ recoveries: [{ ...steer, at: '2026-12-21T03:00:00Z' }] }, claim, after)).toBeNull()
    expect(authorizedResetAfter({ recoveries: [steer] }, claim, new Date('2026-12-21T14:00:00Z'))).toBeNull()
    expect(authorizedResetAfter({ recoveries: [{ ...steer, attemptsBefore: 2 }] }, claim, after)).toBeNull()
    expect(authorizedResetAfter({}, claim, after)).toBeNull()
    expect(authorizedResetAfter(null, claim, after)).toBeNull()
    expect(authorizedResetAfter({ recoveries: [{ ...steer, action: 'forge' }] }, claim, after)).toBeNull()
    expect(authorizedResetAfter({ recoveries: [{ ...steer, attemptsAfter: 1 }] }, claim, after)).toBeNull()
    // A retry written before attemptsBefore was kept cannot prove which attempt it reset.
    expect(authorizedResetAfter({ attempts: [{ at: steer.at, by: 'c', aar: 'aar.md', failed: null }] }, claim, after)).toBeNull()
    expect(authorizedResetAfter({ attempts: [{ at: steer.at, by: 'c', attemptsBefore: 3 }] }, claim, after)).toBeNull()
  })
})

describe.skipIf(!PG_TEST_URL)('work loop expired-claim recovery on real PostgreSQL', () => {
  let db: PrismaClient
  let db2: PrismaClient
  const T0 = new Date('2026-12-20T12:00:00Z')
  const LATER = new Date(T0.getTime() + LOOP_LEASE_MS + 60 * 1000)

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: PG_TEST_URL } } })
    db2 = new PrismaClient({ datasources: { db: { url: PG_TEST_URL } } })
    await db.$connect()
    await db2.$connect()
    await db.$executeRawUnsafe('DROP TABLE IF EXISTS "work_loop_receipts", "work_loop_moves", "work_loop_claims", "work_loop_sessions", "work_tickets", "work_lanes" CASCADE')
    await runPgSql(db, readFileSync('prisma/migrations/20261218120000_work_loop/migration.sql', 'utf8'))
    await runPgSql(db, PG_TICKETS_DDL)
  })

  afterAll(async () => {
    await db2?.$disconnect()
    await db?.$disconnect()
  })

  beforeEach(async () => {
    await db.$executeRawUnsafe('TRUNCATE TABLE "work_loop_receipts", "work_loop_moves", "work_loop_claims", "work_loop_sessions", "work_tickets", "work_lanes"')
  })

  const seedTicket = (id: string) => db.workTicket.create({
    data: {
      id, sourceKey: `pg/${id}`, title: `Ticket ${id}`, brief: 'Do the work.', basis: fullContract as never,
      lanes: ['freebuff'], lane: 'freebuff', state: 'ready', attempts: 0, result: null,
    },
  })

  it('installs real partial unique indexes, then reconciles an expired claim for a ready ticket into a new Wake Up and fence', async () => {
    const indexes = await db.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'work_loop_claims' AND indexname IN ('work_loop_claims_one_active_per_session_idx', 'work_loop_claims_one_active_per_ticket_idx') ORDER BY indexname`,
    )
    expect(indexes).toHaveLength(2)
    expect(indexes.every(i => i.indexdef.includes("WHERE (status = 'active'::text)"))).toBe(true)

    await seedTicket('pg-expired')
    const first = await beginLoopWork(db, { ticketId: 'pg-expired', who: FB_WHO, by: 'pg-chat-1', now: T0, env: {} })
    if (!first.ok) throw new Error(first.error)
    const firstSessionId = first.sessionKey.split('.')[0]
    expect(first.claim.fencingToken).toBe(1)
    expect(first.moves.map(m => [m.move, m.status])).toEqual([['wakeUp', 'open']])

    await expect(db.workLoopClaim.create({
      data: {
        id: 'duplicate-active', ticketId: 'pg-expired', sessionId: firstSessionId, playerId: 'chat-dup', actor: 'dup',
        lane: 'freebuff', claimant: 'freebuff:dup', fencingToken: 1, status: 'active', leaseUntil: new Date(LATER.getTime() + 60_000),
      },
    })).rejects.toMatchObject({ code: 'P2002' })

    const staleResume = await beginLoopWork(db, { sessionKey: first.sessionKey, who: FB_WHO, now: LATER, env: {} })
    expect(staleResume).toMatchObject({ ok: false, status: 409, code: 'claim-ended' })
    const staleRelease = await releaseLoopWork(db, {
      sessionKey: first.sessionKey, claimId: first.claim.id, fencingToken: 1, who: FB_WHO, now: LATER,
    })
    expect(staleRelease).toMatchObject({ ok: false, status: 409, code: 'claim-expired' })
    expect(await db.workLoopClaim.findUnique({ where: { id: first.claim.id } })).toMatchObject({ status: 'active' })
    expect(await db.workLoopSession.findUnique({ where: { id: firstSessionId } })).toMatchObject({ endedAt: null })

    expect(await returnLapsed(db, LATER)).toBe(1)
    const second = await beginLoopWork(db, { ticketId: 'pg-expired', who: FB_WHO, by: 'pg-chat-2', now: LATER, env: {} })
    if (!second.ok) throw new Error(second.error)
    expect(second.claim.fencingToken).toBe(2)
    expect(second.claim.id).not.toBe(first.claim.id)
    expect(second.nextStage).toBe('wakeUp')
    expect(second.moves.map(m => [m.move, m.status])).toEqual([['wakeUp', 'open']])

    expect(await db.workLoopClaim.findUnique({ where: { id: first.claim.id } })).toMatchObject({
      status: 'expired', endReason: 'lease-expired', fencingToken: 1,
    })
    expect(await db.workLoopSession.findUnique({ where: { id: firstSessionId } })).toMatchObject({
      endReason: 'lease-expired', leaseUntil: null,
    })
    expect(await db.workLoopMove.findFirst({ where: { claimId: first.claim.id } })).toMatchObject({ move: 'wakeUp', status: 'expired' })
    expect(await db.workLoopMove.findFirst({ where: { claimId: second.claim.id } })).toMatchObject({ move: 'wakeUp', status: 'open' })
    expect(await db.workLoopReceipt.findUnique({ where: { id: first.receipt.id } })).toMatchObject({ kind: 'begin', claimId: first.claim.id })
    const receipts = await db.workLoopReceipt.findMany({ where: { ticketId: 'pg-expired' } })
    expect(receipts.filter(r => r.kind === 'reconcile')).toHaveLength(1)
    expect(receipts.filter(r => r.kind === 'begin')).toHaveLength(2)
    expect(await db.workLoopClaim.count({ where: { ticketId: 'pg-expired', status: 'active' } })).toBe(1)

    const renewedAt = new Date(LATER.getTime() + 10 * 60 * 1000)
    const renewed = await beginLoopWork(db, { sessionKey: second.sessionKey, who: FB_WHO, now: renewedAt, env: {} })
    expect(renewed).toMatchObject({ ok: true, claim: { id: second.claim.id, fencingToken: 2 } })
    if (!renewed.ok) return
    expect(new Date(renewed.claim.leaseUntil).getTime()).toBe(renewedAt.getTime() + LOOP_LEASE_MS)
    expect(await beginLoopWork(db, { ticketId: 'pg-expired', who: FB_WHO, now: renewedAt, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'ticket-not-ready' })
    expect(await beginLoopWork(db, { sessionKey: first.sessionKey, who: FB_WHO, now: renewedAt, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'session-ended' })
    expect(await db.workLoopClaim.count({ where: { ticketId: 'pg-expired', status: 'active' } })).toBe(1)
  })

  it('serializes concurrent fresh claims after expiry so one new active claim and one reconcile receipt win', async () => {
    await seedTicket('pg-race')
    const first = await beginLoopWork(db, { ticketId: 'pg-race', who: FB_WHO, by: 'pg-race-0', now: T0, env: {} })
    if (!first.ok) throw new Error(first.error)
    await returnLapsed(db, LATER)
    const [a, b] = await Promise.all([
      beginLoopWork(db, { ticketId: 'pg-race', who: FB_WHO, by: 'pg-race-1', now: LATER, env: {} }),
      beginLoopWork(db2, { ticketId: 'pg-race', who: FB_WHO, by: 'pg-race-2', now: LATER, env: {} }),
    ])
    const winners = [a, b].filter(r => r.ok)
    expect(winners).toHaveLength(1)
    const loser = [a, b].find(r => !r.ok)
    expect(loser).toMatchObject({ ok: false, status: 409 })
    expect(await db.workLoopClaim.count({ where: { ticketId: 'pg-race', status: 'active' } })).toBe(1)
    expect(await db.workLoopClaim.count({ where: { ticketId: 'pg-race', status: 'expired' } })).toBe(1)
    const receipts = await db.workLoopReceipt.findMany({ where: { ticketId: 'pg-race' } })
    expect(receipts.filter(r => r.kind === 'reconcile')).toHaveLength(1)
    expect(receipts.filter(r => r.kind === 'begin')).toHaveLength(2)
    expect(await db.workLoopMove.count({ where: { ticketId: 'pg-race', status: 'open' } })).toBe(1)
    if (!first.ok) return
    expect(await beginLoopWork(db, { sessionKey: first.sessionKey, who: FB_WHO, now: LATER, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'session-ended' })
  })


  // The production shape of cmxq8fi9q06efkv9nb8r4hgtf (2026-12-21): a loop claim at fence 3 lapsed, the circuit breaker
  // held the ticket, an authorized steer reset attempts 3 -> 0, and the fresh work_begin was refused as a moved fence.
  const heldAfterLapse = async (id: string, at: Date) => {
    // What returnLapsed's circuit breaker writes for a lapsed claim at MAX_ATTEMPTS (queue-admit.ts), without its stall row.
    await db.workTicket.update({ where: { id }, data: {
      state: 'held', claimedBy: null, leaseUntil: null, updatedAt: at,
      result: 'auto-held: claimed 3 times and never closed. Lift the hold or steer it from the board.',
    } })
  }
  const seedAt = (id: string, attempts: number) => db.workTicket.create({
    data: {
      id, sourceKey: `pg/${id}`, title: `Ticket ${id}`, brief: 'Do the work.', basis: fullContract as never,
      lanes: ['freebuff'], lane: 'freebuff', state: 'ready', attempts, result: null,
    },
  })

  it('reconciles a lapsed fence-3 claim after an authorized steer reset attempts to 0, and gives the old claim no authority', async () => {
    await seedAt('pg-recovered', 2)
    const old = await beginLoopWork(db, { ticketId: 'pg-recovered', who: FB_WHO, by: 'pg-old-chat', now: T0, env: {} })
    if (!old.ok) throw new Error(old.error)
    expect(old.claim.fencingToken).toBe(3)
    const oldSessionId = old.sessionKey.split('.')[0]
    await heldAfterLapse('pg-recovered', LATER)
    const steerAt = new Date(LATER.getTime() + 60_000)
    const steered = await steerTicket(db, 'pg-recovered', 'freebuff', 'council', steerAt)
    expect(steered).toMatchObject({ ok: true, recovery: { action: 'steer', attemptsBefore: 3, attemptsAfter: 0 } })
    expect(await db.workTicket.findUnique({ where: { id: 'pg-recovered' } })).toMatchObject({ state: 'ready', attempts: 0 })
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'active', fencingToken: 3 })

    const beginAt = new Date(steerAt.getTime() + 60_000)
    const fresh = await beginLoopWork(db, { ticketId: 'pg-recovered', who: FB_WHO, by: 'pg-new-chat', now: beginAt, env: {} })
    if (!fresh.ok) throw new Error(`${fresh.code}: ${fresh.error}`)
    expect(fresh.claim.fencingToken).toBe(1)
    expect(fresh.claim.id).not.toBe(old.claim.id)
    expect(fresh.moves.map(m => [m.move, m.status])).toEqual([['wakeUp', 'open']])

    // The old claim, session, move and receipt are kept and closed, never deleted.
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'expired', endReason: 'lease-expired', fencingToken: 3 })
    expect(await db.workLoopSession.findUnique({ where: { id: oldSessionId } })).toMatchObject({ endReason: 'lease-expired', leaseUntil: null })
    expect(await db.workLoopMove.findFirst({ where: { claimId: old.claim.id } })).toMatchObject({ move: 'wakeUp', status: 'expired' })
    expect(await db.workLoopReceipt.findUnique({ where: { id: old.receipt.id } })).toMatchObject({ kind: 'begin', claimId: old.claim.id })
    const rec = await db.workLoopReceipt.findMany({ where: { ticketId: 'pg-recovered', kind: 'reconcile' } })
    expect(rec).toHaveLength(1)
    expect(rec[0].evidence).toMatchObject({ expiredClaimId: old.claim.id, expiredFencingToken: 3, ticketAttempts: 0,
      authorizedReset: { kind: 'recovery', action: 'steer', attemptsBefore: 3, by: 'council' } })
    const ticketAfter = await db.workTicket.findUnique({ where: { id: 'pg-recovered' } })
    expect((ticketAfter?.basis as { recoveries?: unknown[] }).recoveries).toHaveLength(1)
    expect(ticketAfter).toMatchObject({ state: 'claimed', attempts: 1, claimedBy: `freebuff:${fresh.session.playerId}` })

    // Old writers: resume, advance and release with the old key and fence are refused and change nothing.
    const at = new Date(beginAt.getTime() + 60_000)
    expect(await beginLoopWork(db, { sessionKey: old.sessionKey, who: FB_WHO, now: at, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'session-ended' })
    expect(await advanceLoopWork(db, { sessionKey: old.sessionKey, claimId: old.claim.id, fencingToken: 3, summary: 'stale', who: FB_WHO, now: at }))
      .toMatchObject({ ok: false, status: 409 })
    expect(await releaseLoopWork(db, { sessionKey: old.sessionKey, claimId: old.claim.id, fencingToken: 3, reason: 'stale', who: FB_WHO, now: at }))
      .toMatchObject({ ok: false, status: 409 })
    // The old key cannot borrow the new claim's id or fence either.
    expect(await releaseLoopWork(db, { sessionKey: old.sessionKey, claimId: fresh.claim.id, fencingToken: 1, reason: 'borrow', who: FB_WHO, now: at }))
      .toMatchObject({ ok: false })
    expect(await db.workLoopClaim.findUnique({ where: { id: fresh.claim.id } })).toMatchObject({ status: 'active', fencingToken: 1 })
    expect(await db.workLoopClaim.count({ where: { ticketId: 'pg-recovered', status: 'active' } })).toBe(1)
    const renewed = await beginLoopWork(db, { sessionKey: fresh.sessionKey, who: FB_WHO, now: at, env: {} })
    expect(renewed).toMatchObject({ ok: true, claim: { id: fresh.claim.id, fencingToken: 1 } })
  })

  // Reproduce the attended Surveyor handoff with real queue operations, not a fabricated claim row.
  const crossWho: LoopWho = { via: 'oauth', playerId: 'player-1', clientId: 'client-1', scope: 'council' }
  const crossEnv = { CHATGPT_LANE_PLAYER_ID: 'player-1', CHATGPT_LANE_CLIENT_SHA256: createHash('sha256').update('client-1').digest('hex') }
  const crossHandoff = async (id: string) => {
    await seedAt(id, 1)
    await db.workTicket.update({ where: { id }, data: { lane: 'chatgpt', lanes: ['chatgpt'] } })
    const old = await beginLoopWork(db, { ticketId: id, who: crossWho, by: 'cross-old', now: T0, env: crossEnv })
    if (!old.ok) throw new Error(old.error)
    expect(old.claim.fencingToken).toBe(2)
    expect(await returnLapsed(db, LATER)).toBe(1)
    const steerAt = new Date(LATER.getTime() + 60_000)
    const steered = await steerTicket(db, id, 'freebuff', 'council', steerAt)
    expect(steered).toMatchObject({ ok: true, ticket: { lane: 'freebuff', state: 'ready', attempts: 2 } })
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'active', fencingToken: 2 })
    return { old, steerAt, at: new Date(steerAt.getTime() + 60_000) }
  }

  it('reconciles an authorized expired ChatGPT-to-Freebuff transfer once under a concurrent named pull', async () => {
    const id = 'pg-cross-named'
    const { old, steerAt, at } = await crossHandoff(id)
    const [a, b] = await Promise.all([
      beginLoopWork(db, { ticketId: id, who: FB_WHO, by: 'cross-a', now: at, env: {} }),
      beginLoopWork(db2, { ticketId: id, who: FB_WHO, by: 'cross-b', now: at, env: {} }),
    ])
    const winners = [a, b].filter(r => r.ok)
    expect(winners).toHaveLength(1)
    const fresh = winners[0]
    if (!fresh?.ok) throw new Error('no destination claim')
    expect(fresh.claim.fencingToken).toBe(3)
    expect(fresh.session.lane).toBe('freebuff')
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'expired', fencingToken: 2 })
    expect(await db.workLoopSession.findUnique({ where: { id: old.sessionKey.split('.')[0] } })).toMatchObject({ endReason: 'lease-expired', leaseUntil: null })
    expect(await db.workLoopMove.findFirst({ where: { claimId: old.claim.id } })).toMatchObject({ status: 'expired' })
    expect(await db.workLoopReceipt.findUnique({ where: { id: old.receipt.id } })).toMatchObject({ kind: 'begin', claimId: old.claim.id })
    const receipts = await db.workLoopReceipt.findMany({ where: { ticketId: id, kind: 'reconcile' } })
    expect(receipts).toHaveLength(1)
    expect(receipts[0].evidence).toMatchObject({ expiredFencingToken: 2, ticketAttempts: 2, authorizedSteer: { from: 'chatgpt', to: 'freebuff', fromState: 'ready', at: steerAt.toISOString(), by: 'council' } })
    expect(await db.workTicket.findUnique({ where: { id } })).toMatchObject({ state: 'claimed', lane: 'freebuff', attempts: 3 })
    expect(await db.workLoopClaim.count({ where: { ticketId: id, status: 'active' } })).toBe(1)
    expect(await advanceLoopWork(db, { sessionKey: old.sessionKey, claimId: old.claim.id, fencingToken: 2, summary: 'stale', who: crossWho, now: at, env: crossEnv })).toMatchObject({ ok: false, status: 409 })
    expect(await releaseLoopWork(db, { sessionKey: old.sessionKey, claimId: old.claim.id, fencingToken: 2, who: crossWho, now: at, env: crossEnv })).toMatchObject({ ok: false, status: 409 })
  })

  it('reconciles transferred work when the destination pulls its oldest ticket without an id', async () => {
    const id = 'pg-cross-auto'
    const { old, at } = await crossHandoff(id)
    const fresh = await beginLoopWork(db, { lane: 'freebuff', who: FB_WHO, by: 'cross-auto', now: at, env: {} })
    expect(fresh).toMatchObject({ ok: true, claim: { ticketId: id, fencingToken: 3 } })
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'expired' })
    expect(await db.workLoopReceipt.count({ where: { ticketId: id, kind: 'reconcile' } })).toBe(1)
  })

  it('refuses a ready cross-lane record without authorized transfer or with live source session', async () => {
    const id = 'pg-cross-denied'
    const { old, at } = await crossHandoff(id)
    const ticketRow = await db.workTicket.findUniqueOrThrow({ where: { id } })
    await db.workTicket.update({ where: { id }, data: { basis: fullContract as never } })
    expect(await beginLoopWork(db, { ticketId: id, who: FB_WHO, now: at, env: {} })).toMatchObject({ ok: false, code: 'claim-lost' })
    await db.workTicket.update({ where: { id }, data: { basis: ticketRow.basis as never } })
    await db.workLoopSession.update({ where: { id: old.sessionKey.split('.')[0] }, data: { leaseUntil: new Date(at.getTime() + 60_000) } })
    expect(await beginLoopWork(db, { ticketId: id, who: FB_WHO, now: at, env: {} })).toMatchObject({ ok: false, code: 'already-claimed' })
    expect(await db.workLoopClaim.findUnique({ where: { id: old.claim.id } })).toMatchObject({ status: 'active' })
    expect(await db.workTicket.findUnique({ where: { id } })).toMatchObject({ state: 'ready', attempts: 2 })
    expect(await db.workLoopReceipt.count({ where: { ticketId: id, kind: 'reconcile' } })).toBe(0)
  })

  it('reconciles after a reviewed retry reset, keeping the failure on record', async () => {
    await seedAt('pg-retried', 1)
    const old = await beginLoopWork(db, { ticketId: 'pg-retried', who: FB_WHO, by: 'pg-old', now: T0, env: {} })
    if (!old.ok) throw new Error(old.error)
    expect(old.claim.fencingToken).toBe(2)
    await db.workTicket.update({ where: { id: 'pg-retried' }, data: { state: 'failed', claimedBy: null, leaseUntil: null, result: 'broke' } })
    const retried = await retryTicket(db, 'pg-retried', 'aar/pg-retried.md', 'council', LATER)
    expect(retried).toMatchObject({ ok: true, ticket: { state: 'ready', attempts: 0 } })
    const fresh = await beginLoopWork(db, { ticketId: 'pg-retried', who: FB_WHO, by: 'pg-new', now: new Date(LATER.getTime() + 1000), env: {} })
    expect(fresh).toMatchObject({ ok: true, claim: { fencingToken: 1 } })
    const rec = await db.workLoopReceipt.findFirst({ where: { ticketId: 'pg-retried', kind: 'reconcile' } })
    expect(rec?.evidence).toMatchObject({ authorizedReset: { kind: 'retry', attemptsBefore: 2 } })
  })

  it('still refuses an unrecorded fence reset, a reset that predates the claim, and a live claim, without mutation', async () => {
    // Attempts moved with no recovery on record: stale, as before.
    await seedAt('pg-unrecorded', 2)
    const a = await beginLoopWork(db, { ticketId: 'pg-unrecorded', who: FB_WHO, by: 'a', now: T0, env: {} })
    if (!a.ok) throw new Error(a.error)
    await db.workTicket.update({ where: { id: 'pg-unrecorded' }, data: { state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0 } })
    expect(await beginLoopWork(db, { ticketId: 'pg-unrecorded', who: FB_WHO, by: 'a2', now: LATER, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'claim-lost' })
    expect(await db.workLoopClaim.findUnique({ where: { id: a.claim.id } })).toMatchObject({ status: 'active' })
    expect(await db.workLoopReceipt.count({ where: { ticketId: 'pg-unrecorded', kind: 'reconcile' } })).toBe(0)

    // A recovery written before the claim began cannot explain that claim's fence.
    await seedAt('pg-early', 0)
    const early = { action: 'steer', at: new Date(T0.getTime() - 60_000).toISOString(), by: 'council', attemptsBefore: 3, attemptsAfter: 0 }
    await db.workTicket.update({ where: { id: 'pg-early' }, data: { basis: { ...fullContract, recoveries: [early] } as never } })
    const b = await beginLoopWork(db, { ticketId: 'pg-early', who: FB_WHO, by: 'b', now: T0, env: {} })
    if (!b.ok) throw new Error(b.error)
    await db.workTicket.update({ where: { id: 'pg-early' }, data: { state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0 } })
    expect(await beginLoopWork(db, { ticketId: 'pg-early', who: FB_WHO, by: 'b2', now: LATER, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'claim-lost' })
    expect(await db.workLoopClaim.findUnique({ where: { id: b.claim.id } })).toMatchObject({ status: 'active' })

    // A recorded reset never displaces a claim whose lease is still live.
    await seedAt('pg-live', 2)
    const c = await beginLoopWork(db, { ticketId: 'pg-live', who: FB_WHO, by: 'c', now: T0, env: {} })
    if (!c.ok) throw new Error(c.error)
    const soon = new Date(T0.getTime() + 60_000)
    await db.workTicket.update({ where: { id: 'pg-live' }, data: { state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0,
      basis: { ...fullContract, recoveries: [{ ...early, at: soon.toISOString() }] } as never } })
    expect(await beginLoopWork(db, { ticketId: 'pg-live', who: FB_WHO, by: 'c2', now: new Date(soon.getTime() + 1000), env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'already-claimed' })
    expect(await db.workLoopClaim.findUnique({ where: { id: c.claim.id } })).toMatchObject({ status: 'active', fencingToken: 3 })
  })

  it('renews only before expiry, keeps stale refusal mutation-free, and makes release idempotent', async () => {
    await seedTicket('pg-renew')
    const begun = await beginLoopWork(db, { ticketId: 'pg-renew', who: FB_WHO, by: 'pg-renew-chat', now: T0, env: {} })
    if (!begun.ok) throw new Error(begun.error)
    const plus20 = new Date(T0.getTime() + 20 * 60 * 1000)
    const renewed = await beginLoopWork(db, { sessionKey: begun.sessionKey, who: FB_WHO, now: plus20, env: {} })
    expect(renewed).toMatchObject({ ok: true, claim: { id: begun.claim.id, fencingToken: 1 } })
    if (!renewed.ok) return
    expect(new Date(renewed.claim.leaseUntil).getTime()).toBe(plus20.getTime() + LOOP_LEASE_MS)
    const plus35 = new Date(T0.getTime() + 35 * 60 * 1000)
    const stillLive = await beginLoopWork(db, { sessionKey: begun.sessionKey, who: FB_WHO, now: plus35, env: {} })
    expect(stillLive).toMatchObject({ ok: true, claim: { id: begun.claim.id, fencingToken: 1 } })
    const plus66 = new Date(T0.getTime() + 66 * 60 * 1000)
    expect(await beginLoopWork(db, { sessionKey: begun.sessionKey, who: FB_WHO, now: plus66, env: {} }))
      .toMatchObject({ ok: false, status: 409, code: 'claim-ended' })
    expect(await releaseLoopWork(db, {
      sessionKey: begun.sessionKey, claimId: begun.claim.id, fencingToken: 1, reason: 'too late', who: FB_WHO, now: plus66,
    })).toMatchObject({ ok: false, status: 409, code: 'claim-expired' })
    expect(await db.workLoopClaim.findUnique({ where: { id: begun.claim.id } })).toMatchObject({ status: 'active' })
    expect(await db.workLoopSession.findUnique({ where: { id: begun.sessionKey.split('.')[0] } })).toMatchObject({ endedAt: null })
    expect(await db.workTicket.findUnique({ where: { id: 'pg-renew' } })).toMatchObject({ state: 'claimed', claimedBy: `freebuff:${begun.session.playerId}` })

    await seedTicket('pg-release')
    const fresh = await beginLoopWork(db, { ticketId: 'pg-release', who: FB_WHO, by: 'pg-release-chat', now: T0, env: {} })
    if (!fresh.ok) throw new Error(fresh.error)
    const plus5 = new Date(T0.getTime() + 5 * 60 * 1000)
    const released = await releaseLoopWork(db, {
      sessionKey: fresh.sessionKey, claimId: fresh.claim.id, fencingToken: 1, reason: 'hand back', who: FB_WHO, now: plus5,
    })
    if (!released.ok) throw new Error(released.error)
    const again = await releaseLoopWork(db, {
      sessionKey: fresh.sessionKey, claimId: fresh.claim.id, fencingToken: 1, reason: 'hand back', who: FB_WHO, now: plus5,
    })
    expect(again).toMatchObject({ ok: true, alreadyDone: true, receipt: { id: released.receipt.id } })
    expect(await db.workLoopReceipt.findUnique({ where: { id: released.receipt.id } })).toMatchObject({ kind: 'release' })
    const plus6 = new Date(T0.getTime() + 6 * 60 * 1000)
    const reclaimed = await beginLoopWork(db, { ticketId: 'pg-release', who: FB_WHO, by: 'pg-release-chat-2', now: plus6, env: {} })
    expect(reclaimed).toMatchObject({ ok: true, nextStage: 'wakeUp', claim: { fencingToken: 2 } })
  })
})

describe('loop MCP tool definitions', () => {
  it('publishes begin, advance, finish and release with close evidence required', () => {
    expect(LOOP_TOOLS.map(t => t.name)).toEqual(['work_begin', 'work_advance', 'work_finish', 'work_release'])
    const finish = LOOP_TOOLS.find(t => t.name === 'work_finish')!
    expect(finish.inputSchema.required).toContain('evidence')
    expect(finish.inputSchema.required).toContain('fencingToken')
    expect(LOOP_TOOLS.every(t => t.annotations.readOnlyHint === false)).toBe(true)
    const descriptions = Object.fromEntries(LOOP_TOOLS.map(t => [t.name, t.description]))
    expect(descriptions.work_begin).toContain(LANE_SLOT_RULE)
    expect(descriptions.work_begin).toContain('live slots')
    expect(descriptions.work_begin).toContain('no_slots_available')
    expect(descriptions.work_begin).toContain('lane token works only its own lane')
    expect(descriptions.work_advance).toContain('heartbeat')
    expect(descriptions.work_advance).toContain('frees the lane slot')
    expect(descriptions.work_finish).toContain('frees the lane slot')
    expect(descriptions.work_release).toContain('free its lane slot')
    expect(descriptions.work_release).toContain('first receipt')
  })
})

describe.skipIf(!process.env.BARS_RETAINED_INTERVIEW_DIR)('Integrate and Accelerate: retained Open Up via actual named work-loop scope', () => {
  const privateDir = process.env.BARS_RETAINED_INTERVIEW_DIR
  const cases: [string,string,string,string][] = privateDir
    ? (JSON.parse(readFileSync(privateDir+'/bindings.json','utf8')).bindings as {statePath:string;ticket:string;frame:string;stateSha:string}[])
      .map(b=>[b.statePath.split('/')[1],b.ticket,b.frame,b.stateSha])
    : []
  const who:LoopWho={via:'oauth',scope:'council',playerId:'fixture-operator',access:'admin'}
  for(const [name,id,frame,sha] of cases) {
    it.skipIf(!privateDir)(name+' retains original bytes and uses existing claim; rejects foreign/stale actor/frame', async()=>{
      const {db,deps}=fakeLoopDb([fbTicket(id)])
      const workerDeps={...deps,workerPlayer:async()=>({id:'fixture-surveyor'})} as LoopDeps
      const begin=await beginLoopWork(db,{ticketId:id,worker:'Surveyor',who,now:NOW},workerDeps)
      if(!begin.ok) throw Error(begin.error)
      const auth={ticket:id,sessionKey:begin.sessionKey,claimId:begin.claim.id,fencingToken:begin.claim.fencingToken,who,now:NOW}
      const actor=await resolveNamedWorkActor(db,auth)
      if(!actor.ok) throw Error(actor.reason)
      expect(actor.actorPlayerId).toBe('fixture-surveyor')
      expect((await resolveNamedWorkActor(db,{...auth,ticket:'other-ticket'})).ok).toBe(false)
      expect((await resolveNamedWorkActor(db,{...auth,fencingToken:auth.fencingToken+1})).ok).toBe(false)
      expect((await resolveNamedWorkActor(db,{...auth,who:{...who,playerId:'other-operator'}})).ok).toBe(false)
      expect((await resolveNamedWorkActor(db,{...auth,now:new Date(NOW.getTime()+LOOP_LEASE_MS+1)})).ok).toBe(false)
      const bytes=readFileSync(privateDir+'/'+name+'.json')
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha)
      const state=JSON.parse(bytes.toString())
      // Exact answer chosen in this isolated fixture, not a human or live agent confirmation.
      const binding={ticket:id,frame,sessionId:state.interview_id,statePath:'ouroboros-intake/'+name+'/state.json',stateSha:sha,revision:state.requirement_input_revision,goal:state.rounds.at(-1).user_response.trim()}
      const doc={body:JSON.stringify({bindings:[binding]})}
      const witness=AgentOuroborosInterviewSchema.parse({source:'agent-ouroboros',sessionId:binding.sessionId,statePath:binding.statePath,stateSha:sha,revision:binding.revision,sourceRecord:'fixture-binding',actorPlayerId:actor.actorPlayerId,goal:binding.goal,decision:'choose'})
      const requested={...witness,ticket:id,frame}
      expect(verifyNamedInterviewScope(requested,bytes,doc,actor)).toBeNull()
      expect(verifyNamedInterviewScope({...requested,frame:frame==='root'?'bar:wrong':'root'},bytes,doc,actor)).not.toBeNull()
      expect(verifyNamedInterviewScope({...requested,actorPlayerId:'other-worker'},bytes,doc,actor)).not.toBeNull()
      expect(verifyNamedInterviewScope(requested,bytes,doc,null)).not.toBeNull()
      const ledger:MoveRecord[]=[{move:'wakeUp',cites:['ticket:'+id]}]
      if(frame!=='root') ledger.push({move:'wakeUp',frame,parentFrame:'root',cites:['ticket:'+id]})
      const rec:MoveRecord={move:'openUp',frame,interview:witness}
      expect(checkMove(ledger,rec,{actor:'agent'}).ok).toBe(false)
      expect(checkMove(ledger,rec,{actor:'agent',interviewVerified:true}).ok).toBe(true)
      const move=buildMoveLog({ticket:id,move:'openUp',result:'Isolated fixture choice',agent:actor.workerName,agentPlayerId:actor.actorPlayerId,record:rec,at:NOW.toISOString()})
      expect(move.ok).toBe(true)
      if(move.ok) expect(JSON.stringify(move.data)).not.toContain(begin.sessionKey)
      expect(nextMove([...ledger,rec],frame).next).toBe('cleanUp')
    })
  }
})
