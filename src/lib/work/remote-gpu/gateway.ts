import { createHash } from 'node:crypto'
import type { Approval, BlobSource, Quote } from './types'
import { DEFAULT_POLICY } from './types'
import { GpuLifecycle } from './lifecycle'
import { MemoryJobStore } from './store'
import { MockProvider } from './mock-provider'
import { RECIPES } from './recipes'

export const GPU_TOOL_NAMES = ['box_gpu_capabilities', 'box_gpu_put_input', 'box_gpu_quote', 'box_gpu_submit', 'box_gpu_status', 'box_gpu_cancel']

// Separate opt-in from box_exec. Only the mock provider is wired: a live provider needs the qualification gates in
// .specify/specs/box-remote-gpu-orchestration/live-qualification.md and a separate authorization.
export function gpuEnabled(env: Record<string, string | undefined> = process.env) {
  return env.BOX_GPU_ENABLED === '1' && env.BOX_GPU_PROVIDER === 'mock' && (env.BOX_GPU_APPROVAL_SECRET || '').length >= 16
}

class MemoryBlobs implements BlobSource {
  m = new Map<string, Uint8Array>()
  async get(h: string) { return this.m.get(h) ?? null }
  put(b: Uint8Array) { const h = createHash('sha256').update(b).digest('hex'); this.m.set(h, b); return h }
}
let shared: { lc: GpuLifecycle; blobs: MemoryBlobs; outputs: Map<string, Uint8Array> } | null = null
function defaults(env: Record<string, string | undefined>) {
  if (!shared) {
    const provider = new MockProvider(Date.now); provider.runSec = 0
    const blobs = new MemoryBlobs(), outputs = new Map<string, Uint8Array>()
    shared = { blobs, outputs, lc: new GpuLifecycle({ provider, store: new MemoryJobStore(), blobs, approvalSecret: env.BOX_GPU_APPROVAL_SECRET!, sink: async (id, n, b) => { outputs.set(id + '/' + n, b) } }) }
  }
  return shared
}
export const resetGpuGatewayForTests = () => { shared = null }

// Caller (execution-access.ts) has already checked the execution grant and passes the grant's requester id.
export async function gpuTool(requester: string, name: string, args: Record<string, unknown>, env: Record<string, string | undefined> = process.env, injected?: { lc: GpuLifecycle; blobs?: { put(b: Uint8Array): string } }) {
  if (!gpuEnabled(env) && !injected) throw new Error('GPU orchestration not enabled')
  const s = injected ? { lc: injected.lc, blobs: injected.blobs ?? null } : defaults(env)
  const lc = s.lc
  if (name === 'box_gpu_capabilities') return { enabled: true, provider: lc.provider, live: false, ceilings: { maxRateUsdPerHour: DEFAULT_POLICY.maxRateUsdPerHour, maxRuntimeSec: DEFAULT_POLICY.maxRuntimeSec, maxAllInUsd: DEFAULT_POLICY.maxAllInUsd }, recipes: Object.values(RECIPES).map(r => ({ id: r.id, gpus: r.gpus, inputs: r.inputs, outputs: r.outputs.map(o => o.name), maxRuntimeSec: r.maxRuntimeSec })), network: 'none' }
  if (name === 'box_gpu_put_input') {
    const b = typeof args.base64 === 'string' ? Buffer.from(args.base64, 'base64') : null
    if (!b || !s.blobs || b.byteLength > 1_000_000 || !b.byteLength) throw new Error('invalid input')
    return { sha256: s.blobs.put(b) }
  }
  if (name === 'box_gpu_quote') return lc.quote({ recipeId: args.recipeId as string, gpu: args.gpu as string, inputs: args.inputs as Record<string, string>, maxRuntimeSec: args.maxRuntimeSec as number })
  if (name === 'box_gpu_submit') {
    const j = await lc.submit(requester, args.idempotencyKey as string, args.quote as Quote, args.approval as Approval)
    return { jobId: j.id, state: j.state }
  }
  if (typeof args.jobId !== 'string') throw new Error('invalid query')
  let j = await lc.status(args.jobId)
  if (!j || j.requester !== requester) throw new Error('Job not found')
  if (name === 'box_gpu_cancel') j = await lc.cancel(j.id)
  else j = await lc.tick(j.id) // lazy independent expiry: a status read also advances teardown
  return { jobId: j.id, state: j.state, outcome: j.outcome, reason: j.reason, receipt: j.receipt }
}
