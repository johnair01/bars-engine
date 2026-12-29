/**
 * The goal a new ticket serves: an open one the worker chose, or a new one it proposes with `newGoal`. Wendell, 2026-12-29:
 * "You need to intelligently choose a goal OR propose a new one". A proposal is written as a draft LensGoal of the
 * council's player: tickets can serve it at once, his goal list shows only what he has kept, and the answer names it so
 * the worker can tell him.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { isLensDomainKey, LENS_DOMAINS } from '@/lib/lenses/domains'
import { pitchGoal } from '@/lib/lenses/pitch-goal'
import { checkGoal } from './alignment-gate'

type Db = PrismaClient | Prisma.TransactionClient
export interface ServedGoal { id: string; title: string | null; proposed?: true }
export interface NewGoal { title: string; why: string; under: string; domain: string }

const said = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Read `newGoal` and check it against the store. Writes nothing. */
export async function readNewGoal(db: Db, raw: unknown, goal: unknown, owners: string[]): Promise<{ ok: true; asked: NewGoal | null } | { ok: false; error: string }> {
  const no = (error: string) => ({ ok: false as const, error: `newGoal ${error}. Nothing was written.` })
  if (raw === undefined || raw === null) return { ok: true, asked: null }
  if (said(goal, 200)) return no('and goal cannot both be sent: choose one or propose one')
  if (typeof raw !== 'object' || Array.isArray(raw)) return no('is { title, why, under or domain }')
  const n = raw as Record<string, unknown>
  const asked = { title: said(n.title, 160), why: said(n.why, 400), under: said(n.under, 80).replace(/^goal:/, ''), domain: said(n.domain, 40) }
  if (!asked.title || !asked.why) return no('needs title, the outcome in a sentence, and why no open goal fits')
  if (!owners[0]) return no('has no player to belong to: COUNCIL_MENU_PLAYER_ID is not set here')
  if (asked.under) {
    const above = await checkGoal(db, asked.under, owners.slice(0, 1))
    if (above.status !== 'resolved' || above.goalStatus !== 'active' || !above.goal) return no(`under ${asked.under} is not an active goal`)
    asked.under = above.goal
  } else if (!isLensDomainKey(asked.domain)) return no(`needs under, an active goal id, or domain, one of ${LENS_DOMAINS.map(d => d.key).join(', ')}`)
  return { ok: true, asked }
}

/** Write the proposal as a draft, or answer the goal of that name already there. */
export async function proposeGoal(db: Db, n: NewGoal, by: string, owners: string[]): Promise<ServedGoal> {
  const playerId = owners[0]
  const { ensureYearlyLens } = await import('@/lib/lenses/onboarding-data')
  const lens = await ensureYearlyLens(playerId)
  const g = await pitchGoal(db, { playerId, lensId: lens.id, status: 'draft' }, {
    title: n.title, domain: n.domain, parentId: n.under || undefined, source: `Proposed by ${by || 'an agent'}: ${n.why}`,
  })
  if (!g.id) throw new Error(`the goal above "${n.title}" is no longer active`)
  const held = await checkGoal(db, g.id, owners)
  return { id: g.id, title: g.title, ...(held.goalStatus === 'draft' ? { proposed: true as const } : {}) }
}
