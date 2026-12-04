import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Bounded terminal execution over the canonical gateway, the server half of the box execution broker
 * (spec box-execution-gateway). The broker on the Foundry VPS pulls jobs from the execution_jobs table
 * through POST /api/work/execution; external AI clients submit, inspect, stream and cancel through the
 * same route and through the canonical MCP server's exec_* tools. Nothing here trusts a client: every
 * field is validated to the same contract the broker enforces (its execution_contract.py), every stream
 * is sealed, and every state change happens on one durable row.
 */

/**
 * The canonical repository: only exact-commit job requests against it are accepted, so a submission can
 * never name another project.
 */
const REPOSITORY = 'johnair01/bars-engine'

/** Runtime executables the Podman profile accepts; both exist in the broker's pinned image. */
const RUNTIMES = new Set(['python3', 'node'])

/** The full field set the broker validates — no extra field, no missing field. */
const REQUEST_FIELDS = new Set(['repository', 'commit', 'profile', 'argv', 'cwd', 'timeout', 'idempotencyKey'])

export type ExecutionProfile = 'development' | 'foundry-proof'

/**
 * What each profile grants, in the words the broker enforces. `development` is the broker's
 * existing rootless Podman lane; `foundry-proof` is the narrowly scoped Foundry proof-execution profile.
 */
export const PROFILES: Record<ExecutionProfile, { description: string; maxTimeout: number; registered: boolean }> = {
  // `development` is the execution_contract.py name the qualified broker already enforces; this is its
  // rootless Podman lane (exact approved commit, read-only bind, no network, digest-pinned image).
  'development': {
    description: 'Rootless Podman on the box: exact approved commit, read-only bind, no network, digest-pinned image.',
    maxTimeout: 300,
    registered: false,
  },
  'foundry-proof': {
    description: 'Registered Foundry proof procedures only (slice 1: the Broken Road proof runner and its inherited manifest).',
    maxTimeout: 900,
    registered: true,
  },
}

/** Live broker claims one concurrent execution holds; two keeps the small box responsive. */
export const MAX_RUNNING = 2
/** Waiting jobs a queue holds at once, so a runaway client cannot pile the deck. */
export const MAX_QUEUED = 16
/** How long an unheartbeat claim keeps a job before another claim may take it (the broker heartbeats every 10s). */
export const LEASE_MS = 60 * 1000
/** Most bytes of a stream one logs answer carries; the streams themselves are already capped by the broker. */
export const LOG_CHUNK_BYTES = 16 * 1024
/** Receipt stream cap the broker itself enforces (submission_engine streams 64 KiB before truncation). */
export const STREAM_CAPTURE_LIMIT = 64 * 1024
/** A receipt whose text the request cannot carry in its 1 MiB envelope is refused, not truncated further. */
export const RECEIPT_MAX_BYTES = 768 * 1024
export const OUTCOMES = new Set(['succeeded', 'failed', 'timeout', 'cancelled', 'infrastructure_error'])

export interface ValidatedRequest {
  repository: string; commit: string; profile: ExecutionProfile
  argv: string[]; cwd: string; timeout: number; idempotencyKey: string
}

export class ExecutionInputError extends Error {}

function bad(message: string): never { throw new ExecutionInputError(message) }

/**
 * The same contract as `execution_contract.py` on the box: a field-for-field port, so a request that
 * passes here is one the broker's own validator would accept byte for byte.
 */
export function validateRequest(raw: unknown): ValidatedRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('invalid request fields')
  const r = raw as Record<string, unknown>
  const keys = Object.keys(r)
  if (keys.length !== REQUEST_FIELDS.size || keys.some((k) => !REQUEST_FIELDS.has(k))) bad('invalid request fields')
  if (r.repository !== REPOSITORY) bad('untrusted repository')
  if (typeof r.commit !== 'string' || !/^[0-9a-f]{40}$/.test(r.commit)) bad('exact commit required')
  const profile = r.profile
  if (profile !== 'development' && profile !== 'foundry-proof') bad('unsupported profile')
  const argv = r.argv
  if (!Array.isArray(argv) || argv.length < 1 || argv.length > 64) bad('invalid argv')
  for (const a of argv) {
    if (typeof a !== 'string' || a.length === 0 || a.length > 4096 || a.includes('\x00')) bad('invalid argv')
  }
  if (!RUNTIMES.has(argv[0])) bad('unsupported runtime')
  const cwd = r.cwd
  if (typeof cwd !== 'string' || cwd.length > 512
    || (cwd !== '.' && cwd.split('/').some((p) => !/^[A-Za-z0-9_.-]+$/.test(p) || p === '.' || p === '..'))) bad('invalid cwd')
  const timeout = r.timeout
  if (typeof timeout !== 'number' || Number.isInteger(timeout) === false || (timeout as number) < 1
    || (timeout as number) > PROFILES[profile as ExecutionProfile].maxTimeout) bad('invalid timeout')
  const key = r.idempotencyKey
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) bad('invalid idempotency key')
  return r as unknown as ValidatedRequest
}

/**
 * The fingerprint the broker binds into its receipt (sha256 of the canonical JSON, sort_keys and
 * compact separators, exactly like its `fingerprint()`), so a receipt cannot be replayed onto another job.
 */
export function requestFingerprint(request: ValidatedRequest): string {
  return createHash('sha256').update(canonicalCompact(request)).digest('hex')
}

/** json.dumps(..., sort_keys=True, separators=(',', ':'), ensure_ascii=True) as one string. */
function canonicalCompact(r: ValidatedRequest): string {
  const keys = [...REQUEST_FIELDS].sort()
  const esc = (s: string) => JSON.stringify(s)
  return '{' + keys.map((k) => `${esc(k)}:${JSON.stringify((r as unknown as Record<string, unknown>)[k])}`).join(',') + '}'
}

export type ExecutionState = 'queued' | 'running' | 'terminal'

export interface ClaimableView {
  id: string; attempts: number; claimedBy: string | null
}

/** A fresh job id: the broker's journal accepts `[a-zA-Z0-9-]{1,128}` and collides on nothing else. */
function newJobId(): string {
  return 'exec-' + createHash('sha256').update(crypto.randomUUID()).digest('hex').slice(0, 24)
}

/**
 * Put one bounded execution request on the durable queue. A repeated idempotency key answers the job it
 * already named — same id, created:false — and never executes twice.
 */
export async function submitExecution(db: Db, params: { principal: string; raw: unknown; undertaking?: string; now?: Date }) {
  const request = validateRequest(params.raw)
  const fingerprint = requestFingerprint(request)
  const existing = await db.executionJob.findUnique({ where: { idempotencyKey: request.idempotencyKey } })
  if (existing) return { job: existing, created: false }
  // The deck is bounded, so a stuck client cannot pile jobs behind a dead broker.
  const queued = await db.executionJob.count({ where: { state: 'queued' } })
  if (queued >= MAX_QUEUED) bad('execution queue is full; retry later')
  const job = await db.executionJob.create({
    data: {
      id: newJobId(),
      undertaking: params.undertaking ?? null,
      profile: request.profile,
      request: request as unknown as object,
      fingerprint,
      idempotencyKey: request.idempotencyKey,
      state: 'queued',
      submittedBy: params.principal,
    },
  })
  return { job, created: true }
}

/**
 * The broker's claim: the oldest queued job, held under a short lease the broker must heartbeat.
 * A lapsed lease (a broker that died mid-run) leaves the job queued for the next claim — the durable
 * job is never silently lost.
 */
export async function claimNextExecution(db: Db, params: { claimant: string; now: Date }) {
  await db.executionJob.updateMany({
    where: { state: 'running', leaseUntil: { lt: params.now } },
    data: { state: 'queued', claimedBy: null, leaseUntil: null, cancelRequested: false },
  })
  const running = await db.executionJob.count({ where: { state: 'running' } })
  if (running >= MAX_RUNNING) return null
  const candidate = await db.executionJob.findFirst({ where: { state: 'queued' }, orderBy: { createdAt: 'asc' } })
  if (!candidate) return null
  const job = await db.executionJob.update({
    where: { id: candidate.id },
    data: { state: 'running', claimedBy: params.claimant, leaseUntil: new Date(params.now.getTime() + LEASE_MS),
      attempts: { increment: 1 }, startedAt: candidate.startedAt ?? params.now, cancelRequested: false },
  })
  return job
}

/**
 * Keep a running claim alive; the lease lapses else. A cancel a principal asked for rides home on the
 * same heartbeat, so the broker stops the process tree without another round trip.
 */
export async function heartbeatExecution(db: Db, params: { id: string; claimant: string; attempt: number; now: Date }) {
  const where = { id: params.id, state: 'running', claimedBy: params.claimant, attempts: params.attempt }
  const job = await db.executionJob.findFirst({ where })
  if (!job) return { ok: false as const }
  await db.executionJob.update({
    where: { id: job.id },
    data: { leaseUntil: new Date(params.now.getTime() + LEASE_MS) },
  })
  return { ok: true as const, cancelled: job.cancelRequested }
}

/**
 * The attempt's proof. The receipt must carry the claim's own identity — job id, claimant, attempt —
 * and the broker's sealed boundary (cleanup confirmed, stream digests, its own receiptSha256). A
 * receipt that binds a different identity is refused, so evidence cannot be replayed onto another job.
 */
export async function completeExecution(db: Db, params: { id: string; claimant: string; attempt: number; receipt: unknown; now?: Date }) {
  const now = params.now ?? new Date()
  const claim = await db.executionJob.findFirst({ where: { id: params.id, state: 'running', claimedBy: params.claimant } })
  const receipt = validateReceipt(params.receipt)
  if (!claim) {
    // A lease that lapsed queued the job again; the drawer that lost the lease may still hand in the
    // evidence it produced. Accept it only as the attempt the receipt binds, from the same claimant,
    // and seal the late delivery on the receipt so a status reader knows the hand-in was not live.
    const job = await db.executionJob.findUnique({ where: { id: params.id } })
    if (!job || job.state !== 'queued' || receipt.attempt !== job.attempts || receipt.claimant !== params.claimant)
      return { ok: false as const, reason: 'no live claim' }
    const late = await db.executionJob.update({
      where: { id: params.id },
      data: { state: 'terminal', receipt: { ...receipt, lateDelivery: true } as unknown as object,
        failureClass: failureClassOf(String(receipt.outcome)), doneAt: now, leaseUntil: null,
        cancelRequested: false },
    })
    return { ok: true as const, job: late }
  }

  if (receipt.jobId !== params.id) return { ok: false as const, reason: 'receipt binds another job id' }
  if (receipt.claimant !== params.claimant) return { ok: false as const, reason: 'receipt binds another claimant' }
  if (receipt.attempt !== claim.attempts) return { ok: false as const, reason: 'receipt binds another attempt' }
  const failureClass = failureClassOf(String(receipt.outcome))
  const cancelledAnnounced = claim.cancelRequested && receipt.outcome === 'cancelled'
  // A reconciled interrupted run ('infrastructure_error' with a recovery note) is not a verdict:
  // the durable job goes back to queued with its attempt evidence sealed, and the next claim runs it.
  const reconciledInterrupted = receipt.outcome === 'infrastructure_error' && receipt.recovery !== null && typeof receipt.recovery === 'object'
  const job = await db.executionJob.update({
    where: { id: claim.id },
    data: reconciledInterrupted ? {
      state: 'queued', receipt: receipt as unknown as object, failureClass,
      claimedBy: null, leaseUntil: null, cancelRequested: false,
    } : {
      state: 'terminal', receipt: receipt as unknown as object, failureClass,
      doneAt: now, leaseUntil: null,
      ...(cancelledAnnounced ? { cancelledAt: now } : {}),
    },
  })
  return { ok: true as const, job }
}

/** Why a job ended, in one word an agent can branch on. */
function failureClassOf(outcome: string): string {
  if (outcome === 'succeeded') return 'none'
  return outcome
}

function requireStr(v: unknown, message: string): string {
  if (typeof v !== 'string' || v.length === 0) bad(message)
  return v as string
}

/** A sealed receipt: the broker's own supervisor shape, bounded, with each stream's whole-stream digest. */
export function validateReceipt(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('invalid receipt')
  const r = raw as Record<string, unknown>
  requireStr(r.outcome, 'invalid receipt outcome')
  if (!OUTCOMES.has(r.outcome as string)) bad('invalid receipt outcome')
  if (r.cleanupConfirmed !== true) bad('unconfirmed cleanup')
  if (typeof r.receiptSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.receiptSha256)) bad('unsealed receipt')
  if (r.supervisorReceiptSha256 != null) {
    if (typeof r.supervisorReceiptSha256 !== 'string' || !/^[0-9a-f]{64}$/.test((r.supervisorReceiptSha256 as string))) bad('unsealed supervisor receipt')
  }
  if (!r.jobId || typeof r.jobId !== 'string') bad('receipt binds no job id')
  if (!r.claimant || typeof r.claimant !== 'string') bad('receipt binds no claimant')
  const attempt = r.attempt as number
  if (!Number.isInteger(attempt) || attempt < 1) bad('receipt binds no attempt')
  if (!/^exec-/.test(r.jobId as string)) bad('receipt binds a foreign job identity')
  if (r.streams !== undefined && r.streams !== null) validateStreams(r.streams)
  return r
}

export function validateStreams(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('invalid streams')
  const s = raw as Record<string, unknown>
  for (const name of ['stdout', 'stderr']) {
    const st = s[name]
    if (st === undefined) continue
    if (!st || typeof st !== 'object') bad(`invalid ${name} stream`)
    const stream = st as Record<string, unknown>
    if (typeof stream.text !== 'string') bad(`invalid ${name} stream text`)
    if (stream.text.length > STREAM_CAPTURE_LIMIT) bad("bounded stream prefix exceeded; carry no more than the broker's capture limit")
    if (typeof stream.bytes !== 'number' || stream.bytes < 0) bad(`invalid ${name} stream size`)
    if (typeof stream.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(stream.sha256 as string)) bad(`invalid ${name} stream digest`)
  }
  return s
}

/** The receipt's provenance: commit, fingerprint, image digest must name the request it executed. */
export function validateReceiptProvenance(receipt: Record<string, unknown>, request: ValidatedRequest) {
  if (receipt.commit !== request.commit) bad('receipt commit does not match its request')
  if (receipt.requestFingerprint !== requestFingerprint(request)) bad('receipt fingerprint does not match its request')
  if (typeof receipt.image === 'string' && !/^[\w./:_-]+@sha256:[0-9a-f]{64}$/.test(receipt.image)) bad('unpinned image in receipt')
  return receipt
}

/**
 * The status one authenticated reader gets: state, attempt, timing, exit code where it exists, failure
 * class, receipt identity — and, when the job is terminal, the sealed receipt itself (verified against
 * the request it names) so a client can check the evidence hashes it cares about without another call.
 */
export async function executionStatus(db: Db, params: { id: string }) {
  const job = await db.executionJob.findUnique({ where: { id: params.id } })
  if (!job) return null
  const request = job.request as unknown as ValidatedRequest
  const receipt = (job.receipt as unknown as Record<string, unknown> | null)
  let receiptError: string | null = null
  if (receipt) {
    try {
      validateReceipt(receipt)
      validateReceiptProvenance(receipt, request)
    } catch (e) {
      receiptError = e instanceof Error ? e.message : String(e)
    }
  }
  return { job, request, receipt, receiptError }
}

/**
 * A bounded slice of one sealed stream. The offset counts bytes of the whole underlying stream (which
 * the broker may have truncated for its stored prefix), so a client walks a long stream in steps and
 * knows when fewer bytes than it asked for means check the digest, not the end.
 */
export async function executionLogs(db: Db, params: { id: string; stream: 'stdout' | 'stderr'; offset: number; limit: number }) {
  const r = await executionStatus(db, params)
  if (!r) return null
  const streams = (r.receipt?.streams ?? null) as Record<string, Record<string, unknown>> | null
  const stream = streams?.[params.stream] ?? null
  if (!stream) return { text: '', total: 0, sha256: (stream as unknown as Record<string, unknown> | undefined)?.sha256 ?? null, truncated: false, source: params.stream }
  const text = stream.text as string
  const to = Math.min(params.offset + params.limit, text.length)
  return {
    text: text.slice(params.offset, to), total: stream.bytes as number,
    sha256: stream.sha256 as string,
    truncated: stream.truncated === true,
    capturedBytes: typeof stream.capturedBytes === 'number' ? stream.capturedBytes : text.length,
    source: params.stream,
    nextOffset: to,
  }
}

/**
 * Cancel: a queued job is marked cancelled where it stands (the deck hands it to nobody); a running job
 * gets cancelRequested, which the broker's next heartbeat reads, so the process tree (and descendants)
 * stop and the cancelled receipt carries the evidence.
 */
export async function cancelExecution(db: Db, params: { id: string; principal: string; submittedBy?: string; now?: Date }) {
  const now = params.now ?? new Date()
  const job = await db.executionJob.findUnique({ where: { id: params.id } })
  if (!job) return { ok: false as const, reason: 'no such job' }
  if (job.state === 'terminal') return { ok: false as const, reason: 'job already terminal' }
  if (job.state === 'queued') {
    const updated = await db.executionJob.update({
      where: { id: job.id },
      data: { state: 'terminal', receipt: { outcome: 'cancelled', cancelled: 'queued', cleanupConfirmed: true,
        cancelledAt: now.toISOString(), cancelledBy: params.principal } as unknown as object,
        failureClass: 'cancelled', doneAt: now },
    })
    return { ok: true as const, job: updated }
  }
  if (params.submittedBy != null && job.submittedBy !== params.submittedBy) return { ok: false as const, reason: 'another principal owns this claim' }
  const updated = await db.executionJob.update({
    where: { id: job.id },
    data: { cancelRequested: true, cancelledAt: now },
  })
  return { ok: true as const, job: updated }
}

/** What a client can ask for, in one answer the worker lists capabilities with. */
export function executionCapabilities() {
  return {
    repository: REPOSITORY,
    profiles: Object.fromEntries(Object.entries(PROFILES).map(([name, p]) => [name, {
      description: p.description,
      maxTimeout: p.maxTimeout,
      registeredProceduresOnly: p.registered,
      runtimes: p.registered ? undefined : [...RUNTIMES],
    }])),
    limits: {
      maxRunning: MAX_RUNNING, maxQueued: MAX_QUEUED,
      leaseMs: LEASE_MS, logChunkBytes: LOG_CHUNK_BYTES, streamCaptureLimit: STREAM_CAPTURE_LIMIT,
    },
    artifacts: { receiptStreams: ['stdout', 'stderr'], streamCapture: STREAM_CAPTURE_LIMIT, wholeStreamHash: 'sha256' },
  }
}
