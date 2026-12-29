import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { listAttachableCampaigns } from '@/actions/campaign-attach'
import { COMMONS_SEED_ID, COMMONS_SEED_QUEST, ownedCommonsSeedId } from '@/lib/cultivation/chat/native-bar'
import { playReadStored, playSayStored, recordPlayReading } from '@/lib/cultivation/chat/store'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers })
const error = (message: string, status: number) => json({ ok: false, error: message }, status)

async function ownerSeed(playerId: string, seedId: unknown) {
  if (typeof seedId !== 'string' || !COMMONS_SEED_ID.test(seedId) || seedId !== ownedCommonsSeedId(playerId)) return null
  const row = await db.customBar.findUnique({ where: { id: seedId }, select: {
    id: true, title: true, description: true, creatorId: true, type: true, status: true,
    visibility: true, questSource: true, archivedAt: true,
  } })
  if (!row || row.creatorId !== playerId || row.visibility !== 'private' || row.archivedAt !== null || row.questSource !== COMMONS_SEED_QUEST) return null
  if (!(row.type === 'bar_seed' && row.status === 'seed') && !(row.type === 'bar' && row.status === 'active')) return null
  return { id: row.id, title: row.title, description: row.description, status: row.type === 'bar_seed' ? 'seed' : 'planted' }
}

const campaignsFor = async () => (await listAttachableCampaigns()).map(c => ({ id: c.ref, label: c.name }))

// Do not relay the private encrypted replay or the raw event history across the Commons bridge.
function projection(a: PlayAnswer) {
  const r = a.recorded
  const { recorded: _, ...play } = a
  return {
    ...play,
    // A carried seed is always read by the same BAR id. Another seed enters via inventory.
    moves: play.moves.filter(m => m.id !== 'new_bar'),
    ...(r ? { recorded: {
      sourceSeedId: r.sourceSeedId, campaignId: r.campaignId, goalId: r.goalId,
      beforeConfirmed: !!r.before, afterConfirmed: !!r.after,
      settlementStatus: r.settlement?.status,
    } } : {}),
  }
}

export async function GET(req: Request) {
  const player = await getCurrentPlayer()
  if (!player) return error('Sign in required', 401)
  const seed = await ownerSeed(player.id, new URL(req.url).searchParams.get('seedId'))
  if (!seed) return error('Quest seed not found', 404)
  try {
    return json({ ok: true, seed, campaigns: await campaignsFor(), play: projection(await playReadStored(db, player.id, seed.id)) })
  } catch { return error('Private cultivation is unavailable', 503) }
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  try { if (origin && new URL(origin).origin !== new URL(req.url).origin) return error('Cross-site cultivation', 403) }
  catch { return error('Cross-site cultivation', 403) }
  const player = await getCurrentPlayer()
  if (!player) return error('Sign in required', 401)
  const b = await req.json().catch(() => null)
  if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.digest !== 'string' || b.digest.length !== 64)
    return error('A seed and the current state digest are required', 400)
  const seed = await ownerSeed(player.id, b.seedId)
  if (!seed) return error('Quest seed not found', 404)
  try {
    const campaigns = await campaignsFor()
    let play: PlayAnswer
    if (b.action === 'say' && typeof b.say === 'string' && b.say.length <= 4000) {
      if (b.campaignId !== undefined && (typeof b.campaignId !== 'string' || !campaigns.some(c => c.id === b.campaignId)))
        return error('Choose an available campaign plot', 422)
      if (b.goalId !== undefined && typeof b.goalId !== 'string') return error('Invalid goal', 400)
      play = await playSayStored(db, player.id, seed.id, b.say, b.digest, {
        by: 'commons-account', sourceSeedId: seed.id, goalId: b.goalId, campaignId: b.campaignId,
      })
    } else if (b.action === 'reading' && (b.when === 'before' || b.when === 'after')) {
      play = await recordPlayReading(db, player.id, seed.id, b.digest, b.when, b.reading)
    } else return error('Unsupported cultivation action', 400)
    return json({ ok: true, seed: await ownerSeed(player.id, seed.id), campaigns, play: projection(play) })
  } catch { return error('Private cultivation is unavailable', 503) }
}
