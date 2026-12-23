import 'server-only'

/**
 * The common pot on the server. One BetweenPrivate row per carried harvest, key "pot-first-harvest" on the player's
 * homeroom, so no migration is needed and two players carrying at once never write the same row. The pot is every
 * row with that key. The public reading drops the player: only the crop's family and form and the day leave here.
 */
import type { Prisma } from '@prisma/client'
import { updatePlayerFarm } from '@/lib/between/farm-store'
import type { Farm } from '@/lib/between/farm'
import { asPotItem, carry, giftSlot, viewPot, POT_KEY, type PotItem, type PotView } from './pot'
import { loadQuest, saveQuest, takeBasket } from './quest-state-server'
import { meet } from './quest-state'

const today = () => new Date().toISOString().slice(0, 10)

export async function readPot(limit = 200): Promise<PotView> {
  const { db } = await import('@/lib/db')
  const rows = await db.betweenPrivate.findMany({ where: { key: POT_KEY }, orderBy: { updatedAt: 'desc' }, take: Math.min(Math.max(limit, 1), 500) })
  return viewPot(rows.map(r => asPotItem(r.data)).filter((i): i is PotItem => i !== null))
}

/** The player's tap on the basket. The state record refuses it unless the quest is offered. */
export const takeFirstBasket = takeBasket

/**
 * The player's tap on the pot. Safe to repeat: the pot row is written first, then the farm, then the quest, and each
 * step skips what an earlier tap already did. A tap that failed part-way finishes on the next, and a harvest never
 * lands in the pot twice or is lost between the farm and the pot.
 */
export async function carryToPot(playerId: string): Promise<{ ok: boolean; why?: string; pot?: PotView }> {
  const [{ db }, { ensureHome }] = await Promise.all([import('@/lib/db'), import('@/lib/between/store')])
  const { home } = await ensureHome(playerId)
  if (!home) return { ok: false, why: 'No homeroom for that player' }
  const quest = await loadQuest(db, home.id, playerId)
  const day = today()
  const where = { gardenId_playerId_key: { gardenId: home.id, playerId, key: POT_KEY } }
  const have = await db.betweenPrivate.findUnique({ where })

  if (!have) {
    let seen: Farm | null = null
    await updatePlayerFarm(playerId, f => { seen = f; return null })
    if (!seen) return { ok: false, why: 'No farm for that player' }
    const r = carry(seen, quest, day)
    if (!r.ok || !r.item) return { ok: false, why: r.why }
    await db.betweenPrivate.create({ data: { gardenId: home.id, playerId, key: POT_KEY, data: r.item as unknown as Prisma.InputJsonValue } })
  }
  // The harvest is in the pot. Take the crop off the farm if it is still there, then finish the quest.
  if (quest.state === 'held') {
    await updatePlayerFarm(playerId, f => (giftSlot(f, quest.giftRef) >= 0 ? carry(f, quest, day).farm : null))
    const m = meet(quest, { on: day })
    if (m.ok) await saveQuest(db, home.id, playerId, m.record)
  }
  return { ok: true, pot: await readPot() }
}
