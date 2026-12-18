import type { Prisma, PrismaClient } from '@prisma/client'
import type { Job, JobStore } from './types'
import { TERMINAL } from './types'

// Durable JobStore on Postgres (gate G3). Same contract as MemoryJobStore:
//  - create is one atomic insert guarded by the unique (requester, idempotency_key) index;
//  - update is a compare-and-set on `version` (updateMany with the old version in the WHERE; zero rows means another tick won).
// It touches only remote_gpu_jobs, never work_tickets.
type Db = Pick<PrismaClient, 'remoteGpuJob'>

// Same predicate as MemoryJobStore.listOpen, stored as a column so the reaper can index it.
export const isOpen = (j: Job) => !TERMINAL.includes(j.state) || (!j.cleanupConfirmed && !!j.resourceId && j.state !== 'cleanup_failed')

const toJob = (row: { data: Prisma.JsonValue; version: number }): Job => ({ ...(row.data as unknown as Job), version: row.version })
const toData = (j: Job) => JSON.parse(JSON.stringify(j)) as Prisma.InputJsonValue

export class PgJobStore implements JobStore {
  constructor(private db: Db) {}
  async getByKey(requester: string, key: string) {
    const r = await this.db.remoteGpuJob.findUnique({ where: { requester_idempotencyKey: { requester, idempotencyKey: key } } })
    return r ? toJob(r) : null
  }
  async get(id: string) {
    const r = await this.db.remoteGpuJob.findUnique({ where: { id } })
    return r ? toJob(r) : null
  }
  async create(job: Job) {
    try {
      const r = await this.db.remoteGpuJob.create({ data: { id: job.id, requester: job.requester, idempotencyKey: job.idempotencyKey, version: job.version, open: isOpen(job), data: toData(job) } })
      return { job: toJob(r), created: true }
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e
      const existing = await this.getByKey(job.requester, job.idempotencyKey)
      if (!existing) throw e // the conflict was on the id, not the key: a caller bug, not a replay
      return { job: existing, created: false }
    }
  }
  async update(id: string, version: number, patch: Partial<Job>) {
    const cur = await this.db.remoteGpuJob.findUnique({ where: { id } })
    if (!cur || cur.version !== version) return null
    const next = { ...toJob(cur), ...JSON.parse(JSON.stringify(patch)), version: version + 1 } as Job
    const res = await this.db.remoteGpuJob.updateMany({ where: { id, version }, data: { version: version + 1, open: isOpen(next), data: toData(next) } })
    return res.count === 1 ? next : null
  }
  async listOpen() {
    const rows = await this.db.remoteGpuJob.findMany({ where: { open: true }, orderBy: { createdAt: 'asc' } })
    return rows.map(toJob)
  }
}
