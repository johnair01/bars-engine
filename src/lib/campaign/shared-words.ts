/**
 * @file What the people of one campaign share with each other: words one of them chose to share, read by its members only.
 * @description Sharing is its own act. A share holds the exact words the person saw when they pressed Share, so editing the
 * BAR later, or playing on, never sends more. The BAR stays private and carries no campaign mark, so no campaign page that
 * lists BARs by `campaignRef` can show it. A chat-played game's answers live encrypted in the player's own private BAR
 * (id `cult-…`, src/lib/cultivation/chat/native-bar.ts); nothing here reads them or offers that BAR. A share is a ContributionAnnotation keyed by the campaign's id: many campaigns can sit in one
 * instance, and an instance's ref would mix them. Members are whoever `playerCampaignRefs` says they are.
 */
import type { PrismaClient } from '@prisma/client'
import { playerCampaignRefs } from './player-campaigns'

export const SHARE_ACTION = 'member_share'
export const SHARE_MAX = 2000
const LISTED = 50

type Db = Pick<PrismaClient, 'campaign' | 'customBar' | 'contributionAnnotation' | '$transaction'>
export interface SharedWords { id: string; words: string; by: string; mine: boolean; at: string }
export interface OwnBar { id: string; title: string; words: string }

const NOT_IN = 'Only people in this campaign can read or share here.'

/** The campaign's id when this player is in it, else null. The same answer for a hidden campaign as for a missing one. */
async function memberCampaign(db: Db, playerId: string, slug: string): Promise<string | null> {
  if (!playerId || !slug) return null
  const c = await db.campaign.findUnique({ where: { slug }, select: { id: true } })
  return c && (await playerCampaignRefs(playerId, db)).includes(c.id) ? c.id : null
}

/** What members shared, newest first, and the reader's own BARs they could share next. Null for anyone not in the campaign. */
export async function readShared(db: Db, playerId: string, slug: string): Promise<{ shared: SharedWords[]; own: OwnBar[]; max: number } | null> {
  const campaignId = await memberCampaign(db, playerId, slug)
  if (!campaignId) return null
  const [rows, own] = await Promise.all([
    db.contributionAnnotation.findMany({
      where: { campaignRef: campaignId, actionType: SHARE_ACTION, status: 'active' },
      orderBy: { createdAt: 'desc' }, take: LISTED,
      select: { id: true, actionId: true, gmLabel: true, createdById: true, createdAt: true, createdBy: { select: { name: true } } },
    }),
    db.customBar.findMany({
      where: { creatorId: playerId, type: { in: ['bar', 'charge_capture'] }, status: 'active', archivedAt: null, NOT: { id: { startsWith: 'cult-' } } },
      orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, title: true, description: true },
    }),
  ])
  // Deleting or archiving the BAR takes the share down with it.
  const kept = new Set((await db.customBar.findMany({
    where: { id: { in: rows.map((r) => r.actionId) }, archivedAt: null }, select: { id: true },
  })).map((b) => b.id))
  const live = rows.filter((r) => kept.has(r.actionId))
  const out = new Set(live.map((r) => r.actionId))
  return {
    max: SHARE_MAX,
    shared: live.map((r) => ({ id: r.id, words: r.gmLabel, by: r.createdBy.name, mine: r.createdById === playerId, at: r.createdAt.toISOString() })),
    own: own.filter((b) => !out.has(b.id)).map((b) => ({ id: b.id, title: b.title, words: b.description })),
  }
}

/** Share words with the campaign: from one of the player's own BARs, or new words, which are kept as a private BAR first. */
export async function shareWords(db: Db, playerId: string, a: { slug: string; words: string; barId?: string }): Promise<{ id: string } | { error: string }> {
  const words = a.words.trim()
  if (!words) return { error: 'Write what you want to share first.' }
  if (words.length > SHARE_MAX) return { error: `That is ${words.length} characters. The most is ${SHARE_MAX}.` }
  const campaignId = await memberCampaign(db, playerId, a.slug)
  if (!campaignId) return { error: NOT_IN }
  if (a.barId && !(await db.customBar.findFirst({ where: { id: a.barId, creatorId: playerId, archivedAt: null }, select: { id: true } })))
    return { error: 'You can only share your own BAR.' }
  return db.$transaction(async (tx) => {
    let barId = a.barId
    if (!barId) {
      const line = words.split('\n')[0].trim()
      const bar = await tx.customBar.create({
        data: { creatorId: playerId, title: line.length > 60 ? `${line.slice(0, 57)}…` : line, description: words, type: 'bar', reward: 0, visibility: 'private', status: 'active', inputs: '[]' },
        select: { id: true },
      })
      barId = bar.id
      await tx.customBar.update({ where: { id: barId }, data: { rootId: barId } })
    }
    const key = { campaignRef: campaignId, actionType: SHARE_ACTION, actionId: barId }
    return tx.contributionAnnotation.upsert({
      where: { campaignRef_actionType_actionId: key },
      create: { ...key, gmLabel: words, createdById: playerId },
      update: { gmLabel: words, status: 'active' },
      select: { id: true },
    })
  })
}

/** Take a share back. The BAR stays with its owner. Only the person who shared it can. */
export async function unshareWords(db: Db, playerId: string, shareId: string): Promise<{ ok: true } | { error: string }> {
  const gone = await db.contributionAnnotation.deleteMany({ where: { id: shareId, actionType: SHARE_ACTION, createdById: playerId } })
  return gone.count ? { ok: true } : { error: 'You can only take back what you shared.' }
}
