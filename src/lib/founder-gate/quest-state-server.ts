import 'server-only'

/**
 * The first quest's state on the server: the BetweenPrivate row with key "quest-first-harvest" on the player's homeroom,
 * beside the farm row (farm-store.ts), so no migration is needed. `quest-state.ts` stays pure; this file moves the document.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { asQuest, newQuest, offer, hold, meet, FIRST_HARVEST, type QuestRecord, type QuestResult } from './quest-state'

type Db = Pick<PrismaClient, 'betweenPrivate'>
const KEY = `quest-${FIRST_HARVEST}`
const where = (gardenId: string, playerId: string) => ({ gardenId_playerId_key: { gardenId, playerId, key: KEY } })

export async function loadQuest(db: Db, gardenId: string, playerId: string): Promise<QuestRecord> {
  const row = await db.betweenPrivate.findUnique({ where: where(gardenId, playerId) })
  return row ? asQuest(row.data) : newQuest()
}

export async function saveQuest(db: Db, gardenId: string, playerId: string, q: QuestRecord) {
  const data = q as unknown as Prisma.InputJsonValue
  await db.betweenPrivate.upsert({ where: where(gardenId, playerId), create: { gardenId, playerId, key: KEY, data }, update: { data } })
}

/** Read, change, write. A refused act writes nothing and returns the reason. */
export async function updateQuest(db: Db, gardenId: string, playerId: string, change: (q: QuestRecord) => QuestResult): Promise<QuestResult> {
  const r = change(await loadQuest(db, gardenId, playerId))
  if (r.ok) await saveQuest(db, gardenId, playerId, r.record)
  return r
}

const today = () => new Date().toISOString().slice(0, 10)

/** The same, by player id alone: finds the homeroom first (the door his mark uses). */
export async function updatePlayerQuest(playerId: string, change: (q: QuestRecord) => QuestResult): Promise<QuestResult> {
  const [{ db }, { ensureHome }] = await Promise.all([import('@/lib/db'), import('@/lib/between/store')])
  const { home } = await ensureHome(playerId)
  if (!home) return { ok: false, record: newQuest(), why: 'No homeroom for that player' }
  return updateQuest(db, home.id, playerId, change)
}

export const offerFirstHarvest = (playerId: string, giftRef: string) => updatePlayerQuest(playerId, q => offer(q, { giftRef, on: today() }))
export const takeBasket = (playerId: string) => updatePlayerQuest(playerId, q => hold(q, { on: today() }))
export const meetFirstHarvest = (playerId: string) => updatePlayerQuest(playerId, q => meet(q, { on: today() }))

/** One player's quest by player id alone, for a screen that only reads it. */
export async function loadQuestFor(playerId: string): Promise<QuestRecord> {
  const [{ db }, { ensureHome }] = await Promise.all([import('@/lib/db'), import('@/lib/between/store')])
  const { home } = await ensureHome(playerId)
  return home ? loadQuest(db, home.id, playerId) : newQuest()
}
