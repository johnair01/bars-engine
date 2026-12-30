/**
 * @file The one check a ticket's alignment passes before it is written, shared by post_ticket and amend_ticket (ticket
 * cmxmh95f600mz1lobqt9q9mmy; ruling lensgoal-admission-remediation-author-ruling-001: a refused goal answers with real
 * options, a suggestion and its reason). The worker chooses. Wendell, 2026-12-29: "You need to intelligently choose a goal
 * OR propose a new one".
 * @description A goal is checked by resolveGoal, the same resolver a claim reads with, so what is admitted here resolves
 * there. A parent or campaign is checked by the store that holds it. Reads only.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { CLOSED_GOALS, resolveGoal, type PersonalAlignment } from '@/lib/board/context-reconcile'
import { goalOwners, isCampaignNode, place } from '@/lib/board/context-reconcile-db'
import { nodeId } from '@/lib/board/edges'

type Db = PrismaClient | Prisma.TransactionClient

export interface GoalOption { goal: string; title: string; path: string[]; cadence: string; fit: 'direct' | 'indirect' | 'none'; why: string }
export interface GoalRemedy { options: GoalOption[]; suggested: string | null; note: string }

const MAX_OPTIONS = 12
const COMMON = new Set(['that', 'this', 'with', 'from', 'into', 'when', 'have', 'what', 'they', 'them', 'every', 'without', 'ticket', 'goal', 'work'])
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(w => !COMMON.has(w)))
const shared = (a: Set<string>, b: Set<string>) => [...a].filter(w => b.has(w))

/** The open goals a ticket could serve, each with its name and parent path, ranked by the words it shares with the work. */
export async function goalOptions(db: Db, about: string, owners = goalOwners()): Promise<GoalRemedy> {
  const goals = owners.length ? await db.lensGoal.findMany({
    where: { playerId: { in: owners }, status: { notIn: CLOSED_GOALS } },
    select: { id: true, title: true, cadence: true, status: true, parentGoalId: true }, orderBy: { id: 'asc' }, take: 300,
  }) : []
  const byId = new Map(goals.map(g => [g.id, g])), work = words(about)
  const ranked = goals.filter(g => g.status === 'active' || g.status === 'draft').map(g => {
    const path: string[] = [], seen = new Set([g.id])
    for (let p = g.parentGoalId; p && !seen.has(p) && byId.has(p); p = byId.get(p)!.parentGoalId) { seen.add(p); path.push(byId.get(p)!.title) }
    const own = shared(words(g.title), work), above = shared(words(path.join(' ')), work)
    const fit: GoalOption['fit'] = own.length ? 'direct' : above.length ? 'indirect' : 'none'
    const why = (g.status === 'draft' ? 'proposed, not yet kept by him; ' : '') + (own.length ? `its title shares ${own.join(', ')} with this work`
      : above.length ? `a goal above it shares ${above.join(', ')} with this work` : 'no shared words with this work')
    return { score: own.length * 10 + above.length, option: { goal: g.id, title: g.title, path, cadence: g.cadence, fit, why } }
  }).sort((a, b) => b.score - a.score || a.option.goal.localeCompare(b.option.goal))
  // One shared word is a coincidence and a tie is not a pick, so neither is suggested.
  const top = ranked[0], clear = !!top && top.score >= 20 && top.score > (ranked[1]?.score ?? 0)
  return {
    options: ranked.slice(0, MAX_OPTIONS).map(r => r.option), suggested: clear ? top.option.goal : null,
    note: !owners.length ? 'No goal can be checked: neither COUNCIL_MENU_PLAYER_ID nor BOARD_OWNER_PLAYER_ID is set here.'
      : `${clear ? `Suggested: ${top.option.goal} (${top.option.title}), because ${top.option.why}.` : 'No goal is a clear fit, so none is suggested.'}`
        + ' Nothing was written. Choose the goal this work best serves and send post_ticket again with it. If none fits, propose one with newGoal: { title, why, under or domain }. Either way tell him which goal it is and why.',
  }
}

/** The declared goal, resolved against lens_goals. */
export async function checkGoal(db: Db, declared: string, owners = goalOwners()): Promise<PersonalAlignment> {
  const key = declared.trim().replace(/^goal:/, '')
  const rows = key ? await db.lensGoal.findMany({
    where: { OR: [{ id: key }, { stableKey: key }] }, take: 3,
    select: { id: true, stableKey: true, playerId: true, title: true, cadence: true, status: true, supersededById: true },
  }) : []
  return resolveGoal(declared, rows, owners)
}

/** The refusal line for a goal that did not resolve, with the named options in it for a client that shows only text. */
export function goalRefusal(p: PersonalAlignment, r: GoalRemedy): string {
  const list = r.options.map(o => `${o.goal} "${o.title}"${o.path.length ? ` (under ${o.path.join(' > ')})` : ''}`).join('; ')
  return `goal ${p.declared ?? '(none)'} is ${p.status}: ${p.reason}. ${r.note}${list ? ` Open goals: ${list}.` : ''}`
}

/** A parent or campaign as the typed node the store holds, or why it may not be bound to this ticket. */
export async function checkAncestor(db: Db, ticketId: string, kind: 'parent' | 'campaign', raw: string): Promise<{ ok: true; node: string } | { ok: false; error: string }> {
  const self = `ticket:${ticketId}`, no = (error: string) => ({ ok: false as const, error })
  let node = nodeId(raw.replace(/^(campaign|quest):/, ''), kind === 'campaign' ? 'record' : 'ticket')
  let at = await place(db, node)
  // A bare parent id may name a record; a typed one is taken at its word.
  if (kind === 'parent' && at.state === 'unplaced' && !raw.includes(':')) {
    const record = nodeId(raw, 'record'), there = await place(db, record)
    if (there.state !== 'unplaced') { node = record; at = there }
  }
  if (node === self) return no(`a ticket cannot be its own ${kind}`)
  if (at.state === 'unplaced') return no(`${kind} ${raw} is not a ${kind === 'campaign' ? 'record' : 'ticket or record'} the store holds`)
  if (at.state === 'unauthorized') return no(`${kind} ${raw} is private, so a ticket may not be bound to it`)
  if (kind === 'campaign' && !isCampaignNode(node, at)) return no(`${raw} is a record but not a campaign`)
  const seen = new Set([node])
  for (let ring = [node]; ring.length;) {
    if (seen.size > 200) return no(`the ancestry above ${raw} is longer than one read follows`)
    const up = await db.boardEdge.findMany({ where: { board: 'council', fromNode: { in: ring }, kind: { in: ['parent', 'serves'] }, retiredAt: null }, select: { toNode: true } })
    if (up.some(e => e.toNode === self)) return no(`${raw} already sits under this ticket, so it cannot be its ${kind}`)
    ring = [...new Set(up.map(e => e.toNode))].filter(n => !seen.has(n))
    ring.forEach(n => seen.add(n))
  }
  return { ok: true, node }
}
