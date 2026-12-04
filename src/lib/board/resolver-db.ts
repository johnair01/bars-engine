/**
 * @file Read a resolver snapshot from the store. Reads only: this file calls `findMany` and `readAnswers`, never a
 * create, update, upsert, delete or raw query, and a test hands it a database that throws on any other method.
 */
import { createHash } from 'node:crypto'

import { db as defaultDb } from '@/lib/db'
import { nodeId } from './edges'
import { readAnswers } from './mcp-reads'
import { POLICY_V1, type ResolverPolicy } from './resolver-policy'
import { resolveNext, type Resolution, type SnapEdge, type SnapNode, type Snapshot, type SnapTicket } from './resolver'

const BOARD = 'council'

/** The part of the store a snapshot needs; narrower than PrismaClient so a test double cannot be asked to write. */
export interface ReadDb {
  boardEdge: { findMany(args: unknown): Promise<{ fromNode: string; toNode: string; kind: string; source: string; createdAt: Date; retiredAt: Date | null }[]> }
  workTicket: { findMany(args: unknown): Promise<{ id: string; state: string; lane: string }[]> }
}

/** Walk the dependency edges into `node` out to the policy's bounds and read the states of what they reach. */
export async function loadSnapshot(node: string, asOf: string, policy: ResolverPolicy = POLICY_V1, db: ReadDb = defaultDb as unknown as ReadDb,
                                    answers: typeof readAnswers = readAnswers): Promise<Snapshot> {
  const start = nodeId(node)
  const edges = new Map<string, SnapEdge>()
  const seen = new Set<string>([start])
  let ring = [start]
  for (let d = 0; d < policy.maxDepth && ring.length && seen.size <= policy.maxNodes; d++) {
    const rows = await db.boardEdge.findMany({ where: { board: BOARD, toNode: { in: ring }, kind: 'blocks' }, orderBy: [{ fromNode: 'asc' }, { toNode: 'asc' }], take: 1000 })
    const next: string[] = []
    for (const r of rows) {
      edges.set(`${r.fromNode}|${r.toNode}`, { from: r.fromNode, to: r.toNode, kind: 'blocks', source: r.source, at: r.createdAt.toISOString(), retired: !!r.retiredAt })
      if (!seen.has(r.fromNode)) { seen.add(r.fromNode); next.push(r.fromNode) }
    }
    ring = next
  }
  const ids = [...seen].sort()
  // Tickets that answer a row in the tree count as its existing ticket, so no worker posts a second one.
  const answered = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'answers', toNode: { in: ids }, retiredAt: null }, take: 1000 })
  const ticketIds = [...new Set([...ids.filter(n => n.startsWith('ticket:')).map(n => n.slice(7)), ...answered.map(a => a.fromNode.replace(/^ticket:/, ''))])]
  const tickets = ticketIds.length ? await db.workTicket.findMany({ where: { id: { in: ticketIds } }, select: { id: true, state: true, lane: true } }) : []
  const rowIds = ids.filter(n => n.startsWith('row:')).map(n => n.slice(4))
  const reads = rowIds.length ? await answers(rowIds) : []
  const nodes: SnapNode[] = []
  for (const n of ids) {
    if (n.startsWith('row:')) {
      const a = reads.find(r => r.id === n.slice(4))
      nodes.push({ id: n, state: a?.state === 'answered' ? 'done' : a?.state === 'open' ? 'open' : 'unknown' })
    } else if (n.startsWith('ticket:')) {
      const t = tickets.find(x => x.id === n.slice(7))
      nodes.push({ id: n, state: !t ? 'unknown' : ['ready', 'claimed', 'held'].includes(t.state) ? 'open' : t.state === 'done' ? 'done' : 'unknown' })
    } else nodes.push({ id: n, state: 'unknown' }) // a record or pull request: the store cannot say
  }
  const snapTickets: SnapTicket[] = []
  for (const a of answered) {
    const t = tickets.find(x => x.id === a.fromNode.replace(/^ticket:/, ''))
    if (t) snapTickets.push({ id: t.id, state: t.state, lane: t.lane, node: a.toNode })
  }
  for (const t of tickets) if (ids.includes(`ticket:${t.id}`)) snapTickets.push({ id: t.id, state: t.state, lane: t.lane, node: `ticket:${t.id}` })
  return { asOf, nodes, edges: [...edges.values()], tickets: snapTickets }
}

/** A short digest of a snapshot, so two clients can see that they resolved the same one. */
export function snapshotDigest(s: Snapshot): string {
  const norm = { asOf: s.asOf, nodes: [...s.nodes].sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...s.edges].sort((a, b) => `${a.from}|${a.to}`.localeCompare(`${b.from}|${b.to}`)),
    tickets: [...s.tickets].sort((a, b) => a.id.localeCompare(b.id)) }
  return createHash('sha256').update(JSON.stringify(norm)).digest('hex').slice(0, 16)
}

export async function nextMove(node: string, asOf: string, db?: ReadDb, answers?: typeof readAnswers): Promise<Resolution & { snapshot: string }> {
  const snap = await loadSnapshot(node, asOf, POLICY_V1, db, answers)
  return { ...resolveNext(snap, { node }), snapshot: snapshotDigest(snap) }
}
