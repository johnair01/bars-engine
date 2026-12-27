import type { Job, JobStore } from './types'
import { TERMINAL } from './types'

// Process-local store for the mock qualification. A durable store is a separate ticket (spec section "Not done").
export class MemoryJobStore implements JobStore {
  private jobs = new Map<string, Job>()
  private keys = new Map<string, string>()
  async getByKey(requester: string, key: string) { const id = this.keys.get(requester + '\0' + key); return id ? structuredClone(this.jobs.get(id)!) : null }
  async get(id: string) { const j = this.jobs.get(id); return j ? structuredClone(j) : null }
  async create(job: Job) {
    const k = job.requester + '\0' + job.idempotencyKey
    const existing = this.keys.get(k)
    if (existing) return { job: structuredClone(this.jobs.get(existing)!), created: false }
    this.jobs.set(job.id, structuredClone(job)); this.keys.set(k, job.id)
    return { job: structuredClone(job), created: true }
  }
  async update(id: string, version: number, patch: Partial<Job>) {
    const cur = this.jobs.get(id)
    if (!cur || cur.version !== version) return null
    const next = { ...cur, ...structuredClone(patch), version: version + 1 } as Job
    this.jobs.set(id, next)
    return structuredClone(next)
  }
  async listOpen() { return [...this.jobs.values()].filter(j => !TERMINAL.includes(j.state) || (!j.cleanupConfirmed && j.resourceId && j.state !== 'cleanup_failed')).map(j => structuredClone(j)) }
}
