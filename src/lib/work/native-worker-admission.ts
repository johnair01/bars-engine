import type { Prisma, PrismaClient } from '@prisma/client'
import { contractOf, contractGaps } from './contract'
import { artifactPreflight } from './artifact-preflight'
import { readPortableLiveArtifact } from './artifact-live-reader'
type Db = PrismaClient | Prisma.TransactionClient
// Operator-only primitive. No public route; deployment configuration binds the exact pilot and source.
export async function admitNativePilot(db: Db, id: string, now = new Date()) {
  const source = process.env.NATIVE_WORKER_PILOT_SOURCE_LANE
  if (process.env.NATIVE_WORKER_ENABLED !== '1' || !source || !['claude','freebuff','calrunian','zo'].includes(source) ||
      !id || id !== process.env.NATIVE_WORKER_PILOT_TICKET_ID ||
      !process.env.NATIVE_WORKER_PLAYER_ID || !process.env.NATIVE_WORKER_CLIENT_SHA256) return {ok:false}
  const t = await db.workTicket.findFirst({where:{id,lane:source,state:'ready',claimedBy:null,leaseUntil:null}})
  if (!t) return {ok:false}
  const artifact = (t.basis as {artifactContract?:unknown}|null)?.artifactContract
  if (artifact !== undefined) { if (!(await artifactPreflight(artifact,readPortableLiveArtifact)).ok) return {ok:false} }
  else if (contractGaps(contractOf(t.basis,t.brief)).length) return {ok:false}
  const changed = await db.workTicket.updateMany({where:{id,lane:source,state:'ready',claimedBy:null,leaseUntil:null,updatedAt:t.updatedAt},
    data:{lane:'chatgpt',lanes:['chatgpt'],basis:{...((t.basis ?? {}) as object),nativeAdmission:{from:source,previousLanes:t.lanes,at:now.toISOString()}} as Prisma.InputJsonValue}})
  return {ok:changed.count===1}
}
