import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { claimTicket, MAX_ATTEMPTS, returnLapsed, steerTicket, unholdTicket } from '../queue'
import { ticketBoundary } from '../recovery'
import { claimChatgptWork, checkpointChatgptWork, inheritChatgptContext, type LaneWho } from '../chatgpt-lane'
import { CAP_LIVE_MS, FREEBB_LEASE_MS, LANES, LANE_WORKERS, LEASE_MS, lanePullRefusal, leaseMs } from '../lanes'

const now = new Date('2026-11-19T00:00:00Z')
function db(live: number) {
  const queryRaw = vi.fn(async () => [{ id: 't1' }])
  return {
    queryRaw,
    db: {
      workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => live), findMany: vi.fn(async () => []) },
      $queryRaw: queryRaw,
    } as never,
  }
}

describe('the per-lane worker cap', () => {
  it('holds a lease for six hours', () => {
    expect(LEASE_MS).toBe(6 * 60 * 60 * 1000)
  })
  it('counts a claim against the cap only for three hours after its last touch', async () => {
    const count = vi.fn(async () => 0)
    const d = { workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), count, findMany: vi.fn(async () => []) }, $queryRaw: vi.fn(async () => [{ id: 't1' }]) } as never
    await claimTicket(d, 'claude', 'pickup routine', now)
    expect(CAP_LIVE_MS).toBeLessThan(LEASE_MS)
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ lane: 'claude', state: 'claimed',
      updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) } }) })
  })
  it('refuses a claim when the lane already holds its live claims', async () => {
    const { db: d, queryRaw } = db(LANE_WORKERS)
    expect(await claimTicket(d, 'claude', 'pickup routine', now)).toBeNull()
    expect(queryRaw).not.toHaveBeenCalled()
  })
  it('follows WORK_LANE_CEILINGS, the same number work_begin reads, so raising it really opens a slot', async () => {
    vi.stubEnv('WORK_LANE_CEILINGS', `claude=${LANE_WORKERS + 1}`)
    try {
      expect(await claimTicket(db(LANE_WORKERS).db, 'claude', 'pickup routine', now)).toMatchObject({ id: 't1' })
      expect(await claimTicket(db(LANE_WORKERS + 1).db, 'claude', 'pickup routine', now)).toBeNull()
    } finally { vi.unstubAllEnvs() }
  })
  it('takes a claim while the lane has a free worker', async () => {
    const { db: d, queryRaw } = db(LANE_WORKERS - 1)
    expect(await claimTicket(d, 'claude', 'pickup routine', now)).toMatchObject({ id: 't1' })
    expect(queryRaw).toHaveBeenCalledTimes(1)
  })
  it('lets the settle pass claim a ticket only to close it, even in a full lane', async () => {
    const { db: d } = db(LANE_WORKERS + 10)
    expect(await claimTicket(d, 'claude', 'settle', now, 'x')).toMatchObject({ id: 't1' })
  })
})

describe('the Freebuff lane is its own', () => {
  it('holds its claim four hours, and six in every other lane', () => {
    expect(FREEBB_LEASE_MS).toBe(4 * 60 * 60 * 1000)
    expect(leaseMs('freebuff')).toBe(FREEBB_LEASE_MS)
    expect(leaseMs('claude')).toBe(LEASE_MS)
  })
  it('is pulled only by its own environment, never by the council token', () => {
    expect(lanePullRefusal('freebuff', 'council') ?? '').toMatch(/^The freebuff lane is pulled only from Freebuff itself/)
    expect(lanePullRefusal('freebuff', 'lane')).toBeNull()
    expect(lanePullRefusal('claude', 'council')).toBeNull()
    expect(lanePullRefusal('deepai', 'council')).toBeNull()
  })
  it('gives the FreeMilk lane the same fence, and the six-hour lease', () => {
    expect(LANES).toContain('freemilk')
    expect(leaseMs('freemilk')).toBe(LEASE_MS)
    expect(lanePullRefusal('freemilk', 'council') ?? '').toMatch(/^The freemilk lane is pulled only from FreeMilk itself/)
    expect(lanePullRefusal('freemilk', 'lane')).toBeNull()
  })
})

function recoveryDb(tickets: Record<string, unknown>[], lanes: { lane: string; dry: boolean; dryUntil: Date | null }[] = []) {
  return {
    workLane: { findMany: vi.fn(async () => lanes), upsert: vi.fn() },
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => tickets.find(t => t.id === where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { lane: string; state: string } }) =>
        tickets.filter(t => t.lane === where.lane && t.state === where.state)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t }),
      updateMany: vi.fn(async ({ where, data }: { where: { state: string; leaseUntil?: { lt: Date }; attempts?: { gte: number } }; data: Record<string, unknown> }) => {
        const hit = tickets.filter(t => t.state === where.state
          && (!where.leaseUntil || (t.leaseUntil instanceof Date && t.leaseUntil < where.leaseUntil.lt))
          && (!where.attempts || (t.attempts as number) >= where.attempts.gte))
        hit.forEach(t => Object.assign(t, data))
        return { count: hit.length } }),
      count: vi.fn(async () => 0),
    },
    $queryRaw: vi.fn(async (_s: TemplateStringsArray, ...v: unknown[]) => {
      const lane = v[3] as string, id = v[4] as string | null | undefined
      const row = tickets.filter(t => t.lane === lane && t.state === 'ready' && (!id || t.id === id))[0]
      if (!row) return []
      Object.assign(row, { state: 'claimed', claimedBy: v[0], leaseUntil: v[1], updatedAt: v[2], attempts: ((row.attempts as number | undefined) ?? 0) + 1 })
      return [row]
    }),
  } as never
}

describe('auto-hold recovery boundaries', () => {
  const now = new Date('2026-12-17T05:00:00Z')
  const autoHeld = (extra: Record<string, unknown> = {}) => [{
    id: 'a', state: 'held', lane: 'chatgpt', lanes: ['chatgpt', 'claude'], attempts: MAX_ATTEMPTS,
    claimedBy: null, leaseUntil: null, result: `auto-held: claimed ${MAX_ATTEMPTS} or more times and never closed. Lift the hold or steer it from the board.`,
    basis: { rows: ['q1'], laneSession: { claimId: 'old-claim', fencingToken: MAX_ATTEMPTS, checkpoints: [{ n: 1, summary: 'keep me' }] } },
    createdAt: now, updatedAt: now, ...extra,
  }]

  it('reproduces the boundary: a steered auto-hold is claimable and keeps its history', async () => {
    const tickets = autoHeld()
    const db = recoveryDb(tickets)
    const steered = await steerTicket(db, 'a', 'claude', 'council', now)
    expect(steered.ok).toBe(true)
    const claimed = await claimTicket(db, 'claude', 'worker', now)
    expect(claimed).toMatchObject({ id: 'a', lane: 'claude', attempts: 1 })
    expect(tickets[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1, result: null })
    expect((tickets[0].basis as Record<string, unknown>).laneSession).toMatchObject({ claimId: 'old-claim', fencingToken: MAX_ATTEMPTS })
    expect((tickets[0].basis as unknown as { recoveries: unknown[] }).recoveries).toHaveLength(1)
    expect((tickets[0].basis as unknown as { recoveries: Record<string, unknown>[] }).recoveries[0]).toMatchObject({
      action: 'steer', by: 'council', cause: 'circuit-breaker', attemptsBefore: MAX_ATTEMPTS, attemptsAfter: 0,
    })
  })

  it('unhold records the auto-hold it lifts and keeps laneSession checkpoints', async () => {
    const tickets = autoHeld()
    const recovered = await unholdTicket(recoveryDb(tickets), 'a', 'owner', now)
    expect(recovered).toMatchObject({ ok: true, recovery: { action: 'unhold', by: 'owner', cause: 'circuit-breaker', attemptsBefore: MAX_ATTEMPTS, attemptsAfter: 0 } })
    expect(tickets[0]).toMatchObject({ state: 'ready', attempts: 0, result: null })
    const basis = tickets[0].basis as Record<string, unknown>
    expect(basis.laneSession).toMatchObject({ claimId: 'old-claim', checkpoints: [{ n: 1, summary: 'keep me' }] })
    expect((basis.recoveries as Record<string, unknown>[])[0]).toMatchObject({ previousResult: expect.stringMatching(/^auto-held:/), attemptsBefore: MAX_ATTEMPTS })
  })

  it('keeps the retry bounded: three fresh lapses after recovery auto-hold the ticket again', async () => {
    const tickets = autoHeld()
    const db = recoveryDb(tickets)
    expect((await steerTicket(db, 'a', 'claude', 'council', now)).ok).toBe(true)
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      expect(await claimTicket(db, 'claude', 'worker', now)).toMatchObject({ id: 'a', attempts: i + 1 })
      ;(tickets[0] as { leaseUntil: Date | null }).leaseUntil = new Date(now.getTime() - 1000)
      await returnLapsed(db, now)
      if (i < MAX_ATTEMPTS - 1) expect(tickets[0].state).toBe('ready')
    }
    expect(tickets[0]).toMatchObject({ state: 'held', attempts: MAX_ATTEMPTS })
    expect(String(tickets[0].result)).toMatch(/^auto-held:/)
  })

  it('refuses a dark target or a claimed ticket with typed boundaries and no state change', async () => {
    const held = autoHeld()
    const dryDb = recoveryDb(held, [{ lane: 'claude', dry: true, dryUntil: null }])
    const dark = await steerTicket(dryDb, 'a', 'claude', 'council', now)
    expect(dark).toMatchObject({ ok: false, status: 409, cause: 'dark-lane' })
    expect((dark as { boundary: { remediation: { permitted: boolean }[] } }).boundary.remediation.some(r => r.permitted)).toBe(true)
    expect(held[0]).toMatchObject({ state: 'held', lane: 'chatgpt', attempts: MAX_ATTEMPTS })

    const active = [{ id: 'c1', state: 'claimed', lane: 'claude', lanes: ['claude'], attempts: 1, leaseUntil: new Date(now.getTime() + 3600_000), basis: {} }]
    const na = await steerTicket(recoveryDb(active), 'c1', 'chatgpt', 'owner', now)
    expect(na).toMatchObject({ ok: false, status: 409, cause: 'active-claim' })
    expect(active[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })

    const expired = [{ id: 'e1', state: 'claimed', lane: 'claude', lanes: ['claude'], attempts: 1, leaseUntil: new Date(now.getTime() - 1000), basis: {} }]
    const ex = await steerTicket(recoveryDb(expired), 'e1', 'chatgpt', 'owner', now)
    expect(ex).toMatchObject({ ok: false, status: 409, cause: 'expired-claim' })
    expect(expired[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })
  })

  it('distinguishes intentional hold, dark lane, active claim, expired claim and circuit breaker', () => {
    const at = { at: now.toISOString(), by: 'thread', reason: 'needs his Mac' }
    const cases = {
      'intentional-hold': ticketBoundary({ state: 'held', lane: 'claude', attempts: 1, result: 'needs his Mac', basis: { hold: at } }, { now }),
      'dark-lane': ticketBoundary({ state: 'ready', lane: 'claude', attempts: 0, basis: {} }, { now, dry: new Set(['claude']) }),
      'active-claim': ticketBoundary({ state: 'claimed', lane: 'claude', attempts: 1, leaseUntil: new Date(now.getTime() + 3600_000), basis: {} }, { now }),
      'expired-claim': ticketBoundary({ state: 'claimed', lane: 'claude', attempts: 1, leaseUntil: new Date(now.getTime() - 1000), basis: {} }, { now }),
      'circuit-breaker': ticketBoundary(autoHeld()[0], { now }),
    }
    for (const [cause, b] of Object.entries(cases)) {
      expect(b.cause).toBe(cause)
      expect(b.reason.length).toBeGreaterThan(10)
      expect(b.evidence).toMatchObject({ maxAttempts: MAX_ATTEMPTS })
      expect(b.authority.length).toBeGreaterThan(0)
      expect(b.remediation.length).toBeGreaterThan(0)
      expect(b.remediation.every(r => typeof r.permitted === 'boolean' && r.operation && r.detail)).toBe(true)
      expect(b.verification.length).toBeGreaterThan(0)
      expect(b.continuation.length).toBeGreaterThan(5)
    }
    expect(ticketBoundary({ state: 'held', lane: 'claude', attempts: MAX_ATTEMPTS, result: 'auto-held: x', basis: {} }, { now, dry: new Set(['deepai']), targetLane: 'deepai' }).cause).toBe('dark-lane')
  })
})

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
function chatDb(tickets: Row[]) {
  const tally = (rows: Row[], by: string[]) => {
    const m = new Map<string, Row>()
    for (const t of rows) {
      const key = by.map(b => String(t[b])).join('|')
      const e = m.get(key) ?? Object.fromEntries(by.map(b => [b, t[b]]))
      e._count = { _all: (e._count?._all ?? 0) + 1 }; e._max = { updatedAt: t.updatedAt }; m.set(key, e)
    }
    return [...m.values()]
  }
  const now = new Date('2026-12-11T20:00:00Z')
  return {
    workLane: {
      findUnique: async () => null, findMany: async () => [], upsert: async () => {},
    },
    workTicket: {
      findUnique: async ({ where }: Row) => tickets.find(t => matches(t, where)) ?? null,
      findFirst: async ({ where, orderBy }: Row) => tickets.filter(t => matches(t, where))
        .sort((a, b) => orderBy?.createdAt === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt)[0] ?? null,
      findMany: async ({ where }: Row) => tickets.filter(t => matches(t, where)),
      create: async ({ data }: Row) => {
        const t = { id: 't' + (tickets.length + 1), state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0,
          createdAt: new Date(now.getTime() + tickets.length), updatedAt: now, basis: {}, lanes: ['chatgpt'], ...data }
        tickets.push(t); return t },
      update: async ({ where, data }: Row) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); t.updatedAt = now; return t },
      updateMany: async ({ where, data }: Row) => { const hit = tickets.filter(t => matches(t, where)); hit.forEach(t => Object.assign(t, data)); return { count: hit.length } },
      count: async ({ where }: Row) => tickets.filter(t => matches(t, where)).length,
      groupBy: async ({ by, where }: Row) => tally(tickets.filter(t => matches(t, where)), by),
    },
    $queryRaw: async (_s: TemplateStringsArray, ...v: unknown[]) => {
      const lane = v[3] as string, id = v[4] as string | null
      const row = tickets.filter(t => t.lane === lane && t.state === 'ready' && (!id || t.id === id)).sort((a, b) => a.createdAt - b.createdAt)[0]
      if (!row) return []
      row.state = 'claimed'; row.claimedBy = v[0] as string; row.leaseUntil = v[1] as Date; row.attempts += 1; row.updatedAt = v[2] as Date
      return [row]
    },
  } as never
}

describe('auto-hold recovery fence for interactive claims', () => {
  it('recovers an auto-held interactive claim with a fresh fence and keeps its checkpoints', async () => {
    const client = 'chatgpt-connector-fixture'
    const env = { CHATGPT_LANE_PLAYER_ID: 'test-admin', CHATGPT_LANE_CLIENT_SHA256: createHash('sha256').update(client).digest('hex') }
    const who: LaneWho = { via: 'oauth', playerId: 'test-admin', clientId: client, scope: 'council' }
    const at = new Date('2026-12-11T20:00:00Z')
    const checkpoints = [{ n: 1, at: at.toISOString(), by: 'chatgpt:test-admin', summary: 'step one' }]
    const session = { claimId: 'old-claim', fencingToken: MAX_ATTEMPTS, claimant: 'chatgpt:test-admin', principal: 'test-admin',
      clientHash: env.CHATGPT_LANE_CLIENT_SHA256, claimedAt: at.toISOString(), leaseUntil: at.toISOString(), renewals: 0, checkpoints }
    const tickets: Row[] = [{ id: 't1', title: 'Q03.1 Recover Qualification', brief: 'Recover the qualification quest.',
      basis: { rows: ['q03-1'], laneSession: session }, lane: 'chatgpt', lanes: ['chatgpt'], state: 'held', claimedBy: null,
      leaseUntil: null, attempts: MAX_ATTEMPTS,
      result: `auto-held: claimed ${MAX_ATTEMPTS} or more times and never closed. Lift the hold or steer it from the board.`,
      createdAt: at, updatedAt: at }]
    const db = chatDb(tickets)
    const recovered = await unholdTicket(db, 't1', 'council', at)
    expect(recovered).toMatchObject({ ok: true, recovery: { cause: 'circuit-breaker', attemptsBefore: MAX_ATTEMPTS, attemptsAfter: 0 } })
    expect(tickets[0]).toMatchObject({ state: 'ready', lane: 'chatgpt', attempts: 0, result: null })

    const claimed = await claimChatgptWork(db, { who, ticketId: 't1', now: at, env })
    expect(claimed).toMatchObject({ ok: true })
    const claim = (claimed as { ok: true; claim: { claimId: string; fencingToken: number } }).claim
    expect(claim.fencingToken).toBe(1)
    expect(claim.claimId).not.toBe('old-claim')
    const context = (await inheritChatgptContext(db, { who, ticketId: 't1', env })) as { ok: true; checkpoints: { summary: string }[] }
    expect(context.checkpoints.map(c => c.summary)).toEqual(['step one'])

    const staleFence = await checkpointChatgptWork(db, { who, ticketId: 't1', claimId: claim.claimId,
      fencingToken: MAX_ATTEMPTS, summary: 'stale holder', now: at, env })
    expect(staleFence).toMatchObject({ ok: false, reason: 'stale-fencing-token' })
    const oldClaim = await checkpointChatgptWork(db, { who, ticketId: 't1', claimId: 'old-claim',
      fencingToken: MAX_ATTEMPTS, summary: 'old claim', now: at, env })
    expect(oldClaim).toMatchObject({ ok: false, reason: 'wrong-claim' })
  })
})
