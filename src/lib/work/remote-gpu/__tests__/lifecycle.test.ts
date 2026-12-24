import { describe, expect, it, beforeEach, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { GpuLifecycle } from '../lifecycle'
import { MockProvider } from '../mock-provider'
import { MemoryJobStore } from '../store'
import { PgJobStore } from '../pg-store'
import { PrismaClient } from '@prisma/client'
import { signApproval } from '../approval'
import { gpuTool, resetGpuGatewayForTests } from '../gateway'
import { executionTool } from '../../execution-access'
import type { Approval, BlobSource, Job, JobStore, Quote } from '../types'

// GPU_JOBSTORE=pg replays this whole suite against the Postgres store (spec gate G3). Needs a local DATABASE_URL.
const USE_PG = process.env.GPU_JOBSTORE === 'pg'
const prisma = USE_PG ? new PrismaClient() : null

const SECRET = 'approval-secret-0123456789'
const KEY = 'job-key-0123456789abcdef'
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const SRC = new TextEncoder().encode('source footage bytes')
const SRC_SHA = sha(SRC)

let clock = 1_000_000
// One counter for the whole file: a rebuilt lifecycle must not reuse an id (the Postgres primary key refuses a second job with the same id).
let idCounter = 0
const now = () => clock
let provider: MockProvider, store: JobStore, lc: GpuLifecycle, blobs: BlobSource, sunk: Map<string, Uint8Array>
const mk = (p = provider, s = store) => new GpuLifecycle({ provider: p, store: s, blobs, approvalSecret: SECRET, now, newId: () => 'job-' + ++idCounter, sink: async (id, n, b) => { sunk.set(id + '/' + n, b) } })
const approve = (q: Quote, key = KEY, over: Partial<Approval> = {}) => signApproval(SECRET, { quoteId: q.quoteId, jobKey: key, maxUsd: 5, expiresAt: clock + 600_000, approver: 'wendell', ...over })
const quoteReq = { recipeId: 'mock-pose-extract-v1', gpu: 'mock-rtx-4090', inputs: { 'source.bin': SRC_SHA }, maxRuntimeSec: 600 }
async function start(key = KEY) { const q = await lc.quote(quoteReq); return lc.submit('req-1', key, q, approve(q, key)) }
// Drives a job to a settled state, advancing the clock past backoffs and the mock job's own runtime.
async function drive(id: string, l = lc, max = 400) {
  let j = (await store.get(id))!
  for (let i = 0; i < max; i++) {
    j = await l.tick(id)
    if (['succeeded', 'failed', 'expired', 'cleanup_failed'].includes(j.state)) return j
    clock = Math.max(clock + 1000, j.nextAt)
  }
  throw new Error('did not settle: ' + j.state)
}

beforeEach(async () => {
  clock = 1_000_000
  provider = new MockProvider(now); if (prisma) await prisma.remoteGpuJob.deleteMany({})
  store = prisma ? new PgJobStore(prisma) : new MemoryJobStore(); sunk = new Map()
  blobs = { get: async h => (h === SRC_SHA ? SRC : null) }
  lc = mk()
})

describe('quote and approval', () => {
  it('quotes without spending and binds ceilings', async () => {
    const q = await lc.quote(quoteReq)
    expect(q.allInCeilingUsd).toBeCloseTo(0.5 * 600 / 3600, 1)
    expect(provider.resources.size).toBe(0)
  })
  it('refuses unknown recipe, wrong gpu, wrong inputs, missing blob, runtime or rate above ceiling', async () => {
    await expect(lc.quote({ ...quoteReq, recipeId: 'shell' })).rejects.toThrow('Unknown recipe')
    await expect(lc.quote({ ...quoteReq, gpu: 'h100' })).rejects.toThrow('GPU')
    await expect(lc.quote({ ...quoteReq, inputs: { 'x': SRC_SHA } })).rejects.toThrow('inputs')
    await expect(lc.quote({ ...quoteReq, inputs: { 'source.bin': 'a'.repeat(64) } })).rejects.toThrow('not available')
    await expect(lc.quote({ ...quoteReq, maxRuntimeSec: 99999 })).rejects.toThrow('runtime')
    provider.rate = 2
    await expect(lc.quote(quoteReq)).rejects.toThrow('rate above')
  })
  it('refuses missing, forged, wrong-quote, wrong-key, expired, over-ceiling and under-ceiling approvals; creates nothing', async () => {
    const q = await lc.quote(quoteReq)
    const bad: [string, Approval][] = [
      ['signature', { ...approve(q), sig: 'a'.repeat(64) }],
      ['signature', { ...approve(q), maxUsd: 4 }],
      ['different quote', approve({ ...q, quoteId: 'b'.repeat(64) })],
      ['different job key', approve(q, 'other-key-0123456789abc')],
      ['expired', approve(q, KEY, { expiresAt: clock - 1 })],
      ['policy ceiling', approve(q, KEY, { maxUsd: 50 })],
      ['below the quoted', approve(q, KEY, { maxUsd: 0.01 })],
    ]
    for (const [msg, a] of bad) await expect(lc.submit('req-1', KEY, q, a)).rejects.toThrow(msg)
    await expect(lc.submit('req-1', KEY, q, undefined as unknown as Approval)).rejects.toThrow()
    await expect(lc.submit('req-1', KEY, { ...q, rateUsdPerHour: 0.01 }, approve(q))).rejects.toThrow('quote does not verify')
    expect(await store.listOpen()).toHaveLength(0)
    expect(provider.calls).not.toContain('provision')
  })
  it('refuses an expired quote', async () => {
    const q = await lc.quote(quoteReq); clock += 601_000
    await expect(lc.submit('req-1', KEY, q, approve(q))).rejects.toThrow('quote expired')
  })
})

describe('happy path and idempotency', () => {
  it('provisions, stages, runs, retrieves, verifies, terminates and reconciles with a receipt', async () => {
    const j = await drive((await start()).id)
    expect(j.state).toBe('succeeded')
    expect(j.cleanupConfirmed).toBe(true)
    expect(j.receipt!.outputs[0].name).toBe('pose.json')
    expect(sha(sunk.get(j.id + '/pose.json')!)).toBe(j.receipt!.outputs[0].sha256)
    expect(j.receipt!.billing).toMatchObject({ finalized: true, withinApproval: true })
    expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
    expect(provider.resources.size).toBe(1)
    const order = ['provision', 'stage', 'start', 'poll', 'fetch', 'terminate', 'describe', 'billing']
    const idx = order.map(o => provider.calls.indexOf(o)); expect(idx).toEqual([...idx].sort((a, b) => a - b))
  })
  it('duplicate submit returns the first job and never a second resource; payload conflict is refused', async () => {
    const a = await start(), b = await start()
    expect(b.id).toBe(a.id)
    await drive(a.id)
    expect(provider.resources.size).toBe(1)
    const q2 = await lc.quote({ ...quoteReq, maxRuntimeSec: 300 })
    await expect(lc.submit('req-1', KEY, q2, approve(q2))).rejects.toThrow('idempotency conflict')
  })
  it('two workers ticking at once lose compare-and-set cleanly and still end with one resource', async () => {
    const j = await start(); const lc2 = mk()
    await Promise.all([lc.tick(j.id), lc2.tick(j.id), lc.tick(j.id), lc2.tick(j.id)])
    await drive(j.id, lc2)
    expect(provider.resources.size).toBe(1)
    expect((await store.get(j.id))!.state).toBe('succeeded')
  })
})

describe('failure safe teardown', () => {
  it('retries a transient provision timeout', async () => {
    provider.faults.push({ op: 'provision', times: 2 })
    const j = await drive((await start()).id)
    expect(j.state).toBe('succeeded'); expect(provider.resources.size).toBe(1)
  })
  it('gives up after the attempt ceiling, fails, and leaves nothing running', async () => {
    provider.faults.push({ op: 'stage', times: 99 })
    const j = await drive((await start()).id)
    expect(j.state).toBe('failed'); expect(j.reason).toMatch(/stage/); expect(j.cleanupConfirmed).toBe(true)
    expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
  })
  it('a permanent refusal fails at once and tears down', async () => {
    provider.faults.push({ op: 'start', times: 1, kind: 'permanent' })
    const j = await drive((await start()).id)
    expect(j.state).toBe('failed'); expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
  })
  it('crash after provision took effect: a second process adopts the resource, no duplicate', async () => {
    provider.faults.push({ op: 'provision', times: 1, kind: 'crash' })
    const j = await start(); const lc2 = mk()
    await lc.tick(j.id); await lc.tick(j.id) // approved -> provisioning (crashes after effect)
    const out = await drive(j.id, lc2)
    expect(out.state).toBe('succeeded'); expect(provider.resources.size).toBe(1)
  })
  it('crash after start took effect does not start twice', async () => {
    provider.faults.push({ op: 'start', times: 1, kind: 'crash' })
    const j = await drive((await start()).id)
    expect(j.state).toBe('succeeded'); expect(provider.calls.filter(c => c === 'start')).toHaveLength(1)
  })
  it('enforces the runtime ceiling and kills a runaway', async () => {
    provider.runSec = 100000
    const j = await drive((await start()).id)
    expect(j.state).toBe('failed'); expect(j.outcome).toBe('timeout'); expect(j.reason).toMatch(/runtime ceiling/)
    expect(j.receipt!.billing!.usd).toBeLessThanOrEqual(5); expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
  })
  it('a worker that exits non-zero fails and is torn down', async () => {
    provider.exitCode = 3
    const j = await drive((await start()).id); expect(j.state).toBe('failed'); expect(j.cleanupConfirmed).toBe(true)
  })
  it('independent expiry: nobody ticks the job until after the lease; reap tears down', async () => {
    const j = await start(); await lc.tick(j.id); await lc.tick(j.id); await lc.tick(j.id) // resource exists
    expect([...provider.resources.values()].some(r => !r.gone)).toBe(true)
    clock += (600 + 900 + 1) * 1000
    const reaper = mk(); let out: Job[] = []
    for (let i = 0; i < 6; i++) { out = await reaper.reap(); clock += 60_000 }
    const f = (await store.get(j.id))!
    expect(f.state).toBe('expired'); expect(f.cleanupConfirmed).toBe(true); expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
    expect(out.length).toBeGreaterThanOrEqual(0)
  })
  it('cleanup failure retries then escalates to cleanup_failed naming the resource; retryCleanup recovers', async () => {
    provider.faults.push({ op: 'terminate', times: 99 })
    const j = await drive((await start()).id)
    expect(j.state).toBe('cleanup_failed'); expect(j.events.some(e => e.event.includes('CLEANUP FAILED') && e.event.includes(j.resourceId!))).toBe(true)
    expect([...provider.resources.values()].some(r => !r.gone)).toBe(true)
    provider.faults.length = 0
    await lc.retryCleanup(j.id)
    const done = await drive(j.id)
    expect(done.cleanupConfirmed).toBe(true); expect([...provider.resources.values()].every(r => r.gone)).toBe(true)
  })
  it('terminate that reports success while the resource stays is not trusted', async () => {
    provider.leakOnTerminate = true
    const j = await drive((await start()).id)
    expect(j.state).toBe('cleanup_failed'); expect(j.cleanupConfirmed).toBe(false)
  })
  it('overspend against the approval fails the job; delayed billing is awaited', async () => {
    provider.overbill = 10
    expect((await drive((await start()).id)).reason).toBe('billing exceeded approval')
    provider.overbill = 0; provider.billingDelayed = 1
    const j2 = await drive((await start('job-key-second-0123456')).id)
    expect(j2.receipt!.billing!.finalized).toBe(true)
  })
  it('missing, oversized or mismatched data fails closed', async () => {
    provider.skipOutput = true
    expect((await drive((await start()).id)).state).toBe('failed')
    provider.skipOutput = false; provider.outputFor = () => new Uint8Array(2_000_000)
    expect((await drive((await start('job-key-second-0123456')).id)).reason).toMatch(/too large/)
    blobs = { get: async h => (h === SRC_SHA ? new TextEncoder().encode('tampered') : null) }
    lc = mk()
    const q = await lc.quote(quoteReq); blobs = { get: async () => null }
    const j = await lc.submit('req-1', 'job-key-third-012345678', q, approve(q, 'job-key-third-012345678'))
    expect((await drive(j.id)).state).toBe('failed')
  })
  it('cancel tears down', async () => {
    const j = await start(); await lc.tick(j.id); await lc.tick(j.id)
    await lc.cancel(j.id)
    const f = await drive(j.id); expect(f.cleanupConfirmed).toBe(true); expect(f.reason).toBe('cancelled by requester')
  })
  it('never stores the approval secret or provider token in a job or receipt', async () => {
    const j = await drive((await start()).id)
    const text = JSON.stringify(j)
    expect(text).not.toContain(SECRET); for (const s of provider.secrets) expect(text).not.toContain(s)
    expect(text).not.toContain('"sig"')
  })
  it('provision spec is always network none and no persistent volume', async () => {
    const seen: unknown[] = []; const orig = provider.provision.bind(provider)
    provider.provision = async (t, spec) => { seen.push(spec); return orig(t, spec) }
    await drive((await start()).id)
    expect(seen[0]).toMatchObject({ network: 'none', persistentVolume: false })
  })
})

describe('gateway integration', () => {
  const env = { BOX_EXECUTION_ENABLED: '1', BOX_EXECUTION_PLAYER_ID: 'p1', BOX_EXECUTION_CLIENT_SHA256: createHash('sha256').update('c1').digest('hex'), BOX_EXECUTION_APPROVED_COMMITS: 'a'.repeat(40), BOX_GPU_ENABLED: '1', BOX_GPU_PROVIDER: 'mock', BOX_GPU_APPROVAL_SECRET: SECRET }
  const who = { via: 'oauth', playerId: 'p1', clientId: 'c1', scope: 'council' }
  beforeEach(() => { resetGpuGatewayForTests(); Object.assign(process.env, env) })
  it('is default deny: without the grant or the GPU opt-in nothing runs; a live provider name is refused', async () => {
    await expect(executionTool({} as never, { ...who, clientId: 'other' }, 'box_gpu_capabilities', {})).rejects.toThrow('Execution grant')
    process.env.BOX_GPU_ENABLED = '0'
    await expect(executionTool({} as never, who, 'box_gpu_capabilities', {})).rejects.toThrow('not enabled')
    process.env.BOX_GPU_ENABLED = '1'; process.env.BOX_GPU_PROVIDER = 'runpod'
    await expect(executionTool({} as never, who, 'box_gpu_capabilities', {})).rejects.toThrow('not enabled')
  })
  it('runs the whole lifecycle through executionTool with the real mock wiring and requester scoping', async () => {
    const call = (n: string, a: Record<string, unknown>, w = who) => executionTool({} as never, w, n, a) as Promise<any>
    expect((await call('box_gpu_capabilities', {})).live).toBe(false)
    const { sha256 } = await call('box_gpu_put_input', { base64: Buffer.from('footage').toString('base64') })
    const q = await call('box_gpu_quote', { recipeId: 'mock-pose-extract-v1', gpu: 'mock-rtx-4090', inputs: { 'source.bin': sha256 }, maxRuntimeSec: 300 })
    const sub = await call('box_gpu_submit', { quote: q, idempotencyKey: KEY, approval: approve(q, KEY, { expiresAt: Date.now() + 600_000 }) })
    let st: any
    for (let i = 0; i < 60; i++) { st = await call('box_gpu_status', { jobId: sub.jobId }); if (st.receipt) break; await new Promise(r => setTimeout(r, 120)) }
    expect(st.state).toBe('succeeded'); expect(st.receipt.cleanupConfirmed).toBe(true)
    await expect(call('box_gpu_status', { jobId: sub.jobId }, { ...who, clientId: 'c1' })).resolves.toBeTruthy()
  })
  it('gpuTool refuses another requester', async () => {
    const q = await lc.quote(quoteReq); const j = await lc.submit('req-1', KEY, q, approve(q))
    await expect(gpuTool('req-2', 'box_gpu_status', { jobId: j.id }, {}, { lc })).rejects.toThrow('Job not found')
  })
})
afterAll(async () => { await prisma?.$disconnect() })

describe.skipIf(!USE_PG)('PgJobStore contract', () => {
  const base = (id: string, key: string): Job => ({ id, version: 0, requester: 'r', idempotencyKey: key, state: 'approved', resourceId: null, cleanupConfirmed: false, events: [] } as unknown as Job)
  it('create is idempotent per (requester, key) and a concurrent race yields one job', async () => {
    const s = new PgJobStore(prisma!)
    const rs = await Promise.all([s.create(base('a1', 'k-race')), s.create(base('a2', 'k-race')), s.create(base('a3', 'k-race'))])
    expect(rs.filter(r => r.created)).toHaveLength(1)
    expect(new Set(rs.map(r => r.job.id)).size).toBe(1)
  })
  it('update is compare-and-set: of two writers on one version exactly one wins', async () => {
    const s = new PgJobStore(prisma!)
    await s.create(base('b1', 'k-cas'))
    const rs = await Promise.all([s.update('b1', 0, { state: 'provisioning' }), s.update('b1', 0, { state: 'failed' })])
    expect(rs.filter(Boolean)).toHaveLength(1)
    expect((await s.get('b1'))!.version).toBe(1)
  })
})
