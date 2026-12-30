import { db } from '@/lib/db'
import { eligibleInsight, grantedCards, grantSelect, satchelCard, satchelSelect } from './satchel-insight'

const deny = (status: number) => ({ ok: false as const, status, error: 'Satchel permission unavailable' })
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)

// actor is the signed-in account, never the creatorId asserted by a request.
export async function satchelPermission(actor: string, body: Record<string, unknown>) {
  if (!body || body.scope !== 'satchel-read') return deny(400)
  const { action, recipientId, revision, barId, id } = body
  const includePrivatePhotos = body.includePrivatePhotos === true
  if (action === 'grant' || action === 'preview') {
    const creatorId = actor
    if (!validId(barId) || !validId(recipientId) || recipientId === creatorId ||
        (action === 'grant' && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)))) return deny(400)
    const bar = await db.customBar.findFirst({ where: { id: barId, creatorId, ...eligibleInsight }, select: satchelSelect })
    if (!bar) return deny(409)
    if (!await db.player.findUnique({ where: { id: recipientId }, select: { id: true } })) return deny(404)
    const current = satchelCard(bar).revision
    if (action === 'preview') return { ok: true as const, barId, recipientId, revision: current, includePrivatePhotos }
    if (revision !== current) return deny(409)
    const key = { barId, creatorId, recipientId, revision }
    const row = await db.satchelInsightGrant.upsert({
      where: { barId_creatorId_recipientId_revision: key }, create: { ...key, includePrivatePhotos }, update: {},
      select: { id: true, includePrivatePhotos: true, revokedAt: true, acceptedAt: true },
    })
    // A delayed retry must not undo a revocation.
    return row.revokedAt || row.includePrivatePhotos !== includePrivatePhotos ? deny(409) : { ok: true as const, id: row.id, includePrivatePhotos, accepted: !!row.acceptedAt }
  }
  if (!validId(id)) return deny(400)
  if (action === 'revoke') {
    const where = { id, revokedAt: null, OR: [{ creatorId: actor }, { recipientId: actor }] }
    const r = await db.satchelInsightGrant.updateMany({ where, data: { revokedAt: new Date() } })
    return r.count === 1 ? { ok: true as const } : deny(404)
  }
  if (action !== 'accept') return deny(400)
  const where = { id, includePrivatePhotos, recipientId: actor, revokedAt: null, acceptedAt: null, bar: eligibleInsight }
  const row = await db.satchelInsightGrant.findFirst({ where, select: grantSelect })
  if (!row || row.creatorId === actor || !grantedCards([row]).length) return deny(409)
  const r = await db.satchelInsightGrant.updateMany({ where: { ...where, creatorId: row.creatorId, bar: { ...eligibleInsight, creatorId: row.creatorId }, revision: row.revision }, data: { acceptedAt: new Date() } })
  return r.count === 1 ? { ok: true as const } : deny(409)
}

// Authorize just one image at read time. A copied grant ID or a stale photo URL is insufficient.
export async function grantedPhotoOwner(recipientId: string, assetId: string): Promise<string | null> {
  if (!/^photo-[0-9a-f]{64}$/.test(assetId)) return null
  const grants = await db.satchelInsightGrant.findMany({
    where: {
      recipientId, includePrivatePhotos: true, revokedAt: null, acceptedAt: { not: null },
      bar: { ...eligibleInsight, assets: { some: {
        id: assetId, url: '/api/assets/private-photo?id=' + assetId, type: 'bar_attachment',
      } } },
    },
    select: grantSelect,
  })
  return grants.find(g => grantedCards([g]).some(card => card.media.some(m => m.id === assetId)))?.creatorId ?? null
}
