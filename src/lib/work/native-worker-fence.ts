import type { Prisma, PrismaClient } from '@prisma/client'
import { nativeWorkerGrant } from './native-worker-grant'
type Db = PrismaClient | Prisma.TransactionClient
type Principal = Parameters<typeof nativeWorkerGrant>[0]
export async function nativeWorkerMove(db: Db, who: Principal, id: string, attempt: number, move: 'heartbeat' | 'done' | 'release', result: string, now = new Date()) {
  const grant = nativeWorkerGrant(who)
  if (!grant) throw new Error('Native worker grant required')
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new Error('Invalid attempt')
  if (!['heartbeat','done','release'].includes(move)) throw new Error('Invalid move')
  if (move !== 'heartbeat' && !result.trim()) throw new Error('Receipt or checkpoint required')
  const data: Prisma.WorkTicketUpdateManyMutationInput = move === 'heartbeat'
    ? {leaseUntil:new Date(now.getTime()+4*60*60*1000)}
    : move === 'done'
      ? {state:'done',result,doneAt:now,leaseUntil:null}
      : {state:'held',result,claimedBy:null,leaseUntil:null}
  const changed = await db.workTicket.updateMany({
    where:{id,lane:grant.lane,state:'claimed',claimedBy:grant.claimant,attempts:attempt,leaseUntil:{gt:now}},
    data
  })
  return {ok:changed.count===1}
}
