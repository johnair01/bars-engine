import type { Prisma, PrismaClient } from '@prisma/client'
import { normalizeAgentName } from '@/lib/mcp/agent-name'
import { LANES } from './lanes'
import { readGrownLines, type GrownLine } from './lines'
import { LOOP_MOVES } from './loop-rules'

/**
 * The named worker who plays a move (ticket cmy4q44rf0uhq9o992ehxvk5b, record named-worker-compost-regent-001).
 *
 * Every move names three parties: the worker answers for it, the lane carried it, the summoner called him. One name is
 * one worker, so calling a name again brings the same worker back. The claim's lock is separate and stays random per
 * chat. Nothing here is a second store: the worker is his Player row, his claims carry that id, and who summoned him is
 * on each claim's begin receipt.
 */
type Db = PrismaClient | Prisma.TransactionClient

export interface WorkerRef { id: string; name: string }
export interface Signature { worker: WorkerRef; lane: string; summoner: string; claimId: string }

const NAME = /^\p{L}[\p{L} .'’-]{1,39}$/u

/** A worker's name as he is known, or why it cannot be one. A chat's name ("claude/thread") and a lane's are neither. */
export function workerName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (!NAME.test(name)) return { ok: false, error: 'worker is a name of 2 to 40 letters, such as Tiller; the name of a chat goes in by' }
  if ((LANES as readonly string[]).includes(normalizeAgentName(name))) return { ok: false, error: `${name} is a lane; a worker has a name of his own` }
  return { ok: true, name: titled(name) }
}

/** Player rows keep an agent's name in lower case; people read it with capitals. */
export const titled = (name: string) => name.replace(/(^|[\s-])(\p{L})/gu, (_, gap: string, c: string) => gap + c.toUpperCase())

export const workerHref = (name: string) => `/board/workers/${encodeURIComponent(normalizeAgentName(name))}`

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const text = (v: unknown): string => typeof v === 'string' ? v : ''

/** What a begin receipt says about who came and who called him; null for a claim with no named worker. */
export function calledBy(evidence: unknown): { worker: WorkerRef; summoner: string } | null {
  const e = obj(evidence), w = obj(e.worker)
  return text(w.id) && text(w.name) ? { worker: { id: text(w.id), name: text(w.name) }, summoner: text(e.summoner) } : null
}

/**
 * Who a logged move is signed by: the worker holding this ticket now, when he is the one logging it. A move logged under
 * any other name is not put in his name.
 */
export async function signatureFor(db: Db, ticketId: string, playerId: string, now: Date): Promise<Signature | null> {
  const claim = await db.workLoopClaim.findFirst({
    where: { ticketId, playerId, status: 'active', leaseUntil: { gt: now } },
    orderBy: { claimedAt: 'desc' }, select: { id: true, lane: true },
  })
  if (!claim) return null
  const begin = await db.workLoopReceipt.findFirst({ where: { claimId: claim.id, kind: 'begin' }, select: { evidence: true } })
  const called = calledBy(begin?.evidence)
  return called ? { ...called, lane: claim.lane, claimId: claim.id } : null
}

export interface Made { title: string; href: string }

/** Things a move handed over, from its evidence: `made: [{ title, href }]`, a page here or an https link. */
export function madeOf(evidence: unknown): Made[] {
  const made = obj(evidence).made
  return (Array.isArray(made) ? made : []).map(obj)
    .map(m => ({ title: text(m.title).trim().slice(0, 160), href: text(m.href).trim() }))
    .filter(m => m.title && /^(\/(?![/\\])|https:\/\/)/.test(m.href)).slice(0, 10)
}

export interface WorkerVisit {
  claimId: string; ticketId: string; title: string; lane: string; summoner: string; at: Date
  moves: { move: string; summary: string; made: Made[]; record: string | null }[]
}
export interface WorkerCard { worker: WorkerRef; namedBy: string; lines: GrownLine[]; visits: WorkerVisit[] }

/** One worker's earlier work, newest visit first, read from his claims. Null when no worker has that name. */
export async function readWorkerCard(db: Db, rawName: string): Promise<WorkerCard | null> {
  const player = await db.player.findUnique({
    where: { contactType_contactValue: { contactType: 'agent', contactValue: normalizeAgentName(rawName) } }, select: { id: true, name: true },
  })
  if (!player) return null
  const claims = await db.workLoopClaim.findMany({
    where: { playerId: player.id }, orderBy: { claimedAt: 'desc' }, take: 50,
    select: { id: true, ticketId: true, lane: true, claimedAt: true },
  })
  if (!claims.length) return null
  const claimIds = claims.map(c => c.id), ticketIds = [...new Set(claims.map(c => c.ticketId))]
  const [tickets, moves, begins, first, heads, lines] = await Promise.all([
    db.workTicket.findMany({ where: { id: { in: ticketIds } }, select: { id: true, title: true } }),
    db.workLoopMove.findMany({ where: { claimId: { in: claimIds }, status: 'done' }, orderBy: { ordinal: 'asc' },
      select: { claimId: true, move: true, summary: true, evidence: true } }),
    db.workLoopReceipt.findMany({ where: { claimId: { in: claimIds }, kind: 'begin' }, select: { claimId: true, evidence: true } }),
    db.workLoopClaim.findFirst({ where: { playerId: player.id }, orderBy: { claimedAt: 'asc' }, select: { id: true } }),
    db.boardDocHead.findMany({
      where: { board: 'council', collection: 'records', OR: ticketIds.map(id => ({ docId: { startsWith: `move-${id.toLowerCase()}-` } })) },
      select: { docId: true, saveId: true }, take: 500,
    }),
    readGrownLines(db, player.id),
  ])
  const saves = heads.length ? await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } }) : []
  const provenance = new Map(saves.map(s => [s.id, obj(obj(s.data).provenance)]))
  const signed = heads.map(h => ({ docId: h.docId, p: provenance.get(h.saveId) ?? {} })).filter(r => obj(r.p.worker).id === player.id)
  const called = new Map(begins.map(b => [b.claimId, calledBy(b.evidence)]))
  // The first claim may be older than the 50 shown, and who gave the name is on it.
  const firstCall = first && called.has(first.id) ? called.get(first.id)
    : first ? calledBy((await db.workLoopReceipt.findFirst({ where: { claimId: first.id, kind: 'begin' }, select: { evidence: true } }))?.evidence) : null
  const title = new Map(tickets.map(t => [t.id, t.title]))
  return {
    worker: { id: player.id, name: titled(player.name) },
    namedBy: firstCall?.summoner ?? '',
    lines,
    visits: claims.map(c => ({
      claimId: c.id, ticketId: c.ticketId, title: title.get(c.ticketId) ?? 'A ticket that is gone', lane: c.lane,
      summoner: called.get(c.id)?.summoner ?? '', at: c.claimedAt,
      moves: moves.filter(m => m.claimId === c.id).map(m => ({
        move: LOOP_MOVES.find(x => x === m.move) ?? m.move, summary: m.summary ?? '', made: madeOf(m.evidence),
        record: signed.find(r => r.p.claimId === c.id && r.p.move === m.move)?.docId ?? null,
      })),
    })),
  }
}

/** Every named worker, the last called first. A claim with no worker keeps a `chat-` id and is not one. */
export async function listWorkers(db: Db): Promise<{ name: string; visits: number; last: Date }[]> {
  const rows = await db.workLoopClaim.groupBy({
    by: ['playerId'], where: { NOT: { playerId: { startsWith: 'chat-' } } }, _count: { _all: true }, _max: { claimedAt: true },
  })
  const players = await db.player.findMany({ where: { id: { in: rows.map(r => r.playerId) } }, select: { id: true, name: true } })
  const name = new Map(players.map(p => [p.id, titled(p.name)]))
  return rows.filter(r => name.has(r.playerId) && r._max.claimedAt)
    .map(r => ({ name: name.get(r.playerId)!, visits: r._count._all, last: r._max.claimedAt! }))
    .sort((a, b) => b.last.getTime() - a.last.getTime())
}
