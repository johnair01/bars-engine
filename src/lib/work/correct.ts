import type { Prisma, PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Correct the result line of a ticket already done, keeping the line it replaces. Found 2026-12-04: a done ticket's
 * result is written once, by `done` or `close`, and no move rewrites it (`close` answers "The ticket is already done",
 * `done` answers 409 "not claimed"), so a store kept reading a count the work had outgrown. The replaced line is
 * appended to `basis.corrections` with who replaced it and when, the way `retry` keeps the failure it replaces.
 * Council or the board owner signs it; the route checks the caller.
 */
export async function correctTicket(db: Db, id: string, result: string, by: string, now = new Date()) {
  if (!result.trim()) return { ok: false as const, status: 400, error: 'correct needs a result: the line that replaces the old one' }
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.lane === EXECUTION_LANE) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.state !== 'done') return { ok: false as const, status: 409, error: `The ticket is ${t.state}, not done; correct rewrites the result of a done ticket` }
  if (t.result === result) return { ok: true as const, ticket: t }
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const corrections = Array.isArray(basis.corrections) ? (basis.corrections as unknown[]) : []
  const past = [...corrections, { result: t.result ?? null, at: now.toISOString(), by }]
  const ticket = await db.workTicket.update({ where: { id }, data: {
    result, basis: { ...basis, corrections: past } as Prisma.InputJsonValue } })
  return { ok: true as const, ticket }
}
