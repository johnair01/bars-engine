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

/**
 * Every ticket the `where` matches, oldest first, as pages of at most `page` rows, each with only the `fields` asked for.
 * `fields` is a SELECT list over work_tickets, such as basis paths (`basis -> 'carried' AS carried`); `id` and
 * `createdAt` are always read, for the keyset. A caller keeps what it needs from each page and lets the rest go, so the
 * whole table can be walked while no response carries more than one page. It stops only at `max`, when given.
 */
export async function* ticketPages<T extends { id: string; createdAt: Date }>(db: Db,
  opts: { where: Prisma.Sql; fields: Prisma.Sql; page?: number; max?: number }): AsyncGenerator<T[]> {
  const size = Math.max(1, Math.min(opts.page ?? PAGE, 500))
  let read = 0
  let last: T | undefined
  while (read < (opts.max ?? Infinity)) {
    const limit = Math.min(size, (opts.max ?? Infinity) - read)
    const rows = await db.$queryRaw<T[]>(Prisma.sql`
      SELECT id, created_at AS "createdAt", ${opts.fields} FROM work_tickets WHERE (${opts.where})
      ${last ? Prisma.sql`AND (created_at, id) > (${last.createdAt}, ${last.id})` : Prisma.empty}
      ORDER BY created_at, id LIMIT ${limit}`)
    if (rows.length) yield rows
    read += rows.length
    last = rows.at(-1)
    if (rows.length < limit) return
  }
}

/** Every page of a ticketPages walk, as one list. */
export async function allTicketPages<T extends { id: string; createdAt: Date }>(pages: AsyncGenerator<T[]>): Promise<T[]> {
  const out: T[] = []
  for await (const p of pages) out.push(...p)
  return out
}

/** Tickets in these states, oldest first, outside the execution lane, up to `max`. */
export async function readOpenTickets(db: Db, opts: { states: string[]; max: number }): Promise<OpenTicket[]> {
  if (!opts.states.length) return []
  return allTicketPages(ticketPages<OpenTicket>(db, { max: opts.max,
    where: Prisma.sql`state IN (${Prisma.join(opts.states)}) AND lane <> ${EXECUTION_LANE}`,
    fields: Prisma.sql`title, state, lane, result, basis #> '{hold,reason}' AS "holdReason",
      jsonb_build_object('goal', basis #> '{contract,goal}', 'repo', basis #> '{contract,repo}') AS contract` }))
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
