/**
 * @file The tool in a chat's hand. Work is done by tools, so a chat that is working holds one: a claimed ticket.
 * @description Wendell, 2026-12-26 (record tools-equipped-by-default-ruling-001): "it's ungrammatical to set them down
 * except in exit cases (no energy, next move is needed, no available plots)". Two meta-tools live here:
 *
 *   putDown   work_release asks this first. A release names one of the three exits, or it is refused with all three.
 *   equipFor  loop_status asks this for a chat with no claim: what it last held, how it was put down, and the next plot.
 *
 * Design choices, open to change: a chat's own work is what it claimed in the last 24 hours; the next plot is linked to
 * that work directly, or through a record that names at most eight tickets; a plot put down stays down until what it
 * waited on is finished. `no-energy` is never checked, so no chat can be trapped holding work it cannot finish.
 */
import type { PrismaClient } from '@prisma/client'

export const EXITS = ['no-energy', 'next-move', 'no-plots'] as const
export type Exit = (typeof EXITS)[number]
export const EXIT_HELP = 'A tool is put down in one of three cases, sent as `exit`: '
  + '"no-energy" (a usage limit, or he said stop; say which in `reason`), '
  + '"next-move" (the next move is not yours; name what it waits on in `waitsOn`), or '
  + '"no-plots" (no ready ticket is left beside this work). Otherwise do the move next_move names. Finished work closes with work_finish.'

const DAY = 86_400_000
const MAX_SIBLINGS = 8
export type Plot = { ticketId: string; title: string; why: string }
type Held = { ticketId: string; lane: string; status: string; claimedAt: Date; exit: string | null }

const idOf = (node: string) => node.slice('ticket:'.length)
const isTicket = (node: string) => node.startsWith('ticket:')

/** What this chat claimed lately, newest first, one entry per ticket. */
async function heldBy(db: PrismaClient, actor: string, now: Date): Promise<Held[]> {
  const claims = await db.workLoopClaim.findMany({ where: { actor, claimedAt: { gte: new Date(now.getTime() - DAY) } },
    orderBy: { claimedAt: 'desc' }, take: 30, select: { id: true, ticketId: true, lane: true, status: true, claimedAt: true } })
  if (!claims.length) return []
  const receipts = await db.workLoopReceipt.findMany({ where: { claimId: { in: claims.map(c => c.id) }, kind: 'release' }, select: { claimId: true, evidence: true } })
  const exits = new Map(receipts.map(r => [r.claimId, (r.evidence as { exit?: string } | null)?.exit ?? null]))
  const seen = new Set<string>()
  return claims.filter(c => !seen.has(c.ticketId) && seen.add(c.ticketId)).map(c => ({ ...c, exit: exits.get(c.id) ?? null }))
}

/** The ready plot beside this chat's own work, or null. `holding` is the ticket in its hand, which is never offered. */
export async function nextPlot(db: PrismaClient, actor: string, holding?: string, now = new Date()): Promise<Plot | null> {
  const held = await heldBy(db, actor, now)
  if (!held.length) return null
  const live = { board: 'council', retiredAt: null }
  const nodes = held.map(h => `ticket:${h.ticketId}`)
  const near = await db.boardEdge.findMany({ where: { ...live, OR: [{ fromNode: { in: nodes } }, { toNode: { in: nodes } }] },
    orderBy: { createdAt: 'asc' }, take: 500, select: { fromNode: true, toNode: true, kind: true } })
  const records = [...new Set(near.flatMap(e => [e.fromNode, e.toNode]).filter(n => n.startsWith('record:')))]
  const far = records.length ? await db.boardEdge.findMany({ where: { ...live, OR: [{ fromNode: { in: records } }, { toNode: { in: records } }] },
    orderBy: { createdAt: 'asc' }, take: 2000, select: { fromNode: true, toNode: true } }) : []
  const byRecord = new Map<string, Set<string>>()
  for (const e of far) for (const [r, t] of [[e.fromNode, e.toNode], [e.toNode, e.fromNode]])
    if (r.startsWith('record:') && isTicket(t)) (byRecord.get(r) ?? byRecord.set(r, new Set()).get(r)!).add(t)

  // In order: a tool that was dropped (the lease ran out), then what is linked to the newest work, then the oldest.
  const order = new Map<string, string>()
  const offer = (node: string, why: string) => { if (!order.has(node)) order.set(node, why) }
  for (const h of held) if (h.status !== 'released' && h.status !== 'completed') offer(`ticket:${h.ticketId}`, 'You were holding it and the claim ran out.')
  for (const h of held) {
    const node = `ticket:${h.ticketId}`
    for (const e of near) if (e.fromNode === node || e.toNode === node) {
      const other = e.fromNode === node ? e.toNode : e.fromNode
      if (isTicket(other)) offer(other, `It is linked to ${h.ticketId}, which you worked.`)
    }
    for (const [record, tickets] of byRecord) if (tickets.has(node) && tickets.size <= MAX_SIBLINGS)
      for (const t of tickets) if (t !== node) offer(t, `${record} names it beside ${h.ticketId}, which you worked.`)
  }
  for (const h of held) if (h.status === 'released') offer(`ticket:${h.ticketId}`, 'You put it down, and what it waited on is finished.')
  if (holding) order.delete(`ticket:${holding}`)
  if (!order.size) return null

  const ids = [...order.keys()]
  const lanes = [...new Set(held.map(h => h.lane))]
  const [tickets, blocks] = await Promise.all([
    db.workTicket.findMany({ where: { id: { in: ids.map(idOf) }, state: 'ready', claimedBy: null, lane: { in: lanes } }, select: { id: true, title: true } }),
    db.boardEdge.findMany({ where: { ...live, kind: 'blocks', toNode: { in: ids } }, select: { fromNode: true, toNode: true } }),
  ])
  const gates = [...new Set(blocks.map(b => b.fromNode).filter(isTicket))]
  const done = new Set((gates.length ? await db.workTicket.findMany({ where: { id: { in: gates.map(idOf) }, state: 'done' }, select: { id: true } }) : []).map(t => `ticket:${t.id}`))
  const waiting = new Set(blocks.filter(b => !done.has(b.fromNode)).map(b => b.toNode))
  const gated = new Set(blocks.map(b => b.toNode))
  const putDown = new Set(held.filter(h => h.status === 'released').map(h => `ticket:${h.ticketId}`))
  const titles = new Map(tickets.map(t => [`ticket:${t.id}`, t.title]))
  for (const [node, why] of order)
    if (titles.has(node) && !waiting.has(node) && (!putDown.has(node) || gated.has(node))) return { ticketId: idOf(node), title: titles.get(node)!, why }
  return null
}

/** For a chat with no claim: what it last held, how it let go, and the plot to pick up. Null when it held nothing lately. */
export async function equipFor(db: PrismaClient, actor: string, now = new Date()) {
  const [last] = await heldBy(db, actor, now)
  if (!last) return null
  const how = last.status === 'completed' ? 'finished' : last.status === 'released' ? 'put down' : 'dropped'
  const next = await nextPlot(db, actor, undefined, now)
  return { last: { ticketId: last.ticketId, how, exit: last.exit },
    next: next && { ...next, call: { tool: 'work_begin', args: { ticketId: next.ticketId, by: actor } } } }
}

/** May this claim be released with this exit? Refusals say how to do it right. */
export async function putDown(db: PrismaClient, args: { exit: unknown; reason: unknown; waits: string[]; claimId: string }): Promise<{ ok: true; exit: Exit } | { ok: false; error: string }> {
  const no = (why: string) => ({ ok: false as const, error: `work_release: ${why} ${EXIT_HELP}` })
  if (!(EXITS as readonly unknown[]).includes(args.exit)) return no('no exit was named, so the tool stays in your hand.')
  const exit = args.exit as Exit
  if (exit === 'no-energy' && !(typeof args.reason === 'string' && args.reason.trim())) return no('"no-energy" needs a `reason`.')
  if (exit === 'next-move' && !args.waits.length) return no('"next-move" needs `waitsOn`.')
  if (exit === 'no-plots') {
    const claim = await db.workLoopClaim.findUnique({ where: { id: args.claimId }, select: { actor: true, ticketId: true } })
    const plot = claim ? await nextPlot(db, claim.actor, claim.ticketId) : null
    if (plot) return no(`there is a plot: ${plot.ticketId}, "${plot.title}". ${plot.why} To move to it, release with exit "next-move" and what this ticket waits on, then work_begin.`)
  }
  return { ok: true, exit }
}
