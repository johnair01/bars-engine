// Provider-neutral remote GPU job lifecycle. Spec: .specify/specs/box-remote-gpu-orchestration/spec.md
export type Recipe = {
  id: string
  title: string
  image: string // digest-pinned: name@sha256:<64 hex>
  argv: string[] // fixed; a caller never supplies argv, env or shell text
  inputs: string[] // names a caller must supply, each as a sha256 content address
  outputs: { name: string; maxBytes: number }[]
  maxRuntimeSec: number
  gpus: string[]
}

export type Policy = {
  maxRateUsdPerHour: number
  maxRuntimeSec: number
  maxAllInUsd: number
  teardownGraceSec: number // lease = runtime + grace; independent expiry fires after the lease
  maxStepAttempts: number
  maxCleanupAttempts: number
  retryBackoffSec: number
  quoteTtlSec: number
}
// Ceilings from record animation-literacy-rented-gpu-untapped-vein-001 (RTX 4090 at most $0.89/h, 2 h, $5 all in).
export const DEFAULT_POLICY: Policy = { maxRateUsdPerHour: 0.89, maxRuntimeSec: 7200, maxAllInUsd: 5, teardownGraceSec: 900, maxStepAttempts: 3, maxCleanupAttempts: 5, retryBackoffSec: 30, quoteTtlSec: 600 }

export type QuoteRequest = { recipeId: string; gpu: string; inputs: Record<string, string>; maxRuntimeSec: number }
export type Quote = {
  quoteId: string // sha256 over the canonical body; an approval binds to it
  provider: string
  recipeId: string
  gpu: string
  inputs: Record<string, string>
  rateUsdPerHour: number
  maxRuntimeSec: number
  storageUsd: number
  computeCeilingUsd: number
  allInCeilingUsd: number
  expiresAt: number
}

export type Approval = { quoteId: string; jobKey: string; maxUsd: number; expiresAt: number; approver: string; sig: string }

export type JobState =
  | 'approved' | 'provisioning' | 'staging' | 'starting' | 'running' | 'retrieving'
  | 'terminating' | 'reconciling' | 'succeeded' | 'failed' | 'expired' | 'cleanup_failed'
export const TERMINAL: JobState[] = ['succeeded', 'failed', 'expired', 'cleanup_failed']
export type Outcome = 'succeeded' | 'failed' | 'timeout' | 'expired' | 'cancelled' | 'cleanup_failed'

export type Job = {
  id: string
  version: number
  requester: string
  idempotencyKey: string
  fingerprint: string
  quote: Quote
  approvalDigest: string
  maxUsd: number
  state: JobState
  outcome: Outcome | null
  reason: string | null
  provider: string
  resourceId: string | null
  intent: string | null // write-ahead: set before a provider call, cleared after its result is stored
  attempts: number // attempts at the current step
  cleanupAttempts: number
  nextAt: number
  leaseUntil: number
  createdAt: number
  startedAt: number | null
  outputs: { name: string; sha256: string; bytes: number }[]
  billing: { usd: number; finalized: boolean; withinApproval: boolean } | null
  cleanupConfirmed: boolean
  events: { at: number; event: string }[]
  receipt: Receipt | null
}
export type Receipt = {
  jobId: string; outcome: Outcome; provider: string; resourceId: string | null; recipeId: string; quoteId: string
  approvalDigest: string; outputs: Job['outputs']; billing: Job['billing']; cleanupConfirmed: boolean; reason: string | null
  events: Job['events']; receiptSha256: string
}

export class ProviderTransient extends Error {}
export class ProviderPermanent extends Error {}

export interface GpuProvider {
  readonly name: string
  quote(req: QuoteRequest, recipe: Recipe): Promise<{ rateUsdPerHour: number; storageUsd: number }>
  // Idempotent on clientToken: the same token returns the same resource.
  provision(clientToken: string, spec: { gpu: string; image: string; network: 'none'; persistentVolume: false }): Promise<{ resourceId: string }>
  stage(resourceId: string, inputs: { name: string; sha256: string; bytes: Uint8Array }[]): Promise<void>
  start(resourceId: string, run: { argv: string[]; maxRuntimeSec: number }): Promise<void>
  poll(resourceId: string): Promise<{ state: 'running' | 'exited' | 'failed'; exitCode: number | null }>
  fetch(resourceId: string, name: string): Promise<Uint8Array>
  terminate(resourceId: string): Promise<void>
  // Independent verification: does the provider still hold the resource or any storage for it?
  describe(resourceId: string): Promise<{ exists: boolean }>
  listByLabel(clientToken: string): Promise<string[]>
  billing(resourceId: string): Promise<{ usd: number; finalized: boolean }>
}

export interface JobStore {
  getByKey(requester: string, idempotencyKey: string): Promise<Job | null>
  get(id: string): Promise<Job | null>
  // Single atomic insert; returns the existing job on a key conflict.
  create(job: Job): Promise<{ job: Job; created: boolean }>
  // Compare and set on version; false when another tick won.
  update(id: string, version: number, patch: Partial<Job>): Promise<Job | null>
  listOpen(): Promise<Job[]>
}
export interface BlobSource { get(sha256: string): Promise<Uint8Array | null> }
