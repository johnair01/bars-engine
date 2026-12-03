/**
 * post_ticket: a work ticket from a ruling Wendell gave in chat or a thread, not on a board row (brief
 * records/board-push-and-chat-tickets). It is the same WorkTicket an answered row writes, with basis.basis = 'chat' and the
 * ruling, source and time kept on it. A second ticket with the same ruling, source and title is refused.
 */
import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { checkRouteRequest, type RouteRecord } from './lanes'
import { pushTicket, routeOf } from './queue'

type Db = PrismaClient | Prisma.TransactionClient
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function postChatTicket(db: Db, a: Record<string, unknown>):
  Promise<{ ok: true; id: string; lane: string; state: string; lanes: string[]; route: RouteRecord | null } | { ok: false; error: string }> {
  const title = clip(a.title, 200), brief = clip(a.brief, 20000), ruling = clip(a.ruling, 4000)
  const source = clip(a.source, 300), by = clip(a.by, 120)
  if (!title) return { ok: false, error: 'post_ticket needs title' }
  if (!brief) return { ok: false, error: 'post_ticket needs brief: what the worker does, written as a `then` line is' }
  if (!ruling) return { ok: false, error: 'post_ticket needs ruling: his words, quoted exactly. A ticket with no ruling is refused.' }
  if (!source) return { ok: false, error: 'post_ticket needs source: the thread or chat and the message id where he said it' }
  const at = clip(a.at, 40) || new Date().toISOString()
  if (Number.isNaN(Date.parse(at))) return { ok: false, error: 'at is not a time: use an ISO 8601 time' }
  const req = checkRouteRequest({ lanes: a.lanes, laneMode: a.laneMode, kind: a.kind }, title, brief)
  if (!req.ok) return { ok: false, error: req.error }
  const digest = createHash('sha256').update([ruling, source, title].join('\n')).digest('hex').slice(0, 24)
  const r = await pushTicket(db, {
    sourceKey: `chat/${digest}`, title, brief,
    basis: { rows: [], answer: ruling, label: 'chat ruling', steer: '', savedAt: at,
      basis: 'chat', ruling, source, at, ...(by ? { by } : {}) } as never,
    lanes: req.lanes, laneMode: req.mode, kind: req.kindSource === 'explicit' ? req.kind : undefined,
  })
  if (!r.created) return { ok: false, error: `duplicate: this ruling, source and title already made ticket ${r.ticket.id}` }
  return { ok: true, id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state, lanes: r.ticket.lanes, route: routeOf(r.ticket) }
}
