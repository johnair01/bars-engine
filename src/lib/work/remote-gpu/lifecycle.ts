import { randomUUID } from 'node:crypto'
import type { Approval, BlobSource, GpuProvider, Job, JobState, JobStore, Outcome, Policy, Quote, QuoteRequest, Receipt, Recipe } from './types'
import { DEFAULT_POLICY, ProviderPermanent, TERMINAL } from './types'
import { canonical, sha256 } from './canon'
import { approvalDigest, verifyApproval } from './approval'
import { RECIPES } from './recipes'

export type Deps = {
  provider: GpuProvider; store: JobStore; blobs: BlobSource; approvalSecret: string
  sink?: (jobId: string, name: string, bytes: Uint8Array) => Promise<void>
  recipes?: Record<string, Recipe>; policy?: Policy; now?: () => number; newId?: () => string
}
const POLL_MS = 5000
const HEX = /^[a-f0-9]{64}$/
const cents = (n: number) => Math.ceil(n * 100 - 1e-9) / 100

export class GpuLifecycle {
  private recipes: Record<string, Recipe>; private policy: Policy; private now: () => number; private newId: () => string
  constructor(private d: Deps) {
    this.recipes = d.recipes ?? RECIPES; this.policy = d.policy ?? DEFAULT_POLICY
    this.now = d.now ?? Date.now; this.newId = d.newId ?? randomUUID
  }
  get provider() { return this.d.provider.name }

  recipe(id: unknown): Recipe {
    const r = typeof id === 'string' && Object.hasOwn(this.recipes, id) ? this.recipes[id] : null
    if (!r) throw new Error('Unknown recipe')
    return r
  }

  // 1. Quote and preflight. Spends nothing; checks recipe, input addresses, device, runtime and every ceiling.
  async quote(req: QuoteRequest): Promise<Quote> {
    const r = this.recipe(req?.recipeId)
    if (!r.gpus.includes(req.gpu)) throw new Error('GPU not allowed for recipe')
    if (!Number.isInteger(req.maxRuntimeSec) || req.maxRuntimeSec < 1 || req.maxRuntimeSec > Math.min(r.maxRuntimeSec, this.policy.maxRuntimeSec)) throw new Error('runtime above ceiling')
    const names = Object.keys(req.inputs ?? {}).sort()
    if (names.join() !== [...r.inputs].sort().join() || names.some(n => !HEX.test(req.inputs[n]))) throw new Error('inputs must be exactly the recipe inputs, each a sha256')
    for (const n of names) if (!(await this.d.blobs.get(req.inputs[n]))) throw new Error('input not available: ' + n)
    const q = await this.d.provider.quote(req, r)
    if (!(q.rateUsdPerHour > 0) || q.rateUsdPerHour > this.policy.maxRateUsdPerHour) throw new Error('rate above ceiling')
    const compute = cents(q.rateUsdPerHour * req.maxRuntimeSec / 3600)
    const all = cents(compute + q.storageUsd)
    if (all > this.policy.maxAllInUsd) throw new Error('all-in cost above ceiling')
    const body = { provider: this.d.provider.name, recipeId: r.id, gpu: req.gpu, inputs: req.inputs, rateUsdPerHour: q.rateUsdPerHour, maxRuntimeSec: req.maxRuntimeSec, storageUsd: q.storageUsd, computeCeilingUsd: compute, allInCeilingUsd: all, expiresAt: this.now() + this.policy.quoteTtlSec * 1000 }
    return { quoteId: sha256(canonical(body)), ...body }
  }

  // 2. Explicit spend approval, then a durable job. Duplicate requests return the first job and never a second resource.
  async submit(requester: string, idempotencyKey: string, quote: Quote, approval: Approval): Promise<Job> {
    if (!requester || requester.length > 256 || !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey ?? '')) throw new Error('invalid request')
    const { quoteId, ...body } = quote ?? ({} as Quote)
    if (quote?.provider !== this.d.provider.name || sha256(canonical(body)) !== quoteId) throw new Error('quote does not verify')
    const fingerprint = sha256(canonical({ quoteId }))
    const prior = await this.d.store.getByKey(requester, idempotencyKey)
    if (prior) { if (prior.fingerprint !== fingerprint) throw new Error('idempotency conflict'); return prior }
    if (!(quote.expiresAt > this.now())) throw new Error('quote expired')
    this.recipe(quote.recipeId)
    if (quote.maxRuntimeSec > this.policy.maxRuntimeSec || quote.rateUsdPerHour > this.policy.maxRateUsdPerHour || quote.allInCeilingUsd > this.policy.maxAllInUsd) throw new Error('quote above ceiling')
    verifyApproval(this.d.approvalSecret, approval, quote, idempotencyKey, this.policy, this.now())
    const t = this.now()
    const job: Job = {
      id: this.newId(), version: 0, requester, idempotencyKey, fingerprint, quote, approvalDigest: approvalDigest(approval), maxUsd: approval.maxUsd,
      state: 'approved', outcome: null, reason: null, provider: this.d.provider.name, resourceId: null, intent: null, attempts: 0, cleanupAttempts: 0,
      nextAt: t, leaseUntil: t + (quote.maxRuntimeSec + this.policy.teardownGraceSec) * 1000, createdAt: t, startedAt: null,
      outputs: [], billing: null, cleanupConfirmed: false, events: [{ at: t, event: 'approved' }], receipt: null,
    }
    return (await this.d.store.create(job)).job
  }

  async status(id: string) { return this.d.store.get(id) }
  cancel(id: string) { return this.step(id, async j => this.toTerminating(j, 'cancelled', 'cancelled by requester')) }
  // Human action after cleanup_failed: the resource has been removed or the provider fixed; try the teardown loop again.
  retryCleanup(id: string) {
    return this.step(id, async j => j.state === 'cleanup_failed' ? this.apply(j, { state: 'terminating', cleanupAttempts: 0, attempts: 0, nextAt: this.now() }, 'cleanup retry requested') : j, true)
  }

  // Independent expiry and cleanup: call from a timer that does not depend on any worker. Expired leases go to teardown.
  async reap(): Promise<Job[]> {
    const out: Job[] = []
    for (const j of await this.d.store.listOpen()) out.push(await this.tick(j.id))
    return out
  }
  async run(id: string, maxTicks = 200): Promise<Job> {
    let j = (await this.d.store.get(id))!
    for (let i = 0; i < maxTicks && !this.settled(j); i++) {
      const before = j.version
      j = await this.tick(id)
      if (j.version === before) { if (j.nextAt > this.now()) return j } // waiting on backoff or poll: caller ticks again later
    }
    return j
  }
  private settled(j: Job) { return TERMINAL.includes(j.state) }

  private async apply(j: Job, patch: Partial<Job>, event?: string): Promise<Job> {
    const events = event ? [...j.events, { at: this.now(), event }] : j.events
    return (await this.d.store.update(j.id, j.version, { ...patch, events })) ?? (await this.d.store.get(j.id))!
  }
  private async step(id: string, fn: (j: Job) => Promise<Job>, allowTerminal = false): Promise<Job> {
    const j = await this.d.store.get(id)
    if (!j) throw new Error('Job not found')
    if (this.settled(j) && !allowTerminal) return j
    return fn(j)
  }
  private toTerminating(j: Job, outcome: Outcome, reason: string) {
    if (['terminating', 'reconciling'].includes(j.state) || this.settled(j)) return j
    return this.apply(j, { state: 'terminating', outcome, reason, attempts: 0, intent: null, nextAt: this.now() }, 'teardown: ' + outcome)
  }
  private async fail(j: Job, e: unknown, what: string) {
    const permanent = e instanceof ProviderPermanent || j.attempts + 1 >= this.policy.maxStepAttempts
    if (permanent) return this.toTerminating(j, 'failed', what + ': ' + (e instanceof Error ? e.message : 'error'))
    return this.apply(j, { attempts: j.attempts + 1, nextAt: this.now() + this.policy.retryBackoffSec * 1000 * (j.attempts + 1) }, 'retry ' + what)
  }
  private async mark(j: Job, intent: string) { return j.intent === intent ? j : this.d.store.update(j.id, j.version, { intent }) }
  private go(j: Job, state: JobState, extra: Partial<Job> = {}) { return this.apply(j, { state, attempts: 0, intent: null, nextAt: this.now(), ...extra }, state) }

  // One idempotent step. Safe to call from several workers: a lost compare-and-set returns the winner's state.
  async tick(id: string): Promise<Job> {
    return this.step(id, async j => {
      const now = this.now(), p = this.d.provider, r = this.recipe(j.quote.recipeId)
      if (!['terminating', 'reconciling'].includes(j.state) && now >= j.leaseUntil) return this.toTerminating(j, 'expired', 'lease expired')
      if (now < j.nextAt) return j
      switch (j.state) {
        case 'approved': return this.go(j, 'provisioning')
        case 'provisioning': {
          const w = await this.mark(j, 'provision'); if (!w) return (await this.d.store.get(j.id))!
          try {
            const found = await p.listByLabel(j.id) // adopt a resource an earlier crashed attempt created
            const resourceId = found[0] ?? (await p.provision(j.id, { gpu: j.quote.gpu, image: r.image, network: 'none', persistentVolume: false })).resourceId
            return this.go(w, 'staging', { resourceId })
          } catch (e) { return this.fail((await this.d.store.get(j.id))!, e, 'provision') }
        }
        case 'staging': {
          try {
            const inputs: { name: string; sha256: string; bytes: Uint8Array }[] = []
            for (const n of r.inputs) {
              const bytes = await this.d.blobs.get(j.quote.inputs[n])
              if (!bytes || sha256(bytes) !== j.quote.inputs[n]) throw new ProviderPermanent('input hash mismatch: ' + n)
              inputs.push({ name: n, sha256: j.quote.inputs[n], bytes })
            }
            await p.stage(j.resourceId!, inputs)
            return this.go(j, 'starting')
          } catch (e) { return this.fail(j, e, 'stage') }
        }
        case 'starting': {
          const resumed = j.intent === 'start'
          const w = await this.mark(j, 'start'); if (!w) return (await this.d.store.get(j.id))!
          try {
            const seen = resumed ? await p.poll(j.resourceId!).catch(() => null) : null // a crashed start may have taken effect
            if (!seen || seen.state === 'failed') await p.start(j.resourceId!, { argv: r.argv, maxRuntimeSec: j.quote.maxRuntimeSec })
            return this.go(w, 'running', { startedAt: this.now() })
          } catch (e) { return this.fail((await this.d.store.get(j.id))!, e, 'start') }
        }
        case 'running': {
          if (now - (j.startedAt ?? now) > j.quote.maxRuntimeSec * 1000) return this.toTerminating(j, 'timeout', 'runtime ceiling reached')
          try {
            const s = await p.poll(j.resourceId!)
            if (s.state === 'running') return this.apply(j, { nextAt: now + POLL_MS, attempts: 0 })
            if (s.state === 'exited' && s.exitCode === 0) return this.go(j, 'retrieving')
            return this.toTerminating(j, 'failed', 'worker ' + s.state + ' exit ' + s.exitCode)
          } catch (e) { return this.fail(j, e, 'poll') }
        }
        case 'retrieving': {
          try {
            const outs: Job['outputs'] = []
            for (const o of r.outputs) {
              const bytes = await p.fetch(j.resourceId!, o.name)
              if (bytes.byteLength > o.maxBytes) throw new ProviderPermanent('output too large: ' + o.name)
              await this.d.sink?.(j.id, o.name, bytes)
              outs.push({ name: o.name, sha256: sha256(bytes), bytes: bytes.byteLength })
            }
            const w = await this.apply(j, { outputs: outs })
            return this.toTerminating(w, 'succeeded', 'outputs verified')
          } catch (e) { return this.fail(j, e, 'retrieve') }
        }
        case 'terminating': return this.teardown(j)
        case 'reconciling': return this.reconcile(j)
        default: return j
      }
    })
  }

  // Terminate every resource labelled with this job (including orphans from a crashed provision), then verify independently.
  private async teardown(j: Job): Promise<Job> {
    const p = this.d.provider
    try {
      const ids = new Set<string>(j.resourceId ? [j.resourceId] : [])
      for (const id of await p.listByLabel(j.id)) ids.add(id)
      for (const id of ids) await p.terminate(id)
      for (const id of ids) if ((await p.describe(id)).exists) throw new Error('resource still present after terminate')
      return this.apply(j, { state: 'reconciling', cleanupConfirmed: true, attempts: 0, nextAt: this.now(), resourceId: j.resourceId ?? [...ids][0] ?? null }, 'cleanup confirmed')
    } catch {
      const n = j.cleanupAttempts + 1
      if (n >= this.policy.maxCleanupAttempts) return this.apply(j, { state: 'cleanup_failed', cleanupAttempts: n, leaseUntil: j.leaseUntil }, 'CLEANUP FAILED: resource ' + j.resourceId + ' needs a human')
      return this.apply(j, { cleanupAttempts: n, nextAt: this.now() + this.policy.retryBackoffSec * 1000 * n }, 'cleanup retry')
    }
  }
  private async reconcile(j: Job): Promise<Job> {
    let b: { usd: number; finalized: boolean } = { usd: 0, finalized: true }
    try { if (j.resourceId) b = await this.d.provider.billing(j.resourceId) } catch { b = { usd: 0, finalized: false } }
    if (!b.finalized && j.attempts + 1 < this.policy.maxStepAttempts) return this.apply(j, { attempts: j.attempts + 1, nextAt: this.now() + this.policy.retryBackoffSec * 1000 }, 'billing not final')
    const within = b.usd <= j.maxUsd && b.finalized
    let outcome = j.outcome!, reason = j.reason
    if (b.usd > j.maxUsd) { outcome = 'failed'; reason = 'billing exceeded approval' } else if (!b.finalized && outcome === 'succeeded') reason = 'billing not final; reconcile by hand'
    const state: JobState = outcome === 'succeeded' ? 'succeeded' : outcome === 'expired' ? 'expired' : 'failed'
    const done = { ...j, outcome, reason, billing: { usd: b.usd, finalized: b.finalized, withinApproval: within } }
    const rec: Omit<Receipt, 'receiptSha256'> = { jobId: j.id, outcome, provider: j.provider, resourceId: j.resourceId, recipeId: j.quote.recipeId, quoteId: j.quote.quoteId, approvalDigest: j.approvalDigest, outputs: j.outputs, billing: done.billing, cleanupConfirmed: j.cleanupConfirmed, reason, events: [...j.events, { at: this.now(), event: state }] }
    const receipt: Receipt = { ...rec, receiptSha256: sha256(canonical(rec)) }
    return this.apply(j, { state, outcome, reason, billing: done.billing, receipt, leaseUntil: j.leaseUntil }, state)
  }
}
