/**
 * @file How a blocker closes. A record that blocks something says what would close it and which ticket does that,
 * on the link itself: `{ to, kind: 'blocks', closes: '...', closedBy: 'ticket:<id>' | 'none-yet' }`.
 * @description A blocks link with neither is often an evidence receipt that holds its target for good. Only a new link
 * is refused; links already in the graph keep standing and may be given `proposed: true` conditions.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { nodeId } from './edges'

type Db = PrismaClient | Prisma.TransactionClient
type Doc = Record<string, unknown>

export interface Closing { to: string; closes: string; closedBy: string; proposed?: true }

const blockLinks = (doc: Doc) => (Array.isArray(doc.links) ? doc.links : [])
  .map(l => (l ?? {}) as Record<string, unknown>).filter(l => l.kind === 'blocks' && typeof l.to === 'string' && !!l.to.trim())

const conditionOf = (l: Record<string, unknown>): Closing | null => {
  const closes = typeof l.closes === 'string' ? l.closes.trim() : ''
  const closedBy = typeof l.closedBy === 'string' ? l.closedBy.trim() : ''
  if (!closes || !(closedBy === 'none-yet' || /^ticket:[a-z0-9]+$/i.test(closedBy))) return null
  return { to: nodeId(String(l.to), 'record'), closes, closedBy, ...(l.proposed === true ? { proposed: true as const } : {}) }
}

/** The closing conditions a record's blocks links carry. */
export const closingOf = (doc: Doc): Closing[] => blockLinks(doc).map(conditionOf).filter((c): c is Closing => !!c)

/** Why a write is refused: it adds a record blocks link with no closing condition. Null when nothing does. */
export async function refuseOpenBlocks(db: Db, writes: { collection: string; docId: string; data: unknown }[]): Promise<string | null> {
  for (const w of writes) {
    if (w.collection !== 'records' || !w.data || typeof w.data !== 'object') continue
    const open = blockLinks(w.data as Doc).filter(l => !conditionOf(l)).map(l => nodeId(String(l.to), 'record'))
    if (!open.length) continue
    const from = nodeId(w.docId, 'record')
    const live = await db.boardEdge.findMany({ where: { board: 'council', fromNode: from, kind: 'blocks', retiredAt: null }, select: { toNode: true } })
    const added = open.filter(to => !live.some(e => e.toNode === to))
    if (added.length) return `records/${w.docId}: a new blocks link to ${added.join(', ')} says how it closes. Add closes (one sentence) and closedBy (ticket:<id>, or none-yet) to the link.`
  }
  return null
}
