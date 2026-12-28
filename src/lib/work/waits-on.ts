/**
 * @file A ticket that rests because it waits on something says what it waits on, as a stored `blocks` link from that node
 * to the ticket, so `frontier` can rank the blocker (ticket cmy0da6uk0ocg9o99wwcb9riy). Before this, workers wrote the
 * blocker in prose in `result` or the hold reason, where nothing could rank it.
 * @description A hold takes one of two forms: `waitsOn` (the nodes it waits on) or `holdReason` (why it rests without
 * waiting on anything). A failed ticket takes `waitsOn`, or `waitsOn: "nothing"`. Nothing here reads prose: a node is
 * linked only when the caller names it and it exists.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { WAITS_SOURCE, writeEdges } from '@/lib/board/edges-write'
import { edgesOfRecord, edgesOfRow } from '@/lib/board/edges'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
export { WAITS_SOURCE }
export const MAX_WAITS = 5

/** Why a ticket may rest without waiting on anything. */
export const HOLD_REASONS = ['owner-choice', 'no-worker', 'retry-limit', 'run-failed'] as const
export type HoldReason = (typeof HOLD_REASONS)[number]

export const WAITS_HELP =
  'Name what it waits on in `waitsOn`: ticket:<id>, record:<id>, row:<id> or goal:<id> (up to 5). If the blocker has no '
  + 'node yet, make one first: post a record with post_board_docs carrying links [{"to": "ticket:<this ticket>", '
  + '"kind": "blocks"}], then name it in `waitsOn`.'
export const NEEDS_HOLD_CAUSE =
  `a hold needs waitsOn or holdReason. ${WAITS_HELP} If it is not waiting on anything, send holdReason: ${HOLD_REASONS.join(', ')}.`
export const NEEDS_FAIL_CAUSE =
  `a failed ticket needs waitsOn: the nodes it waits on, or "nothing" if it did not fail for want of something. ${WAITS_HELP}`

const NODE = /^(ticket|record|row|goal):(\S{1,200})$/

async function exists(db: Db, type: string, id: string): Promise<string | null> {
  if (type === 'ticket') return (await db.workTicket.findUnique({ where: { id }, select: { id: true } })) ? `ticket:${id}` : null
  if (type === 'goal') {
    const g = await db.lensGoal.findFirst({ where: { OR: [{ id }, { stableKey: id }] }, select: { id: true } })
    return g ? `goal:${g.id}` : null
  }
  const collection = type === 'record' ? 'records' : 'rows'
  const doc = await db.boardDocHead.findFirst({ where: { board: BOARD, collection, docId: id }, select: { docId: true } })
  return doc ? `${type}:${id}` : null
}

/** Read `waitsOn` (one node or a list) into nodes that exist, or the one error that says what to fix. */
export async function resolveWaits(db: Db, ticketId: string, raw: unknown): Promise<{ nodes: string[] } | { error: string }> {
  const list = (Array.isArray(raw) ? raw : raw === undefined || raw === null || raw === '' ? [] : [raw])
  if (list.length > MAX_WAITS) return { error: `waitsOn takes up to ${MAX_WAITS} nodes` }
  const nodes: string[] = []
  for (const item of list) {
    const m = typeof item === 'string' ? item.trim().match(NODE) : null
    if (!m) return { error: `waitsOn: ${JSON.stringify(item)} is not a node. ${WAITS_HELP}` }
    if (m[1] === 'ticket' && m[2] === ticketId) return { error: 'waitsOn: a ticket cannot wait on itself' }
    const node = await exists(db, m[1], m[2])
    if (!node) return { error: `waitsOn: ${item} is not in the store. ${WAITS_HELP}` }
    nodes.push(node)
  }
  return { nodes: [...new Set(nodes)] }
}

export interface HoldCause { nodes: string[]; reason: HoldReason | null }

/** Why a ticket is being held. `fallback` is the reason a caller who says nothing is taken to have (his own drag). */
export async function holdCause(db: Db, ticketId: string, body: { waitsOn?: unknown; holdReason?: unknown }, fallback: HoldReason | null = null): Promise<HoldCause | { error: string }> {
  const w = await resolveWaits(db, ticketId, body.waitsOn)
  if ('error' in w) return w
  const given = typeof body.holdReason === 'string' && body.holdReason.trim() ? body.holdReason.trim() : null
  if (given && !(HOLD_REASONS as readonly string[]).includes(given)) return { error: `holdReason must be one of ${HOLD_REASONS.join(', ')}` }
  const reason = (given as HoldReason | null) ?? (w.nodes.length ? null : fallback)
  if (!w.nodes.length && !reason) return { error: NEEDS_HOLD_CAUSE }
  return { nodes: w.nodes, reason }
}

/** Why a ticket failed: the nodes it waits on, or none when the caller says "nothing". Saying neither is refused. */
export async function failCause(db: Db, ticketId: string, raw: unknown): Promise<{ nodes: string[] } | { error: string }> {
  if (raw === 'nothing') return { nodes: [] }
  if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && !raw.length)) return { error: NEEDS_FAIL_CAUSE }
  return resolveWaits(db, ticketId, raw)
}

/** Store one `blocks` link from each node to the ticket. A closed blocker stops counting in `frontier`; it lifts no hold. */
export async function linkBlockers(db: Db, ticketId: string, nodes: string[]) {
  if (nodes.length) await writeEdges(db, nodes.map(from => ({ from, to: `ticket:${ticketId}`, kind: 'blocks' as const })), WAITS_SOURCE)
}

/** An explicit re-hold replaces this ticket's own wait set, never another writer's dependency.
 * Call in the same transaction as the ticket basis update. Retire rather than delete so a
 * later hold may revive the edge. A row/record can also name the same pair after a hold
 * first wrote it; the shared edge's source remains the first writer, so check that claim too.
 */
export async function replaceHoldBlockers(db: Db, ticketId: string, nodes: string[], now = new Date()) {
  await linkBlockers(db, ticketId, nodes)
  const toNode = `ticket:${ticketId}`
  const scope = { board: BOARD, toNode, kind: 'blocks', source: WAITS_SOURCE, retiredAt: null }
  const stale = await db.boardEdge.findMany({
    where: { ...scope, ...(nodes.length ? { fromNode: { notIn: nodes } } : {}) },
    select: { id: true, fromNode: true },
  })
  const retire: string[] = []
  for (const edge of stale) {
    const match = /^(record|row):(.+)$/.exec(edge.fromNode)
    if (match) {
      const collection = match[1] === 'record' ? 'records' : 'rows'
      const latest = await db.boardSave.findFirst({
        where: { board: BOARD, collection, docId: match[2] },
        orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
        select: { data: true },
      })
      const data = latest?.data
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const declared = (collection === 'records' ? edgesOfRecord : edgesOfRow)(match[2], data as Record<string, unknown>)
        if (declared.some(e => e.kind === 'blocks' && e.to === toNode)) continue
      }
    }
    retire.push(edge.id)
  }
  if (retire.length) await db.boardEdge.updateMany({
    where: { ...scope, id: { in: retire } },
    data: { retiredAt: now },
  })
}
