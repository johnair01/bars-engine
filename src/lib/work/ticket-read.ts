/**
 * @file Bounded reads of many work tickets at once (ticket cmyae6pgx09qy2jy8h8r0ae7x).
 * @description A ticket's `basis` keeps its whole move and worker history, so a read of every open ticket's basis grew
 * past Prisma's 5 MB response limit: whats_next failed on 2026-12-30 with 7.06 MB (P6009), the day after graph_doctor
 * failed the same way and was fixed by its own copy of this reader (doctor.ts readResting, bars #1692). This is that
 * fix made shared: it reads only the named JSON paths a caller needs, never the history, in keyset pages so no one
 * response carries more than one page. A read of many tickets goes through here, and
 * src/lib/work/__tests__/ticket-read-guard.test.ts refuses a new one that reads whole `basis` instead.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'

/** Rows per response. Small enough that a page of the largest results still stays far under 5 MB. */
export const PAGE = 128
/** Ids per `IN` list when reading by id. */
export const ID_CHUNK = 500

type Db = Pick<PrismaClient, '$queryRaw'>

/** What callers rank and filter on: never the history. `holdReason` and `contract` are the stored JSON, unparsed. */
export interface OpenTicket {
  id: string
  title: string
  state: string
  lane: string
  result: string | null
  createdAt: Date
  /** `basis.hold.reason`, as stored. */
  holdReason: unknown
  /** `{ goal, repo }` from `basis.contract`, ready for cleanContract. */
  contract: unknown
}

/** Tickets in these states, oldest first, outside the execution lane, up to `max`. */
export async function readOpenTickets(db: Db, opts: { states: string[]; max: number }): Promise<OpenTicket[]> {
  const out: OpenTicket[] = []
  if (!opts.states.length) return out
  while (out.length < opts.max) {
    const last = out.at(-1)
    const limit = Math.min(PAGE, opts.max - out.length)
    const page = await db.$queryRaw<OpenTicket[]>(Prisma.sql`
      SELECT id, title, state, lane, result, created_at AS "createdAt", basis #> '{hold,reason}' AS "holdReason",
        jsonb_build_object('goal', basis #> '{contract,goal}', 'repo', basis #> '{contract,repo}') AS contract
      FROM work_tickets WHERE state IN (${Prisma.join(opts.states)}) AND lane <> ${EXECUTION_LANE}
      ${last ? Prisma.sql`AND (created_at, id) > (${last.createdAt}, ${last.id})` : Prisma.empty}
      ORDER BY created_at, id LIMIT ${limit}`)
    out.push(...page)
    if (page.length < limit) break
  }
  return out
}

/** `basis.contract.goal` of each ticket named, by id; a ticket with none is left out. */
export async function readGoals(db: Db, ids: string[]): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>()
  const unique = [...new Set(ids)]
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    const rows = await db.$queryRaw<{ id: string; goal: unknown }[]>(Prisma.sql`
      SELECT id, basis #> '{contract,goal}' AS goal FROM work_tickets WHERE id IN (${Prisma.join(unique.slice(i, i + ID_CHUNK))})`)
    for (const r of rows) if (r.goal !== null && r.goal !== undefined) out.set(r.id, r.goal)
  }
  return out
}
