import { describe, expect, it } from 'vitest'
import {
  cancelExecution, claimNextExecution, completeExecution, executionCapabilities, executionLogs,
  executionStatus, requestFingerprint, submitExecution, validateReceipt, validateRequest,
} from '../execution'

const REQUEST = {
  repository: 'johnair01/bars-engine',
  commit: 'a'.repeat(40),
  profile: 'podman-development',
  argv: ['python3', '-c', 'print("ok")'],
  cwd: '.',
  timeout: 60,
  idempotencyKey: 'foundry-exec-bridge-001',
}

/** A stand-in durable store: the same unique/first/update evidence a live Prisma run would give. */
function fakeDb() {
  const jobs: any[] = []
  return {
    jobs,
    executionJob: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) =>
        jobs.find((j: any) => (where.id && j.id === where.id) || (where.idempotencyKey && j.idempotencyKey === where.idempotencyKey)) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        jobs.find((j: any) => j.state === where.state && (!where.claimedBy || j.claimedBy === where.claimedBy)) ?? null,
      count: async ({ where }: { where: { state: string } }) => jobs.filter((j: any) => j.state === where.state).length,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const j = { state: 'queued', attempts: 0, ...data } as any
        jobs.push(j)
        return j
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => jobs.filter((j: any) => (where.state ? j.state === where.state : true)),
      updateMany: async ({ where, data }: { where: { state: string; leaseUntil?: { lt: Date } }; data: Record<string, unknown> }) => {
        let n = 0
        for (const j of jobs) {
          if (j.state === where.state && (!where.leaseUntil || (j.leaseUntil && (j.leaseUntil as Date) < where.leaseUntil.lt))) { Object.assign(j, data); n++ }
        }
        return { count: n }
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const j = jobs.find((x) => x.id === where.id)!
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) j[k] = ((j[k] as number) ?? 0) + ((v as Record<string, unknown>).increment as number)
          else j[k] = v
        }
        return j
      },
    },
  } as never
}

const now = () => new Date('2026-12-04T00:00:00Z')

describe('validateRequest', () => {
  it('accepts the contract and fingerprints canonically', () => {
    const r = validateRequest(REQUEST)
    expect(r.argv[0]).toBe('python3')
    expect(requestFingerprint(r)).toMatch(/^[0-9a-f]{64}$/)
  })
  it.each([
    [{ ...REQUEST, commit: 'xyz' }, 'commit'],
    [{ ...REQUEST, profile: 'root-shell' }, 'profile'],
    [{ ...REQUEST, argv: ['bash', '-c', 'true'] }, 'runtime'],
    [{ ...REQUEST, duration: 60 }, 'fields'],
    [{ ...REQUEST, timeout: 400 }, 'timeout'],
    [{ ...REQUEST, idempotencyKey: 'x' }, 'key'],
  ])('refuses %# with the sentence', (raw, _tag) => {
    expect(() => validateRequest(raw)).toThrow()
  })
})

describe('submission and the drawer', () => {
  it('submits once and a duplicate key answers the same job', async () => {
    const db = fakeDb() as never
    const a = await submitExecution(db, { principal: 't:bridge', raw: REQUEST, now: now() })
    expect(a.created).toBe(true)
    const b = await submitExecution(db, { principal: 't:other', raw: REQUEST, now: now() })
    expect(b.created).toBe(false)
    expect((a.job as { id: string }).id).toBe((b.job as { id: string }).id)
  })

  it('claims oldest first, under the running ceiling, with lease raised', async () => {
    const db = fakeDb() as never
    const a = await submitExecution(db, { principal: 't', raw: { ...REQUEST, idempotencyKey: 'k-aaa-1111-22222' }, now: now() })
    const b = await submitExecution(db, { principal: 't', raw: { ...REQUEST, idempotencyKey: 'k-bbb-3333-44444' }, now: now() })
    const c1 = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() })
    expect((c1 as { id: string }).id).toBe((a.job as { id: string }).id)
    expect((c1 as { attempts: number }).attempts).toBe(1)
    const c2 = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() })
    expect((c2 as { id: string }).id).toBe((b.job as { id: string }).id)
    // Two running is the whole ceiling: a third claim gets nothing.
    const c3 = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() })
    expect(c3).toBe(null)
  })

  it('a lapsed lease returns the job to queued instead of losing it', async () => {
    const db = fakeDb() as never
    await submitExecution(db, { principal: 't', raw: REQUEST, now: now() })
    const claim = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() })
    const dead = new Date('2026-12-04T01:00:00Z')
    const back = await claimNextExecution(db, { claimant: 'other-broker', now: dead })
    expect((back as { id: string }).id).toBe((claim as { id: string }).id)
    expect((back as { attempts: number }).attempts).toBe(2)
  })

  it('heartbeat keeps the lease and carries a requested cancel', async () => {
    const db = fakeDb() as never
    const a = await submitExecution(db, { principal: 't', raw: REQUEST, now: now() })
    const claim = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() })
    const id = (claim as { id: string }).id
    const keep = await (await import('../execution')).heartbeatExecution(db, { id, claimant: 'bars-exec@box', attempt: 1, now: now() })
    expect(keep.ok).toBe(true)
    expect(keep.cancelled).toBe(false)
    const c = await cancelExecution(db, { id, principal: 't:council', now: now() })
    expect(c.ok).toBe(true)
    expect((c as { job: { cancelRequested: boolean } }).job.cancelRequested).toBe(true)
    void a // the same row shares its object with the store, so only the updated view is asserted
    const told = await (await import('../execution')).heartbeatExecution(db, { id, claimant: 'bars-exec@box', attempt: 1, now: now() })
    expect(told.ok).toBe(true)
    expect(told.cancelled).toBe(true)
  })

  it('a completed receipt must bind the claim, and terminal status answers it', async () => {
    const db = fakeDb() as never
    await submitExecution(db, { principal: 't', raw: REQUEST, now: now() })
    const claim = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() }) as { id: string; attempts: number }
    const streams = { stdout: { text: 'hello', total: 5, capturedBytes: 5, truncated: false, sha256: 'b'.repeat(64) } }
    const receipt = validateReceipt({
      outcome: 'succeeded', exitCode: 0, cleanupConfirmed: true,
      jobId: claim.id, claimant: 'bars-exec@box', attempt: claim.attempts,
      commit: REQUEST.commit, requestFingerprint: requestFingerprint(validateRequest(REQUEST)),
      image: 'docker.io/library/python@sha256:' + 'c'.repeat(64),
      streams, receiptSha256: 'd'.repeat(64),
    })
    const fine = await completeExecution(db, { id: claim.id, claimant: 'bars-exec@box', attempt: claim.attempts, receipt })
    expect(fine.ok).toBe(true)
    const st = await executionStatus(db, { id: claim.id })
    expect(st!.job.state).toBe('terminal')
    expect(st!.job.failureClass).toBe('none')
    expect(st!.receiptError).toBe(null)
    // replay onto another attempt is refused
    const r2 = await completeExecution(db, { id: claim.id, claimant: 'bars-exec@box', attempt: claim.attempts, receipt })
    expect(r2.ok).toBe(false)
  })

  it('a forged receipt binding fails closed', async () => {
    const db = fakeDb() as never
    await submitExecution(db, { principal: 't', raw: REQUEST, now: now() })
    const claim = await claimNextExecution(db, { claimant: 'honest', now: now() }) as { id: string; attempts: number }
    const forged = { outcome: 'succeeded', exitCode: 0, cleanupConfirmed: true, jobId: claim.id, claimant: 'honest', attempt: 999, receiptSha256: 'd'.repeat(64) }
    const r = await completeExecution(db, { id: claim.id, claimant: 'honest', attempt: claim.attempts, receipt: forged })
    expect(r.ok).toBe(false)
  })

  it('logs walk in bounded slices and name the whole-stream digest', async () => {
    const db = fakeDb() as never
    await submitExecution(db, { principal: 't', raw: REQUEST, now: now() })
    const claim = await claimNextExecution(db, { claimant: 'bars-exec@box', now: now() }) as { id: string; attempts: number }
    const text = 'x'.repeat(40)
    await completeExecution(db, {
      id: claim.id, claimant: 'bars-exec@box', attempt: claim.attempts,
      receipt: validateReceipt({
        outcome: 'succeeded', exitCode: 0, cleanupConfirmed: true, jobId: claim.id, claimant: 'bars-exec@box',
        attempt: claim.attempts, receiptSha256: 'd'.repeat(64),
        streams: { stdout: { text, total: 40, capturedBytes: 40, truncated: false, sha256: 'b'.repeat(64) } },
      }),
    })
    const first = await executionLogs(db, { id: claim.id, stream: 'stdout', offset: 0, limit: 10 })
    expect(first!.text.length).toBe(10)
    const second = await executionLogs(db, { id: claim.id, stream: 'stdout', offset: 35, limit: 10 })
    expect(second!.text.length).toBe(5)
    expect(second!.sha256).toBe('b'.repeat(64))
    expect(first!.nextOffset).not.toBe(undefined)
  })

  it('capabilities name the profiles and limits', () => {
    const caps = executionCapabilities()
    expect(Object.keys(caps.profiles)).toContain('foundry-proof')
    expect(caps.limits.maxRunning).toBeGreaterThan(0)
  })
})
