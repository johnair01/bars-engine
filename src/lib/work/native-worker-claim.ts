import type { Prisma, PrismaClient } from '@prisma/client'
import { nativeWorkerGrant } from './native-worker-grant'
import { contractOf, contractGaps } from './contract'
import { artifactPreflight } from './artifact-preflight'
import { readPortableLiveArtifact } from './artifact-live-reader'
type Db = PrismaClient | Prisma.TransactionClient
export async function nativeWorkerClaim(db: Db, who: Parameters<typeof nativeWorkerGrant>[0], id: string, now = new Date()) {
  const grant = nativeWorkerGrant(who)
  if (!grant) throw new Error('Native worker grant required')
  if (!process.env.NATIVE_WORKER_PILOT_TICKET_ID || id !== process.env.NATIVE_WORKER_PILOT_TICKET_ID) return null
  const t = await db.workTicket.findFirst({where:{id,lane:grant.lane,state:'ready'}})
  if (!t || !t.lanes.includes(grant.lane)) return null
  const artifact = (t.basis as {artifactContract?:unknown}|null)?.artifactContract
  if (artifact !== undefined) { if (!(await artifactPreflight(artifact,readPortableLiveArtifact)).ok) return null }
  else if (contractGaps(contractOf(t.basis,t.brief)).length) return null
  const rows = await db.$queryRaw<{id:string;attempts:number;leaseUntil:Date}[]>`
    UPDATE "work_tickets" SET "state"='claimed',"claimed_by"=${grant.claimant},
      "attempts"="attempts"+1,"lease_until"=${new Date(now.getTime()+300000)},"updated_at"=${now}
    WHERE "id"=${id} AND "lane"=${grant.lane} AND "state"='ready' AND "updated_at"=${t.updatedAt}
      AND NOT EXISTS (SELECT 1 FROM "work_lanes" WHERE "lane"=${grant.lane} AND "dry"=true
        AND ("dry_until" IS NULL OR "dry_until"> ${now}))
    RETURNING "id","attempts","lease_until" AS "leaseUntil"`
  return rows[0] ? {...rows[0],title:t.title,brief:t.brief,basis:t.basis} : null
}
