/**
 * Write one pitched Lens goal, or answer the one already there. Two callers: POST /api/lenses/goals writes a goal he kept
 * (active), and post_ticket's newGoal writes one an agent proposes (draft), which he keeps through that route.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

export const MAX_TITLE = 160
export type PitchedGoal = { domain: string; title: string; source?: string; parentId?: string }
export type PitchResult = { id: string; title: string; domain: string; cadence: string; status: 'created' | 'existing' | 'kept' | 'no-parent' }

// One step smaller than the parent goal: the side quest that merges into the main quest (mm-menu-shape).
const SMALLER: Record<string, string> = { year: 'quarter', quarter: 'month', month: 'week', week: 'week' }

export async function pitchGoal(db: Db, as: { playerId: string; lensId: string; status: 'active' | 'draft' }, g: PitchedGoal): Promise<PitchResult> {
  const { playerId } = as, title = g.title.trim().slice(0, MAX_TITLE)
  let domain = g.domain, cadence = 'year', parentGoalId: string | null = null
  if (typeof g.parentId === 'string' && g.parentId) {
    const parent = await db.lensGoal.findFirst({ where: { id: g.parentId, playerId, status: 'active' }, select: { id: true, domain: true, cadence: true } })
    if (!parent) return { id: '', title, domain, cadence, status: 'no-parent' }
    domain = parent.domain
    cadence = SMALLER[parent.cadence] ?? 'week'
    parentGoalId = parent.id
  }
  const place = { playerId, domain, cadence, parentGoalId }
  const same = await db.lensGoal.findFirst({ where: { ...place, status: { in: ['active', 'draft'] }, title }, orderBy: { status: 'asc' }, select: { id: true, status: true } })
  if (same && (same.status === 'active' || as.status === 'draft')) return { id: same.id, title, domain, cadence, status: 'existing' }
  const keepOrder = (await db.lensGoal.count({ where: { ...place, status: 'active' } })) + 1
  if (same) {
    await db.lensGoal.update({ where: { id: same.id }, data: { status: 'active', keepOrder } })
    return { id: same.id, title, domain, cadence, status: 'kept' }
  }
  const created = await db.lensGoal.create({
    data: { ...place, lensId: as.lensId, title, description: typeof g.source === 'string' ? g.source.slice(0, 500) : null, alignmentType: 'progress', status: as.status, keepOrder },
    select: { id: true },
  })
  return { id: created.id, title, domain, cadence, status: 'created' }
}
