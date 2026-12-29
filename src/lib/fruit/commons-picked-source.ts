import type { PrismaClient } from '@prisma/client'
import { loadContext } from '@/lib/board/context-reconcile-db'
import { frameOf, type MoveRecord } from '@/lib/board/move-rules'
import { COMMONS_SEED_ID, readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { replay } from '@/lib/cultivation/contract'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'
import { readOwnedSavedSoil } from '@/lib/between/farm-store'
import { farmHarvestKey } from './receipts'

type Refusal = { ok: false; reason: string }
const refuse = (reason: string): Refusal => ({ ok: false, reason })
const bare = (v: string) => v.replace(/^(record|campaign|ticket):/, '')

/**
 * A Commons carry is owned, planted and privately cultivated before a separate
 * legal picked Show Up can witness its material. Refined EA or a coin is not a pick.
 * This gate is called only from the native log_move receiver.
 */
export async function verifyCommonsPickedSource(db: PrismaClient, input: {
  sourceBarId: string; actorPlayerId: string | null; ticketId: string
  record: MoveRecord; ledger: MoveRecord[]
}): Promise<{ ok: true; ownerPlayerId: string } | Refusal> {
  const { sourceBarId, actorPlayerId, ticketId, record, ledger } = input
  const ordinary = ordinarySourceId('bar-native-' + sourceBarId) === sourceBarId
  if ((!COMMONS_SEED_ID.test(sourceBarId) && !ordinary) || !actorPlayerId)
    return refuse('A signed-in source owner is required.')
  if (record.move !== 'showUp' || record.reached !== 'picked' || !record.shows?.length)
    return refuse('A legal picked Show Up is required.')
  const frame = frameOf(record)
  const own = ledger.filter(move => frameOf(move) === frame)
  const wake = own.find(move => move.move === 'wakeUp' && move.cites?.includes('bar:' + sourceBarId))
  const opened = own.filter(move => move.move === 'openUp').at(-1)
  if (frame !== 'bar:' + sourceBarId || !wake || !opened?.plot?.campaign)
    return refuse('The existing ticket must have a seed-bound frame and its campaign plot; no new frame is invented at harvest.')
  let held: Awaited<ReturnType<typeof readNativeRound>>
  try { held = await readNativeRound(db, actorPlayerId, ordinary ? 'bar-native-' + sourceBarId : sourceBarId, 1) }
  catch { return refuse('The owner-private carried seed could not be verified.') }
  if (!held || held.id !== sourceBarId || held.payload.sourceSeedId !== sourceBarId || !held.payload.campaignId)
    return refuse('The same owned seed must be planted natively.')
  const cultivated = replay(sourceBarId, held.payload.events)
  if (!cultivated.ok || cultivated.session.derived.phase !== 'refined')
    return refuse('Complete the native cultivation before the separate picked Show Up.')
  if (ordinary) {
    const plot = held.payload.sourcePlot
    const soil = await readOwnedSavedSoil(db, actorPlayerId)
    const picks = soil?.farm.harvests.filter(h => h.fromBarId === sourceBarId && h.id &&
      h.sourcePlot?.slot === plot?.slot && h.sourcePlot?.plantedAt === plot?.plantedAt) ?? []
    if (!plot || soil?.homeId !== plot.homeId || picks.length !== 1 || soil.farm.slots[String(plot.slot)]?.plant?.barId === sourceBarId)
      return refuse('Pick the actual ripe plant from its bound Homestead plot before witnessing Show Up.')
    if (await db.fruitReceipt.findUnique({ where: { sourceKind_sourceKey: { sourceKind: 'between-farm-pick', sourceKey: farmHarvestKey(plot.homeId, actorPlayerId, picks[0].id!) } } }))
      return refuse('This harvest already has a farm receipt; reconcile its custody rather than issue a duplicate.')
  }
  const ticket = await db.workTicket.findUnique({ where: { id: ticketId }, select: { id: true, basis: true, brief: true } })
  if (!ticket) return refuse('The named work ticket does not exist.')
  const { collective } = await loadContext(db, ticket, { asOf: new Date().toISOString(), owners: [actorPlayerId] })
  if (collective.status !== 'resolved' || collective.native?.status !== 'resolved' || !collective.native.id)
    return refuse('This ticket has no uniquely resolved native campaign.')
  const campaign = await db.campaign.findUnique({ where: { id: collective.native.id }, select: { id: true, slug: true, instance: { select: { campaignRef: true, slug: true } } } })
  if (!campaign) return refuse('The ticket campaign no longer exists.')
  const refs = new Set([campaign.id, campaign.slug, collective.campaign].filter((s): s is string => !!s))
  const canonical = campaign.instance.campaignRef ?? campaign.instance.slug
  if (canonical !== held.payload.campaignId)
    return refuse('The native seed and the ticket have different campaign plots.')
  const openPlot = bare(opened.plot.campaign)
  if (!refs.has(openPlot) && openPlot !== canonical && openPlot !== ticketId)
    return refuse('The Open Up on this seed frame names a different plot.')
  return { ok: true, ownerPlayerId: actorPlayerId }
}
