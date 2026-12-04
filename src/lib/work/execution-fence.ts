import type { Prisma, PrismaClient } from '@prisma/client'

export const EXECUTION_LANE = 'box-execution'

// Internal primitives only. Callers must authenticate the broker and authorize the request.
export async function renewExecution(db: PrismaClient | Prisma.TransactionClient, id: string, claimant: string, attempt: number, now: Date, until: Date) {
  if (until <= now || until.getTime()-now.getTime()>300000) throw new Error('invalid lease')
  return (await db.workTicket.updateMany({
    where: { id, lane: EXECUTION_LANE, state: 'claimed', claimedBy: claimant, attempts: attempt, leaseUntil: { gt: now } },
    data: { leaseUntil: until },
  })).count === 1
}

export async function quarantineExpiredExecutions(db: PrismaClient | Prisma.TransactionClient, now: Date) {
  return db.workTicket.updateMany({
    where: { lane: EXECUTION_LANE, state: 'claimed', leaseUntil: { lte: now } },
    data: { state: 'held', result: 'Execution lease expired; independent cleanup verification required' },
  })
}
