import { randomBytes } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { AGENT_BEDS, enter, newFarm, type Farm } from './farm'
import { plantedHome } from './rules'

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

/**
 * Owner entrance, not placement authority. The owner on the garden row, the
 * one owner membership, and the home document must agree. A foreign home
 * membership or a second historical home is a reconciliation problem, never
 * a reason to guess a plot, join a home, or create another one.
 */
type HomeDb = Pick<PrismaClient, 'betweenGarden' | 'betweenPrivate'>
type Blocked = { status: 'blocked' }
type OwnerHome = Blocked | { status: 'missing' } | { status: 'owned'; homeId: string }
export type HomesteadEntrance = Blocked | { status: 'needs-home' } |
  { status: 'needs-soil' | 'ready'; homeId: string }

async function readOwnerHome(db: HomeDb, playerId: string): Promise<OwnerHome> {
  const homes = await db.betweenGarden.findMany({
    where: {
      data: { path: ['kind'], equals: 'home' },
      OR: [{ startedById: playerId }, { members: { some: { playerId } } }],
    },
    select: { id: true, startedById: true, data: true, members: { select: { playerId: true }, take: 2 } },
    take: 2,
  })
  if (!homes.length) return { status: 'missing' }
  if (homes.length !== 1) return { status: 'blocked' }
  const home = homes[0]
  const data = home.data as { startedBy?: unknown }
  if (home.startedById !== playerId || home.members.length !== 1 ||
      home.members[0].playerId !== playerId ||
      (data.startedBy !== undefined && data.startedBy !== playerId)) return { status: 'blocked' }
  return { status: 'owned', homeId: home.id }
}

function validPersistedSoil(saved: Awaited<ReturnType<typeof readFarmSave>>) {
  return saved.revision !== null && !!saved.raw && typeof saved.raw === 'object' && !Array.isArray(saved.raw) &&
    !!saved.farm.slots && typeof saved.farm.slots === 'object' && !Array.isArray(saved.farm.slots) &&
    Array.isArray(saved.farm.harvests)
}

/** Read only: rendering or reloading a page never creates or changes a home. */
export async function readHomesteadEntrance(db: HomeDb, playerId: string): Promise<HomesteadEntrance> {
  const owner = await readOwnerHome(db, playerId)
  if (owner.status === 'blocked') return owner
  if (owner.status === 'missing') return { status: 'needs-home' }
  const saved = await readFarmSave(db, owner.homeId, playerId)
  if (!saved.revision) return { status: 'needs-soil', homeId: owner.homeId }
  if (!validPersistedSoil(saved)) return { status: 'blocked' }
  return { status: 'ready', homeId: owner.homeId }
}

/**
 * There is no home-kind uniqueness column on historical BetweenGarden rows.
 * Every home creation path shares this owner-keyed transaction lock, then
 * reads again at ReadCommitted so a concurrent entrance's commit is visible.
 * Normal social garden creation doesn't use this owner-home path.
 */
async function withOwnedHome<T>(db: Pick<PrismaClient, '$transaction'>, playerId: string,
  run: (tx: Prisma.TransactionClient, homeId: string) => Promise<T>): Promise<T | Blocked> {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'owner-homestead:' + playerId}, 0))`
    const owner = await readOwnerHome(tx, playerId)
    if (owner.status === 'blocked') return owner
    const homeId = owner.status === 'owned' ? owner.homeId : (await tx.betweenGarden.create({
      data: {
        startedById: playerId, inviteToken: randomBytes(18).toString('base64url'),
        data: plantedHome(playerId) as Prisma.InputJsonValue,
        members: { create: { playerId } },
      },
      select: { id: true },
    })).id
    return run(tx, homeId)
  }, { isolationLevel: 'ReadCommitted' })
}

/** The Between's legacy home door shares the same registration guard. */
export async function ensureOwnerHomeRecord(db: Pick<PrismaClient, '$transaction' | 'betweenGarden' | 'betweenPrivate'>,
  playerId: string): Promise<OwnerHome> {
  const owner = await readOwnerHome(db, playerId)
  if (owner.status !== 'missing') return owner
  return withOwnedHome(db, playerId, async (_tx, homeId) => ({ status: 'owned' as const, homeId }))
}

/**
 * Explicit authenticated first entry only. Initialize the existing native
 * farm save with its normal starter mana and EMPTY slots; no source BAR,
 * scene session, placed seed, or material is created. Replays preserve the
 * existing row exactly, including its revision, gifts, plots, and harvests.
 */
export async function initializeOwnerHomestead(db: Pick<PrismaClient, '$transaction'>,
  playerId: string): Promise<HomesteadEntrance> {
  return withOwnedHome(db, playerId, async (tx, homeId): Promise<HomesteadEntrance> => {
    let saved = await readFarmSave(tx, homeId, playerId)
    if (!saved.revision) {
      const starter = enter(newFarm(), new Date().toISOString())
      // A legacy farm/gift write can still win this key. Never overwrite it.
      await writeFarmSave(tx, saved, starter)
      saved = await readFarmSave(tx, homeId, playerId)
    }
    return validPersistedSoil(saved) ? { status: 'ready', homeId } : { status: 'blocked' }
  })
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

/** The names of the weeds holding an agent's whole farm, or null while it still has a bed to work. */
export async function homesteadFull(db: OwnedPlotStore, playerId: string): Promise<string[] | null> {
  // A worker who has never opened a Homestead has no weeds, and a caller with no farm tables has nothing to count.
  if (!db.betweenGarden || !db.betweenPrivate) return null
  const soil = await readOwnedSavedSoil(db, playerId)
  if (!soil) return null
  const under = Object.values(soil.farm.slots).filter(s => s.state === 'weeded')
  return under.length >= AGENT_BEDS ? under.flatMap(s => s.weeds?.map(w => w.title) ?? [s.plant?.line ?? 'an untended bed']) : null
}
