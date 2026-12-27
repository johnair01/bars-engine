import type { GpuProvider, QuoteRequest, Recipe } from './types'
import { ProviderPermanent, ProviderTransient } from './types'
import { sha256 } from './canon'

export type Fault = { op: keyof GpuProvider; times: number; kind?: 'transient' | 'permanent' | 'crash' }
type Res = { token: string; staged: Map<string, Uint8Array>; started: boolean; startAt: number; terminated: boolean; gone: boolean; exit: number; runSec: number; leakOnTerminate: boolean }

// Zero-cost provider. Faults are injected per operation; a 'crash' fault throws after the provider-side effect has happened,
// which is the worst case for a caller that has not yet stored the result.
export class MockProvider implements GpuProvider {
  readonly name = 'mock'
  resources = new Map<string, Res>()
  calls: string[] = []
  faults: Fault[] = []
  rate = 0.5
  runSec = 60 // how long the mock job runs
  exitCode = 0
  outputFor: (name: string, inputs: Map<string, Uint8Array>) => Uint8Array = (n, i) => new TextEncoder().encode(JSON.stringify({ n, in: [...i.keys()] }))
  skipOutput = false
  leakOnTerminate = false // terminate reports success but the resource stays
  overbill = 0
  billingDelayed = 0
  secrets = ['PROVIDER-SECRET-TOKEN']
  constructor(public now: () => number) {}

  private async hit(op: keyof GpuProvider, effect?: () => void) {
    this.calls.push(op)
    const f = this.faults.find(x => x.op === op && x.times > 0)
    if (f) {
      f.times--
      if (f.kind === 'crash') { effect?.(); throw new ProviderTransient('crash after effect') }
      throw f.kind === 'permanent' ? new ProviderPermanent(op + ' refused') : new ProviderTransient(op + ' timeout')
    }
    effect?.()
  }
  private res(id: string) { const r = this.resources.get(id); if (!r || r.gone) throw new ProviderPermanent('no such resource'); return r }

  async quote(req: QuoteRequest, _r: Recipe) { await this.hit('quote'); return { rateUsdPerHour: this.rate, storageUsd: 0 } }
  async provision(token: string, spec: { network: 'none'; persistentVolume: false }) {
    if (spec.network !== 'none' || spec.persistentVolume !== false) throw new ProviderPermanent('spec not allowed')
    let id = [...this.resources].find(([, r]) => r.token === token && !r.gone)?.[0]
    await this.hit('provision', () => {
      id = id ?? 'res-' + sha256(token).slice(0, 8)
      if (!this.resources.has(id)) this.resources.set(id, { token, staged: new Map(), started: false, startAt: 0, terminated: false, gone: false, exit: 0, runSec: this.runSec, leakOnTerminate: this.leakOnTerminate })
    })
    return { resourceId: id! }
  }
  async stage(id: string, inputs: { name: string; sha256: string; bytes: Uint8Array }[]) {
    await this.hit('stage', () => { const r = this.res(id); for (const i of inputs) r.staged.set(i.name, i.bytes) })
  }
  async start(id: string, _run: { argv: string[]; maxRuntimeSec: number }) {
    await this.hit('start', () => { const r = this.res(id); r.started = true; r.startAt = this.now(); r.exit = this.exitCode })
  }
  async poll(id: string) {
    await this.hit('poll')
    const r = this.res(id)
    if (!r.started) return { state: 'failed' as const, exitCode: null }
    if (this.now() - r.startAt < r.runSec * 1000) return { state: 'running' as const, exitCode: null }
    return { state: 'exited' as const, exitCode: r.exit }
  }
  async fetch(id: string, name: string) {
    await this.hit('fetch')
    const r = this.res(id)
    if (this.skipOutput) throw new ProviderPermanent('output missing')
    return this.outputFor(name, r.staged)
  }
  async terminate(id: string) {
    await this.hit('terminate', () => { const r = this.resources.get(id); if (r) { r.terminated = true; if (!r.leakOnTerminate) r.gone = true } })
  }
  async describe(id: string) { await this.hit('describe'); const r = this.resources.get(id); return { exists: !!r && !r.gone } }
  async listByLabel(token: string) { await this.hit('listByLabel'); return [...this.resources].filter(([, r]) => r.token === token && !r.gone).map(([id]) => id) }
  async billing(id: string) {
    await this.hit('billing')
    const r = this.resources.get(id); if (!r) return { usd: 0, finalized: true }
    if (this.billingDelayed > 0) { this.billingDelayed--; return { usd: 0, finalized: false } }
    const sec = r.started ? Math.min((this.now() - r.startAt) / 1000, 7200) : 0
    return { usd: Math.round((this.rate * sec / 3600 + this.overbill) * 100) / 100, finalized: true }
  }
}
