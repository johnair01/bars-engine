import type { Prisma, PrismaClient } from '@prisma/client'
import { newFarm, type Farm } from './farm'

/**
 * The server-side store of one player's farm (hole H-farm-store): the BetweenPrivate row with key "farm" on the player's
 * homeroom. The farm route reads and writes it for the player's own acts; the game master's mark writes it through
 * `updatePlayerFarm` for a gift. Both go through here, so there is one reading of the row and one way to write it.
 * `farm.ts` stays pure; this file holds only the document move, and a test hands it a small db.
 */
type Db = Pick<PrismaClient, 'betweenPrivate'>
const KEY = 'farm'
const where = (gardenId: string, playerId: string) => ({ gardenId_playerId_key: { gardenId, playerId, key: KEY } })

/** Read whatever the row holds into a well-formed farm; a missing or malformed row is a new farm. */
export function asFarm(raw: unknown): Farm {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...newFarm(), ...(raw as Partial<Farm>) } : newFarm()
}

export async function readFarmSave(db: Db, gardenId: string, playerId: string) {
  const row = await db.betweenPrivate.findUnique({ where: where(gardenId, playerId) })
  return { gardenId, playerId, farm: asFarm(row?.data), revision: row?.updatedAt ?? null, raw: row?.data }
}
export async function loadFarm(db: Db, gardenId: string, playerId: string): Promise<Farm> {
  return (await readFarmSave(db, gardenId, playerId)).farm
}

/** One mutation fence shared by ordinary soil actions, gifts and source-preserving cultivation. */
export async function writeFarmSave(db: Db, observed: Awaited<ReturnType<typeof readFarmSave>>, farm: Farm) {
  const data = farm as unknown as Prisma.InputJsonValue
  const { gardenId, playerId, revision, raw } = observed
  const key = KEY
  const result = revision === null
    ? await db.betweenPrivate.createMany({ data: [{ gardenId, playerId, key, data }], skipDuplicates: true })
    : await db.betweenPrivate.updateMany({
      where: { gardenId, playerId, key, updatedAt: revision, data: { equals: raw as Prisma.InputJsonValue } },
      data: { data },
    })
  return result.count === 1
}

export async function saveFarm(db: Db, gardenId: string, playerId: string, farm: Farm) {
  const data = farm as unknown as Prisma.InputJsonValue
  await db.betweenPrivate.upsert({ where: where(gardenId, playerId), create: { gardenId, playerId, key: KEY, data }, update: { data } })
}

/** Read, change, write. `change` returns the new farm, or null to write nothing (a refused act leaves the row alone). */
export async function updateFarm(db: Db, gardenId: string, playerId: string, change: (farm: Farm) => Farm | null): Promise<Farm | null> {
  const observed = await readFarmSave(db, gardenId, playerId)
  const next = change(observed.farm)
  return next && await writeFarmSave(db, observed, next) ? next : null
}

/** The same, by player id alone: finds (or makes) the homeroom first. This is the door a game master's mark uses. */
export async function updatePlayerFarm(playerId: string, change: (farm: Farm) => Farm | null): Promise<Farm | null> {
  const [{ db }, { ensureHome }] = await Promise.all([import('@/lib/db'), import('./store')])
  const { home } = await ensureHome(playerId)
  if (!home) return null
  return updateFarm(db, home.id, playerId, change)
}

/** The existing character-owned home and its persisted soil. Reading never creates a home or slot. */
export type OwnedPlotStore = Pick<PrismaClient, 'betweenGarden' | 'betweenPrivate'>
export async function readOwnedSavedSoil(db: OwnedPlotStore, playerId: string) {
  const homes = await db.betweenGarden.findMany({
    where: { startedById: playerId, data: { path: ['kind'], equals: 'home' } },
    select: { id: true }, take: 2,
  })
  // Multiple historical homes need reconciliation, not a guessed destination.
  if (homes.length !== 1) return null
  const homeId = homes[0].id
  const saved = await readFarmSave(db, homeId, playerId)
  if (!saved.revision) return null
  const farm = saved.farm
  if (!farm.slots || typeof farm.slots !== 'object' || !Array.isArray(farm.harvests)) return null
  return { ...saved, homeId, revision: saved.revision }
}

/** Compare-and-swap the same existing farm document; never allocate a parallel plot ledger. */
export async function saveOwnedSoilIfCurrent(db: OwnedPlotStore, playerId: string,
  observed: NonNullable<Awaited<ReturnType<typeof readOwnedSavedSoil>>>, farm: Farm) {
  if (observed.playerId !== playerId) return false
  return writeFarmSave(db, observed, farm)
}
