/** Bounded rule inputs for the Surveyor. Historical ticket basis stays in storage. */
import { Prisma, type PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'

export type TicketPill = { id: string; title: string; state: string; lane: string; sourceKey: string;
  basis: { blockedOn?: unknown; waits?: unknown; hold?: unknown; releases?: unknown; contract?: unknown }; result: string | null }

/** A cut or oversized rule input is an unread graph, never evidence that a blocker cleared. */
export async function readTicketPills(db: PrismaClient, scope: 'resting' | 'done', since?: Date): Promise<TicketPill[]> {
  const rows: TicketPill[] = []
  let cursor: { createdAt: Date; id: string } | null = null
  for (;;) {
    const boundary = cursor ? Prisma.sql`AND (created_at, id) > (${cursor.createdAt}, ${cursor.id})` : Prisma.empty
    const state = scope === 'resting'
      ? Prisma.sql`state IN ('ready','held')`
      : Prisma.sql`state = 'done' AND done_at >= ${since ?? new Date(0)}`
    const page = await db.$queryRaw<{id: string; createdAt: Date; pill: TicketPill | null}[]>`
      WITH selected AS (
        SELECT id, title, state, lane, source_key AS "sourceKey", created_at AS "createdAt",
          jsonb_build_object(
            'blockedOn', basis->'blockedOn',
            'waits', CASE WHEN jsonb_typeof(basis->'waits')='object'
              THEN jsonb_build_object('on', basis#>'{waits,on}') ELSE basis->'waits' END,
            'hold', CASE WHEN jsonb_typeof(basis->'hold')='object'
              THEN jsonb_build_object('reason', basis#>'{hold,reason}') ELSE basis->'hold' END,
            'releases', CASE WHEN jsonb_typeof(basis->'releases')='array'
              THEN CASE WHEN jsonb_array_length(basis->'releases')>0 THEN '[true]'::jsonb ELSE '[]'::jsonb END
              ELSE basis->'releases' END,
            'contract', jsonb_build_object('goal', basis#>'{contract,goal}', 'repo', basis#>'{contract,repo}')
          ) AS basis,
          CASE WHEN state='held' THEN result
            WHEN state='done' AND strpos(coalesce(result,''), 'Left over: ')>0 THEN 'Left over: '
            ELSE NULL END AS result
        FROM work_tickets WHERE ${state} AND lane <> ${EXECUTION_LANE} ${boundary}
        ORDER BY created_at, id LIMIT 64
      ), bounded AS (
        SELECT id, "createdAt", to_jsonb(selected) - 'createdAt' AS data FROM selected
      )
      SELECT id, "createdAt", CASE WHEN octet_length(data::text) <= 16384 THEN data ELSE NULL END AS pill
      FROM bounded ORDER BY "createdAt", id`
    if (page.some(row => !row.pill)) throw new Error('ticket rule input exceeds 16 KiB; inspect that ticket by id')
    rows.push(...page.map(row => row.pill!))
    if (rows.length >= 2000) return rows.slice(0, 2000)
    if (page.length < 64) return rows
    cursor = { createdAt: page.at(-1)!.createdAt, id: page.at(-1)!.id }
  }
}
