/**
 * @file Read a ticket's Hero Block from the store. The handoff comes from the ticket's own `basis.steered`, so any
 * session that reads the ticket later gets the offer the steer answered, or a new one when the graph has changed.
 */
import type { Prisma, PrismaClient, WorkTicket } from '@prisma/client'
import { blockSnapshot } from '@/lib/board/bottlenecks-db'
import { contractOf } from './contract'
import { EXECUTION_LANE } from './execution-fence'
import { handoffOf, heroBlockFollowup, type HeroBlock, type HeroTicket, type HeroUnresolved } from './hero-block'

type Db = PrismaClient | Prisma.TransactionClient
type Held = Pick<WorkTicket, 'id' | 'title' | 'brief' | 'basis' | 'state' | 'lane' | 'lanes'>

const heroTicket = (t: Held): HeroTicket =>
  ({ id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes, contract: contractOf(t.basis, t.brief ?? '') })

/** Never throws: the steer has already landed, so an unreadable graph is reported beside it and undoes nothing. */
export async function heroBlockFor(db: Db, t: Held): Promise<HeroBlock | { practice: 'hero-block-practice-001'; parentTicketId: string; unresolved: HeroUnresolved[] } | null> {
  const handoff = handoffOf(t.basis)
  if (!handoff) return null
  try {
    const node = `ticket:${t.id}`
    const snap = await blockSnapshot([node], db)
    const ids = [...new Set(snap.edges.flatMap(e => [e.from, e.to]))].filter(n => n.startsWith('ticket:')).map(n => n.slice('ticket:'.length))
    const rows = ids.length ? await db.workTicket.findMany({ where: { id: { in: ids }, lane: { not: EXECUTION_LANE } } }) : []
    return heroBlockFollowup(handoff, { ticket: heroTicket(t), edges: snap.edges, open: snap.open,
      tickets: new Map(rows.map(r => [`ticket:${r.id}`, heroTicket(r)])), incomplete: snap.incomplete })
  } catch {
    return { practice: 'hero-block-practice-001', parentTicketId: t.id,
      unresolved: [{ reason: 'graph_unreadable', detail: 'the dependency graph could not be read; the steer itself stands' }] }
  }
}
