import type { Prisma, PrismaClient } from '@prisma/client'

/**
 * The mark a logged move leaves on its ticket, so a claim that did its round is never read as a claim that did nothing.
 *
 * Why it exists (Wendell, 2026-12-30: "we need to fix this whole ticketing issue at the root"): the three-claim stop
 * counted every claim. Moves are done in rounds, one claim to a move, so a ticket worked as the protocol asks was held
 * on its third move as "released without a result", with its moves on the ledger. Five tickets in two lanes were found
 * that way (record weed-three-claim-stop-counts-finished-rounds-20261230-002).
 *
 * `basis.moveLogged.attempt` is the claim number the last move was logged under. `idleClaims` (recovery.ts) counts the
 * claims since, and that is what the stop reads. `attempts` keeps rising: it is also the claim's fence. The mark is
 * dropped by the first claim after a reset to 0 (claimTicket), so an old number is never read against a new count.
 */
export async function markMoveLogged(db: PrismaClient | Prisma.TransactionClient, ticketId: string, move: string, now = new Date()): Promise<boolean> {
  const mark = JSON.stringify({ move, at: now.toISOString() })
  const changed = await db.$executeRaw`
    UPDATE "work_tickets"
    SET "basis" = jsonb_set("basis", '{moveLogged}', ${mark}::jsonb || jsonb_build_object('attempt', "attempts"))
    WHERE "id" = ${ticketId} AND "attempts" > 0 AND jsonb_typeof("basis") = 'object'`
  return changed > 0
}
