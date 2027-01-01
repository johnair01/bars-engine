import { describe, expect, it } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { assessLane, bounceCounts, parseHost, preflight, workerHealth, readBounceCounts, BOUNCE_PAGE_SIZE, type LaneInput } from '../worker-health'

const now = new Date('2026-12-05T12:00:00Z')
const GB = 1024 ** 3
const host = (o: Record<string, unknown> = {}) => `host: ${JSON.stringify({ diskFreeBytes: 50 * GB, inodesFree: 1e6, memFreeBytes: 4 * GB, ...o })}`
const lane = (o: Partial<LaneInput> = {}): LaneInput => ({
  lane: 'claude', lit: true, deck: 2, held: 3, live: 2, beatAt: '2026-12-05T11:55:00Z', beatNote: host(), ...o,
})
const h = (o: Partial<LaneInput> = {}) => assessLane(lane(o), now)
const healthy = (name: string) => h({ lane: name })

/** A Prisma stand-in that answers the reads `laneState` and `workerHealth` make and records every method called. */
function fakeDb(o: {
  ready?: Record<string, number>; claimed?: Record<string, number>; live?: Record<string, number>
  lastClaimAt?: Record<string, string>; claims24h?: Record<string, number>
  beat?: Record<string, { note: string | null; at: string }>
} = {}) {
  const calls: string[] = []
  const groupBy = async (args: {
    by?: string[]; where?: { state?: unknown; leaseUntil?: unknown; updatedAt?: unknown }
    _count?: unknown; _max?: unknown
  }) => {
    calls.push('workTicket.groupBy')
    if (Array.isArray(args.by) && args.by.length === 2) {
      const names = [...new Set([...Object.keys(o.ready ?? {}), ...Object.keys(o.claimed ?? {})])]
      return names.flatMap(name => (['ready', 'claimed'] as const).map(state => ({
        lane: name, state, _count: { _all: (state === 'ready' ? o.ready : o.claimed)?.[name] ?? 0 },
      })))
    }
    if (args.where?.leaseUntil) return Object.entries(o.live ?? {}).map(([name, n]) => ({ lane: name, _count: { _all: n } }))
    if (args._max) return Object.entries(o.lastClaimAt ?? {}).map(([name, at]) => ({ lane: name, _max: { updatedAt: new Date(at) } }))
    return Object.entries(o.claims24h ?? {}).map(([name, n]) => ({ lane: name, _count: { _all: n } }))
  }
  const db = {
    $queryRaw: async () => { calls.push('$queryRaw'); return [] },
    workTicket: { groupBy, findMany: async () => { calls.push('workTicket.findMany'); return [] }, count: async () => { calls.push('workTicket.count'); return 0 } },
    workLane: {
      findMany: async (args: { where?: { dry?: boolean } }) => {
        calls.push('workLane.findMany')
        if (args?.where?.dry) return []
        return Object.entries(o.beat ?? {}).map(([name, b]) => ({ lane: name, note: b.note, updatedAt: new Date(b.at), dry: false, dryUntil: null }))
      },
    },
  }
  return { db: db as unknown as PrismaClient, calls }
}

describe('worker health', () => {
  // Finding 5: measured capacity, never a guess.
  it('reads a lane whose host reports disk and inodes as healthy', () => {
    const r = h()
    expect(r.verdict).toBe('healthy')
    expect(r.capacity).toBe('measured')
    expect(r.eligibility.routing.allowed).toBe(true)
    expect(r.eligibility.claiming.allowed).toBe(true)
  })
  it('disk full', () => expect(h({ beatNote: host({ diskFreeBytes: 0 }) }).reasons).toContain('disk-full'))
  it('inode full', () => expect(h({ beatNote: host({ inodesFree: 3 }) }).reasons).toContain('inodes-full'))
  it('memory low', () => expect(h({ beatNote: host({ memFreeBytes: 1024 }) }).reasons).toContain('memory-low'))
  it('provider exhausted', () => expect(h({ beatNote: host({ providerExhausted: true }) }).verdict).toBe('degraded'))
  it('a heartbeat note with no host line is unmeasured, not healthy, and may not be routed to', () => {
    const r = h({ beatNote: 'ok' })
    expect(r.capacity).toBe('unreported')
    expect(r.verdict).toBe('unmeasured')
    expect(r.reasons).toContain('capacity-unreported')
    expect(r.eligibility.routing.allowed).toBe(false)
    expect(r.eligibility.claiming.allowed).toBe(true)
  })
  it('a calrunian lane that reports no host is unmeasured', () => expect(h({ lane: 'calrunian', beatNote: 'ok' }).capacity).toBe('unreported'))
  it('a host line missing inodes is partial capacity, never healthy', () => {
    const r = h({ beatNote: 'host: {"diskFreeBytes":99999999999}' })
    expect(r.capacity).toBe('partial')
    expect(r.verdict).toBe('unknown')
    expect(r.reasons).toContain('capacity-partial')
    expect(r.eligibility.claiming.allowed).toBe(false)
  })

  // Finding 4: timestamps and counts the caller or the store can break.
  it('a stale heartbeat is stale, not healthy', () => {
    const r = h({ beatAt: '2026-12-05T09:00:00Z' })
    expect(r.verdict).toBe('stale')
    expect(r.reasons).toContain('heartbeat-stale')
  })
  it('no heartbeat is unknown', () => {
    const r = h({ beatAt: null, beatNote: null })
    expect(r.verdict).toBe('unknown')
    expect(r.reasons).toContain('heartbeat-missing')
  })
  it('a malformed timestamp is unreadable, never fresh', () => {
    const r = h({ beatAt: 'yesterday-ish' })
    expect(r.verdict).toBe('unknown')
    expect(r.reasons).toContain('heartbeat-unreadable')
    expect(r.beatAgeMs).toBeNull()
  })
  it('a timestamp far in the future is a broken clock, not a fresh heartbeat', () => {
    const r = h({ beatAt: '2026-12-05T13:00:00Z' })
    expect(r.verdict).toBe('unknown')
    expect(r.reasons).toContain('heartbeat-in-future')
  })
  it('a timestamp a minute ahead is tolerated as clock skew', () => {
    const r = h({ beatAt: '2026-12-05T12:01:00Z' })
    expect(r.verdict).toBe('healthy')
    expect(r.beatAgeMs).toBe(0)
  })
  it('negative and non-numeric counts read as zero instead of poisoning the verdict', () => {
    const r = assessLane({ ...lane({ live: -4, held: Number.NaN, deck: 0 }) }, now)
    expect(r.occupancy.liveClaims).toBe(0)
    expect(r.occupancy.claimedTickets).toBe(0)
    expect(r.verdict).toBe('healthy')
  })

  // Finding 1 and 2: live occupancy, and routing versus claiming.
  it('fills a lane from its live claims, not every claimed ticket', () => {
    const r = h({ live: 8, held: 40 })
    expect(r.occupancy).toEqual({ liveClaims: 8, claimedTickets: 40, workers: 8 })
    expect(r.reasons).toContain('occupied')
    expect(r.eligibility.claiming.allowed).toBe(false)
  })
  it('a lane with finished claims still inside their lease is not occupied', () => {
    const r = h({ live: 2, held: 40 })
    expect(r.reasons).not.toContain('occupied')
    expect(r.verdict).toBe('healthy')
    expect(r.eligibility.claiming.allowed).toBe(true)
  })
  it('a lane over its deck ceiling takes no new work but may still claim its own', () => {
    const r = h({ deck: 20, held: 0, live: 1 })
    expect(r.reasons).toContain('queue-over-ceiling')
    expect(r.eligibility.routing.allowed).toBe(false)
    expect(r.eligibility.claiming.allowed).toBe(true)
    expect(r.verdict).toBe('healthy')
  })
  it('a dark lane is unavailable', () => expect(h({ lit: false }).verdict).toBe('unavailable'))

  it('drops anything but numbers and the one flag', () => {
    expect(parseHost('host: {"diskFreeBytes":5,"token":"sk-secret","logs":"x"}')).toEqual({ diskFreeBytes: 5 })
    expect(parseHost('host: nope')).toBeNull()
  })

  // Finding 3: restrictions before equivalence.
  it('dispatches to a healthy lane', () => {
    const p = preflight({ lane: 'claude' }, [h()])
    expect(p.action).toBe('dispatch')
    expect(p.ok).toBe(true)
    expect(p.alternatives).toEqual([])
  })
  it('never crosses a boundary the caller did not name', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'calrunian' }, [full, h()]).action).toBe('hold')
  })
  it('offers a healthy equivalent as a caller assertion with unverified authorization, and moves nothing', () => {
    const full = h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'calrunian', equivalent: ['claude'] }, [full, healthy('claude')])
    expect(p.action).toBe('offer-alternative')
    expect(p.ok).toBe(false)
    expect(p.alternatives).toEqual([{ lane: 'claude', equivalence: 'caller-asserted', authorization: 'unverified' }])
    expect(p.equivalence).toEqual({ source: 'caller-asserted', verified: false })
    expect(p.note).toContain('caller')
    const again = preflight({ lane: 'calrunian', equivalent: ['claude'] }, [full, healthy('claude')])
    expect(again).toEqual(p)
  })
  it('never offers freebuff, zo or calrunian, even when the caller asserts equivalence', () => {
    const full = h({ lane: 'claude', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'claude', equivalent: ['freebuff', 'zo', 'calrunian'] },
      [full, healthy('freebuff'), healthy('zo'), healthy('calrunian')])
    expect(p.alternatives).toEqual([])
    expect(p.action).toBe('hold')
  })
  it('never offers a lane whose capacity is unreported', () => {
    const full = h({ lane: 'claude', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'claude', equivalent: ['deepai'] }, [full, h({ lane: 'deepai', beatNote: 'ok' })])
    expect(p.alternatives).toEqual([])
    expect(p.action).toBe('hold')
  })
  it('drops an unknown lane name from the equivalence pool', () => {
    const full = h({ lane: 'claude', beatNote: host({ diskFreeBytes: 0 }) })
    const p = preflight({ lane: 'claude', equivalent: ['not-a-lane'] }, [full])
    expect(p.alternatives).toEqual([])
  })
  it('reports the attended Freebuff lane as always open, without a heartbeat blocker, and pull-only for routing', () => {
    const r = healthy('freebuff')
    expect(r.kind).toBe('attended')
    expect(r.alwaysOpen).toBe(true)
    expect(r.reasons).not.toContain('heartbeat-missing')
    expect(r.reasons).not.toContain('heartbeat-stale')
    expect(r.reasons).not.toContain('capacity-unreported')
    expect(r.reasons).toContain('attended-pull-only')
    expect(r.verdict).toBe('healthy')
    expect(r.eligibility.claiming.allowed).toBe(true)
    expect(r.eligibility.routing.allowed).toBe(false)
  })
  it('reports the attended FreeMilk lane as always open and pull-only, and never an alternative to another lane', () => {
    const r = healthy('freemilk')
    expect(r.kind).toBe('attended')
    expect(r.alwaysOpen).toBe(true)
    expect(r.reasons).toContain('attended-pull-only')
    expect(r.eligibility.claiming.allowed).toBe(true)
    expect(r.eligibility.routing.allowed).toBe(false)
    const noBeat = assessLane(lane({ lane: 'freemilk', lit: false, beatAt: null, beatNote: null }), now)
    expect(noBeat).toMatchObject({ kind: 'attended', alwaysOpen: true, verdict: 'healthy' })
    expect(noBeat.eligibility.claiming.allowed).toBe(true)
    const full = h({ lane: 'claude', beatNote: host({ diskFreeBytes: 0 }) })
    expect(preflight({ lane: 'claude', equivalent: ['freemilk'] }, [full, healthy('freemilk')]).alternatives).toEqual([])
  })
  it('claims an attended lane with no heartbeat at all, and keeps automated lanes fenced without one', () => {
    const attended = assessLane(lane({ lane: 'freebuff', lit: false, beatAt: null, beatNote: null }), now)
    expect(attended).toMatchObject({ kind: 'attended', alwaysOpen: true, verdict: 'healthy', beatAgeMs: null, capacity: 'unreported' })
    expect(attended.reasons).toEqual(['attended-pull-only'])
    expect(attended.eligibility.claiming.allowed).toBe(true)
    expect(attended.eligibility.routing.allowed).toBe(false)
    expect(attended.occupancy).toEqual({ liveClaims: 2, claimedTickets: 3, workers: 8 })
    // An attended lane at its worker occupancy still refuses claims.
    expect(assessLane(lane({ lane: 'freebuff', live: 8, held: 40, beatAt: null, beatNote: null }), now).eligibility.claiming.allowed).toBe(false)

    const automated = assessLane(lane({ lane: 'deepai', lit: false, beatAt: null, beatNote: null }), now)
    expect(automated).toMatchObject({ kind: 'automated', alwaysOpen: false })
    expect(automated.reasons).toContain('heartbeat-missing')
    expect(automated.eligibility.claiming.allowed).toBe(false)
  })
  it('reports all interactive lanes as identity-bound pull-only without requiring a worker heartbeat', () => {
    for (const name of ['chatgpt', 'claude-team', 'gemini']) {
      const r = h({ lane: name, beatAt: null, beatNote: null, deck: 30, held: 3, live: 3 })
      expect(r).toMatchObject({ kind: 'interactive', requiresOwnIdentity: true, alwaysOpen: false, capacity: 'unreported' })
      expect(r.reasons).not.toContain('heartbeat-missing')
      expect(r.reasons).toContain('interactive-pull-only')
      expect(r.eligibility.claiming.allowed).toBe(true)
      expect(r.eligibility.routing.allowed).toBe(false)
      expect(r.verdict).toBe('unmeasured')
      expect(preflight({ lane: name, equivalent: ['claude'] }, [r, healthy('claude')]).alternatives).toEqual([])
      expect(h({ lane: name, lit: false, beatAt: null, beatNote: null }).eligibility.claiming.allowed).toBe(false)
      expect(h({ lane: name, live: 8, beatAt: null, beatNote: null }).eligibility.claiming.allowed).toBe(false)
    }
  })
  it('never offers interactive sessions as unattended alternatives even when callers assert equivalent capabilities', () => {
    const blocked = h({ lane: 'claude', beatAt: null, beatNote: null })
    const interactive = ['chatgpt', 'claude-team', 'gemini'].map(healthy)
    expect(preflight({ lane: 'claude', equivalent: ['chatgpt', 'claude-team', 'gemini'] }, [blocked, ...interactive]).alternatives).toEqual([])
  })
  it('holds for a lane with no telemetry row', () => {
    const p = preflight({ lane: 'nowhere' }, [h()])
    expect(p.action).toBe('hold')
    expect(p.routing.reasons).toEqual(['lane-unlisted'])
    expect(p.claiming.allowed).toBe(false)
  })

  // Finding 6: remediation is a report, not a limit.
  it('reports remediation as advisory and caps the reported count at two', () => {
    const p = preflight({ lane: 'claude', attempts: 5 }, [h()])
    expect(p.remediation).toMatchObject({ mode: 'advisory', enforced: false, attempts: 2, max: 2, inputValid: true })
    expect(p.remediation.note).toContain('Advisory')
  })
  it('marks an invalid attempt count instead of trusting it', () => {
    for (const attempts of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const p = preflight({ lane: 'claude', attempts }, [h()])
      expect(p.remediation, String(attempts)).toMatchObject({ attempts: 0, inputValid: false, enforced: false })
    }
    expect(preflight({ lane: 'claude' }, [h()]).remediation.inputValid).toBe(true)
  })

  it('recovers once storage is restored', () => {
    const bad = preflight({ lane: 'calrunian' }, [h({ lane: 'calrunian', beatNote: host({ diskFreeBytes: 0 }) })])
    const good = preflight({ lane: 'calrunian' }, [h({ lane: 'calrunian' })])
    expect(bad.ok).toBe(false)
    expect(good.ok).toBe(true)
  })

  // Absence of state mutation: the capability only reads.
  it('reads live occupancy and builds the same board without any write call', async () => {
    const { db, calls } = fakeDb({
      ready: { claude: 3 }, claimed: { claude: 5 }, live: { claude: 2 }, claims24h: { claude: 7 },
      lastClaimAt: { claude: '2026-12-05T11:50:00Z' },
      beat: { claude: { note: host(), at: '2026-12-05T11:55:00Z' } },
    })
    const r = await workerHealth(db, now)
    const claude = r.lanes.find(l => l.lane === 'claude')!
    expect(claude.occupancy).toEqual({ liveClaims: 2, claimedTickets: 5, workers: 8 })
    expect(claude.verdict).toBe('healthy')
    expect(claude.eligibility.routing.allowed).toBe(true)
    expect(calls.every(c => c === 'workTicket.groupBy' || c === '$queryRaw' || c === 'workLane.findMany')).toBe(true)
    expect(calls.some(c => /create|update|upsert|delete|count/.test(c))).toBe(false)
  })
})

describe('bounce counts', () => {
  const since = new Date('2026-12-12T12:00:00Z')
  const rel = (kind: string, at: string, extra: object = {}) => ({ kind, at, reason: 'because of a reason', by: 'w', ...extra })
  it('counts the last day of releases by kind, repeats of three or more, and context misses per lane', () => {
    const rows = [
      { id: 'a', lane: 'claude', basis: { releases: [rel('hold', '2026-12-12T13:00:00Z'), rel('split', '2026-12-12T14:00:00Z'), rel('hold', '2026-12-10T14:00:00Z')] } },
      { id: 'b', lane: 'chatgpt', basis: { releases: [rel('steer', '2026-12-12T15:00:00Z', { from: 'claude', to: 'chatgpt' })] } },
      { id: 'c', lane: 'claude', basis: { shadow: { context: { at: '2026-12-12T16:00:00Z', ok: false } } } },
      { id: 'd', lane: 'claude', basis: null },
    ]
    expect(bounceCounts(rows, since)).toEqual([
      { lane: 'claude', steer: 1, split: 1, hold: 1, repeated: ['a'], noContext: 1 },
    ])
  })
  it('reads a malformed log as empty', () => {
    expect(bounceCounts([{ id: 'x', lane: 'claude', basis: { releases: 'nope' } }], since)).toEqual([])
  })
})


describe('bounded bounce projection', () => {
  it('reads only required fields and folds all pages without counting a ticket twice', async () => {
    const rows = Array.from({ length: BOUNCE_PAGE_SIZE + 1 }, (_, i) => ({ id: String(i).padStart(4, '0'), lane: 'claude', basis: { releases: [{ kind: 'hold', at: now.toISOString() }, { kind: 'steer', at: now.toISOString(), from: 'chatgpt' }, { kind: 'split', at: now.toISOString() }], shadow: { context: { at: now.toISOString(), ok: false } } } }))
    const seen: { sql: string; values: unknown[] }[] = []
    const db = { $queryRaw: async (query: { sql: string; values: unknown[] }) => {
      seen.push(query)
      return seen.length === 1 ? rows.slice(0, BOUNCE_PAGE_SIZE) : rows.slice(BOUNCE_PAGE_SIZE)
    } } as unknown as PrismaClient
    expect(await readBounceCounts(db, now)).toEqual(bounceCounts(rows, now))
    expect(seen).toHaveLength(2)
    expect(seen[0].sql).toContain("entry->'kind'")
    expect(seen[0].sql).toContain("basis->'shadow'->'context'->'ok'")
    expect(seen[0].sql).not.toMatch(/SELECT id, lane, basis/)
    expect(seen[1].sql).toContain('AND id > ?')
    expect(seen[1].values).toContain(rows[BOUNCE_PAGE_SIZE - 1].id)
  })
})
