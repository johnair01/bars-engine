import type { Prisma, PrismaClient } from '@prisma/client'
import { nativeWorkerGrant } from './native-worker-grant'
type Db = PrismaClient | Prisma.TransactionClient
export async function nativeWorkerClaim(db: Db, who: Parameters<typeof nativeWorkerGrant>[0], id: string | undefined, now = new Date()) {
  const grant = nativeWorkerGrant(who)
  if (!grant) throw new Error('Native worker grant required')
  const t = await db.workTicket.findFirst({where:{...(id ? {id} : {}),lane:grant.lane,state:'ready'},orderBy:{createdAt:'asc'}})
  if (!t || !t.lanes.includes(grant.lane)) return null
  const rows = await db.$queryRaw<{id:string;attempts:number;leaseUntil:Date}[]>`
    UPDATE "work_tickets" SET "state"='claimed',"claimed_by"=${grant.claimant},
      "attempts"="attempts"+1,"lease_until"=${new Date(now.getTime()+4*60*60*1000)},"updated_at"=${now}
    WHERE "id"=${t.id} AND "lane"=${grant.lane} AND "state"='ready' AND "updated_at"=${t.updatedAt}
      AND NOT EXISTS (SELECT 1 FROM "work_lanes" WHERE "lane"=${grant.lane} AND "dry"=true
        AND ("dry_until" IS NULL OR "dry_until"> ${now}))
    RETURNING "id","attempts","lease_until" AS "leaseUntil"`
  return rows[0] ? {...rows[0],title:t.title,brief:t.brief,basis:t.basis} : null
}
