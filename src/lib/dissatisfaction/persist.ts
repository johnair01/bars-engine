import type { Prisma, PrismaClient } from '@prisma/client'
import { BAR_TYPE, buildProvenance, cleanDissatisfaction, projectEntry, reportKey, type GridEntry } from './report'

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Files a dissatisfaction report as a CustomBar for an authenticated actor. Idempotent: the stable key is the BAR id, so a resubmit
 * returns the first BAR and writes nothing. Private unless the author consented. Never touches Cred, mint or vibeulon rows.
 */
export async function fileDissatisfactionBar(db: Db, actorId: string, raw: unknown, now: Date = new Date()):
  Promise<{ ok: true; id: string; created: boolean; shared: boolean } | { ok: false; error: string }> {
  if (!actorId) return { ok: false, error: 'Not logged in' }
  const c = cleanDissatisfaction(raw)
  if (!c.ok) return c
  const r = c.report
  const id = reportKey(actorId, r)
  const held = await db.customBar.findUnique({ where: { id }, select: { id: true, creatorId: true, visibility: true } })
  if (held) return held.creatorId === actorId ? { ok: true, id, created: false, shared: held.visibility === 'shared' } : { ok: false, error: 'key belongs to another actor' }
  const prov = buildProvenance(actorId, id, r, now.toISOString())
  const title = r.object.length > 80 ? r.object.slice(0, 77) + '...' : r.object
  await db.customBar.create({
    data: {
      id, creatorId: actorId, title, description: r.wording, type: BAR_TYPE, reward: 0, status: 'active',
      visibility: r.consent ? 'shared' : 'private',
      inputs: JSON.stringify({ emotion_channel: r.channel, intensity: r.intensity, satisfaction: 'dissatisfied', context_note: null }),
      dissatisfaction: r.channel, satisfaction: r.desired, intensity: r.intensity === null ? null : String(r.intensity),
      moveType: r.move, campaignRef: r.campaign,
      strandMetadata: JSON.stringify(prov),
    },
  })
  return { ok: true, id, created: true, shared: r.consent }
}

/** The grid's open dissatisfactions for a viewer: their own (private or shared) and anyone's consented ones. Newest first. */
export async function dissatisfactionGrid(db: Db, viewerId: string | null, limit = 100): Promise<GridEntry[]> {
  const rows = await db.customBar.findMany({
    where: { type: BAR_TYPE, OR: [{ visibility: 'shared' }, ...(viewerId ? [{ creatorId: viewerId }] : [])] },
    orderBy: { createdAt: 'desc' }, take: Math.max(1, Math.min(limit, 200)),
    select: { id: true, type: true, visibility: true, creatorId: true, strandMetadata: true },
  })
  return rows.map(b => projectEntry(b, viewerId)).filter((e): e is GridEntry => e !== null)
}
