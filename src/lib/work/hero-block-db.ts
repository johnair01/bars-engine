/**
 * @file Read a ticket's Hero Block from the store. The handoff comes from the ticket's own `basis.steered`, so any
 * session that reads the ticket later gets the offer the steer answered, or a new one when the graph has changed.
 */
import { Prisma, type PrismaClient, type WorkTicket } from '@prisma/client'
import { blockSnapshot } from '@/lib/board/bottlenecks-db'
import { cleanContract, contractOf } from './contract'
import { EXECUTION_LANE } from './execution-fence'
import { handoffOf, heroBlockFollowup, type HeroBlock, type HeroTicket, type HeroUnresolved } from './hero-block'

type Db = PrismaClient | Prisma.TransactionClient
type Held = Pick<WorkTicket, 'id' | 'title' | 'brief' | 'basis' | 'state' | 'lane' | 'lanes'>

const heroTicket = (t: Held): HeroTicket =>
  ({ id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes, contract: contractOf(t.basis, t.brief ?? '') })

type Projected = Pick<WorkTicket, 'id' | 'title' | 'state' | 'lane' | 'lanes'> & { contract: unknown }

/** Only repo/files affect Hero Block eligibility; read legacy brief only for incomplete scope. */
async function readHeroTickets(db: Db, ids: string[]): Promise<HeroTicket[]> {
  const out: HeroTicket[] = []
  const sorted = [...new Set(ids)].sort()
  for (let start = 0; start < sorted.length; start += 128) {
    const part = sorted.slice(start, start + 128)
    const rows = await db.$queryRaw<Projected[]>(Prisma.sql`
      SELECT id, title, state, lane, lanes,
        jsonb_build_object('repo', basis #> '{contract,repo}', 'files', basis #> '{contract,files}') AS contract
      FROM work_tickets WHERE id IN (${Prisma.join(part)}) AND lane <> ${EXECUTION_LANE} ORDER BY id`)
    for (const row of rows) {
      const { contract: projected, ...fields } = row
      const scope = cleanContract(projected)
      // Same precedence as contractOf: structured non-empty scope wins over legacy brief.
      // Fetch one legacy brief at a time, never a bulk history/brief response.
      if (!scope.repo || !scope.files?.length) {
        const legacy = await db.workTicket.findUnique({ where: { id: row.id }, select: { brief: true } })
        out.push({ ...fields, contract: contractOf({ contract: projected }, legacy?.brief ?? '') })
      } else out.push({ ...fields, contract: scope })
    }
  }
  return out
}

/** Never throws: the steer has already landed, so an unreadable graph is reported beside it and undoes nothing. */
export async function heroBlockFor(db: Db, t: Held): Promise<HeroBlock | { practice: 'hero-block-practice-001'; parentTicketId: string; unresolved: HeroUnresolved[] } | null> {
  const handoff = handoffOf(t.basis)
  if (!handoff) return null
  try {
    const node = `ticket:${t.id}`
    const snap = await blockSnapshot([node], db)
    const ids = [...new Set(snap.edges.flatMap(e => [e.from, e.to]))].filter(n => n.startsWith('ticket:')).map(n => n.slice('ticket:'.length))
    const rows = await readHeroTickets(db, ids)
    return heroBlockFollowup(handoff, { ticket: heroTicket(t), edges: snap.edges, open: snap.open,
      tickets: new Map(rows.map(r => [`ticket:${r.id}`, r])), incomplete: snap.incomplete })
  } catch {
    return { practice: 'hero-block-practice-001', parentTicketId: t.id,
      unresolved: [{ reason: 'graph_unreadable', detail: 'the dependency graph could not be read; the steer itself stands' }] }
  }
}
