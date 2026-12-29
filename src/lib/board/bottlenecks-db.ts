/**
 * @file Read the dependency snapshot bottlenecks.ts works from: every live `blocks` edge, the dependencies milestones
 * declare in their bodies, and whether each node still needs work. Read only.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { db as defaultDb } from '@/lib/db'
import { isPrivateDoc } from '@/lib/graph/subgraph'
import { projectDepends, recordOpen, type BlockEdge, type DependsIssue } from './bottlenecks'
import type { OpenState } from './edges'
import { gatePassed } from './gates-due'
import { deliveryOf, readPulls, type Pull, type ReadPulls } from './pr-state'
import { readAnswers } from './mcp-reads'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
export const MAX_BLOCKS = 5000
export const MAX_SOURCES = 400
export const MAX_ROWS_READ = 300

export interface BlockSnapshot {
  edges: BlockEdge[]
  issues: DependsIssue[]
  open: (node: string) => OpenState
  titles: Map<string, string>
  /** The readable records the snapshot read, by node. */
  docs: Map<string, Record<string, unknown>>
  /** Tickets the queue calls done whose pull request is not known to have merged: finished is not delivered. */
  undelivered: string[]
  /** The pull requests of the done tickets above and of the delivered ones, as GitHub answered them. */
  pulls: (Pull & { tickets: string[] })[]
  /** What was cut or withheld. An empty list means the snapshot is whole. */
  incomplete: string[]
}

const local = (n: string) => n.slice(n.indexOf(':') + 1)
const ofType = (nodes: Iterable<string>, type: string) => [...new Set(nodes)].filter(n => n.startsWith(`${type}:`)).map(local).sort()

/** The latest body of each record, in one query however many there are. */
export async function recordDocs(db: Db, ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  if (!ids.length) return new Map()
  const saves = await db.$queryRaw<{ doc_id: string; data: Record<string, unknown> | null }[]>`
    SELECT DISTINCT ON (doc_id) doc_id, data FROM board_saves
    WHERE board = ${BOARD} AND collection = 'records' AND doc_id IN (${Prisma.join(ids)})
    ORDER BY doc_id, received_at DESC, id DESC`
  return new Map(saves.map(s => [`record:${s.doc_id}`, s.data ?? {}]))
}

/**
 * The snapshot around some seed nodes. The seeds and every node a `blocks` edge touches name their campaigns through
 * `serves` edges; the records serving those campaigns are the siblings a milestone number is looked up among.
 */
export async function blockSnapshot(seeds: string[], db: Db = defaultDb, read: ReadPulls = readPulls): Promise<BlockSnapshot> {
  const incomplete: string[] = []
  const stored = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'blocks', retiredAt: null }, select: { fromNode: true, toNode: true, source: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: MAX_BLOCKS + 1 })
  if (stored.length > MAX_BLOCKS) incomplete.push(`only the first ${MAX_BLOCKS} blocks edges were read`)
  const edges = new Map<string, BlockEdge>()
  for (const e of stored.slice(0, MAX_BLOCKS)) edges.set(`${e.fromNode}|${e.toNode}`, { from: e.fromNode, to: e.toNode,
    source: e.source === 'body.depends' || e.source === 'body.dependsOn' ? e.source : 'edge' })

  const touched = [...seeds, ...[...edges.values()].flatMap(e => [e.from, e.to])].filter(n => n.startsWith('record:'))
  const serves = touched.length
    ? await db.boardEdge.findMany({ where: { board: BOARD, kind: 'serves', retiredAt: null, fromNode: { in: [...new Set(touched)] }, toNode: { startsWith: 'record:' } }, select: { toNode: true } })
    : []
  const campaigns = [...new Set(serves.map(s => s.toNode))]
  const members = campaigns.length
    ? await db.boardEdge.findMany({ where: { board: BOARD, kind: 'serves', retiredAt: null, toNode: { in: campaigns }, fromNode: { startsWith: 'record:' } }, select: { fromNode: true, toNode: true } })
    : []
  const campaignsOf = new Map<string, string[]>()
  for (const m of members) (campaignsOf.get(m.fromNode) ?? campaignsOf.set(m.fromNode, []).get(m.fromNode)!).push(m.toNode)
  const sourceIds = [...campaignsOf.keys()].sort()
  if (sourceIds.length > MAX_SOURCES) incomplete.push(`only ${MAX_SOURCES} of ${sourceIds.length} campaign records were read for declared dependencies`)
  const docs = await recordDocs(db, sourceIds.slice(0, MAX_SOURCES).map(local))
  const readable = [...docs].filter(([, d]) => !isPrivateDoc(d))
  if (readable.length < docs.size) incomplete.push(`${docs.size - readable.length} private records were left out of the declared dependencies`)
  const declared = projectDepends(readable.map(([node, doc]) => ({ node, campaigns: campaignsOf.get(node) ?? [], doc })))
  for (const e of declared.edges) if (!edges.has(`${e.from}|${e.to}`)) edges.set(`${e.from}|${e.to}`, e)

  const nodes = new Set([...seeds, ...[...edges.values()].flatMap(e => [e.from, e.to])])
  const missing = ofType(nodes, 'record').filter(id => !docs.has(`record:${id}`))
  const rowIds = ofType(nodes, 'row')
  if (rowIds.length > MAX_ROWS_READ) incomplete.push(`only ${MAX_ROWS_READ} of ${rowIds.length} rows had their answers read`)
  const ticketIds = ofType(nodes, 'ticket')
  const [more, answers, tickets] = await Promise.all([
    recordDocs(db, missing),
    rowIds.length ? readAnswers(rowIds.slice(0, MAX_ROWS_READ)) : [],
    ticketIds.length ? db.workTicket.findMany({ where: { id: { in: ticketIds } }, select: { id: true, state: true, title: true } }) : [],
  ])
  const doneIds = tickets.filter(t => t.state === 'done').map(t => `ticket:${t.id}`)
  const built = doneIds.length
    ? await db.boardEdge.findMany({ where: { board: BOARD, kind: 'built_by', retiredAt: null, fromNode: { in: doneIds }, toNode: { startsWith: 'pr:' } }, select: { fromNode: true, toNode: true } })
    : []
  const answered = built.length ? await read([...new Set(built.map(b => b.toNode))].sort()) : []
  const pulls = answered.map(p => ({ ...p, tickets: [...new Set(built.filter(b => b.toNode === p.node).map(b => b.fromNode))].sort() }))
  const delivery = new Map([...new Set(built.map(b => b.fromNode))].map(t => [t, deliveryOf(pulls.filter(p => p.tickets.includes(t)))]))
  const undelivered = [...delivery].filter(([, d]) => d !== 'delivered').map(([t]) => t).sort()

  const state = new Map<string, OpenState>(), titles = new Map<string, string>()
  for (const [node, d] of [...docs, ...more]) {
    state.set(node, gatePassed(d) ? false : recordOpen(d.status))
    if (typeof d.title === 'string' && !isPrivateDoc(d)) titles.set(node, d.title.replace(/\s+/g, ' ').slice(0, 120))
  }
  for (const a of answers) state.set(`row:${a.id}`, a.state === 'answered' ? false : a.state === 'open' ? true : null)
  for (const t of tickets) {
    const node = `ticket:${t.id}`
    titles.set(node, t.title)
    const d = delivery.get(node)
    state.set(node, t.state !== 'done' ? true : d === 'blocked' ? true : d === 'unknown' ? null : false)
  }
  return { edges: [...edges.values()], issues: declared.issues, open: n => state.get(n) ?? null, titles, undelivered, pulls, incomplete, docs: new Map([...docs, ...more].filter(([, d]) => !isPrivateDoc(d))) }
}
