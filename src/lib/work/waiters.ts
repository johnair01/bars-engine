import type { PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'
import type { RowDoc, Waiter } from './ticket'

/**
 * @file The tickets that wait on a question (ticket cmyagoc5v0aif2jy8r8zzxcir, 2026-12-30). A hold names its question in
 * `basis.waits.on`, and his answer reached only the ticket the question named as its carrier. A question that named none
 * filed a new ticket, and the ones that had waited for the answer stayed held with nothing to say it had come.
 */
type Stored = { id: string; state: string; on: unknown; carried: unknown }

const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Every ticket that waits on anything or already carries an answer, read once for a whole sweep. */
export async function readWaiters(db: PrismaClient): Promise<Stored[]> {
  return db.$queryRaw<Stored[]>`
    SELECT "id", "state", "basis"#>'{waits,on}' AS "on", "basis"->'carried' AS "carried" FROM "work_tickets"
    WHERE "lane" <> ${EXECUTION_LANE} AND (jsonb_typeof("basis"#>'{waits,on}') = 'array' OR jsonb_typeof("basis"->'carried') = 'array')
    ORDER BY "created_at" ASC`
}

/** The row with the tickets that wait on it. A `waiters` field someone posted on the row is never read. */
export function withWaiters(row: RowDoc | null, docId: string, stored: Stored[]): RowDoc | null {
  const node = `row:${docId}`
  const waiters: Waiter[] = stored.map(t => ({
    id: t.id,
    open: ['ready', 'held', 'claimed'].includes(t.state) && texts(t.on).includes(node),
    keys: (Array.isArray(t.carried) ? t.carried : []).map(c => (c as { key?: unknown } | null)?.key).filter((k): k is string => typeof k === 'string'),
  })).filter(w => w.open || w.keys.some(k => k.split('/').pop()?.split('@')[0] === docId))
  return row || waiters.length ? { ...(row ?? {}), waiters } : null
}
