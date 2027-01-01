import type { Prisma, PrismaClient } from '@prisma/client'
import { newFarm, settle, tillAndPlant, type Farm } from './farm'
import { asSeeds, asWorld, attachAfter, change, forPlayer, openParcel, revert, stowSeed, type Input, type Outcome, type Seed, type WorldDoc } from './farm-world'

/**
 * The farm-world doc in BetweenPrivate (key "farm-world"), read and written by playerId and homeroom id. The caller
 * resolves the homeroom (`ensureHome`), so this file holds only the document move and a test hands it a small db.
 */
type Db = Pick<PrismaClient, 'betweenPrivate'>
const KEY = 'farm-world'
const where = (gardenId: string, playerId: string) => ({ gardenId_playerId_key: { gardenId, playerId, key: KEY } })

export async function loadWorld(db: Db, gardenId: string, playerId: string): Promise<WorldDoc> {
  const row = await db.betweenPrivate.findUnique({ where: where(gardenId, playerId) })
  return asWorld(row?.data)
}

export async function saveWorld(db: Db, gardenId: string, playerId: string, doc: WorldDoc) {
  const data = doc as unknown as Prisma.InputJsonValue
  await db.betweenPrivate.upsert({ where: where(gardenId, playerId), create: { gardenId, playerId, key: KEY, data }, update: { data } })
}

export async function worldForPlayer(db: Db, gardenId: string, playerId: string) {
  return forPlayer(await loadWorld(db, gardenId, playerId))
}

/** One agent change: apply a data change at once, or keep a rule request as a not-yet. Invalid calls write nothing. */
export async function agentChange(db: Db, gardenId: string, playerId: string, input: Input, now: string): Promise<Outcome> {
  const out = change(await loadWorld(db, gardenId, playerId), input, now)
  if (out.tier !== 'invalid') await saveWorld(db, gardenId, playerId, out.doc)
  return out
}

export async function agentAfter(db: Db, gardenId: string, playerId: string, id: string, after: unknown, now: string) {
  const r = attachAfter(await loadWorld(db, gardenId, playerId), id, after, now)
  if (r.ok) await saveWorld(db, gardenId, playerId, r.doc)
  return r
}

export async function agentRevert(db: Db, gardenId: string, playerId: string, id: string, lane: string, now: string) {
  const r = revert(await loadWorld(db, gardenId, playerId), id, lane, now)
  if (r.ok) await saveWorld(db, gardenId, playerId, r.doc)
  return r
}

/** The satchel (BetweenPrivate key "pouch"): only `seeds` is written here; embers and the hollow stay as they are. */
const POUCH = 'pouch'
const pouchWhere = (gardenId: string, playerId: string) => ({ gardenId_playerId_key: { gardenId, playerId, key: POUCH } })
type Tx = Pick<PrismaClient, 'betweenPrivate'>

export async function loadSeeds(db: Tx, gardenId: string, playerId: string): Promise<Seed[]> {
  const row = await db.betweenPrivate.findUnique({ where: pouchWhere(gardenId, playerId) })
  return asSeeds((row?.data as { seeds?: unknown } | undefined)?.seeds)
}

async function saveSeeds(db: Tx, gardenId: string, playerId: string, seeds: Seed[]) {
  const row = await db.betweenPrivate.findUnique({ where: pouchWhere(gardenId, playerId) })
  const cur = row?.data && typeof row.data === 'object' && !Array.isArray(row.data) ? (row.data as Record<string, unknown>) : {}
  const data = { ...cur, seeds } as unknown as Prisma.InputJsonValue
  await db.betweenPrivate.upsert({ where: pouchWhere(gardenId, playerId), create: { gardenId, playerId, key: POUCH, data }, update: { data } })
}

type Txn = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>

/** Take or compost a parcel in one transaction; a second take of an opened parcel adds nothing. */
export async function parcelAct(txn: Txn, gardenId: string, playerId: string, id: string, act: unknown, now: string) {
  return txn(async tx => {
    const r = openParcel(await loadWorld(tx, gardenId, playerId), await loadSeeds(tx, gardenId, playerId), id, act, now)
    if (r.ok && r.changed) { await saveWorld(tx, gardenId, playerId, r.doc); await saveSeeds(tx, gardenId, playerId, r.seeds) }
    return { ok: r.ok, why: r.why, state: r.state, seeds: r.seeds }
  })
}

/**
 * Stow a seed straight in a player's satchel in one transaction. A second stow for the same capture adds nothing, and a
 * capture already planted on the farm is not stowed again, so one Open Up never becomes two seeds.
 */
export async function stowSeedAct(txn: Txn, gardenId: string, playerId: string, input: { captureId?: unknown; label?: unknown }, now: string) {
  return txn(async tx => {
    const seeds = await loadSeeds(tx, gardenId, playerId)
    const farm = await tx.betweenPrivate.findUnique({ where: { gardenId_playerId_key: { gardenId, playerId, key: 'farm' } } })
    const slots = (farm?.data as { slots?: Record<string, { plant?: { barId?: unknown } | null }> } | undefined)?.slots ?? {}
    const captureId = typeof input.captureId === 'string' ? input.captureId.trim() : ''
    const slot = captureId ? Object.keys(slots).find(k => slots[k]?.plant?.barId === captureId) : undefined
    if (slot !== undefined) return { ok: true as const, changed: false, where: 'plot' as const, slot: Number(slot), seed: null }
    const r = stowSeed(seeds, input, now)
    if (!r.ok) return { ok: false as const, why: r.why ?? 'not stowed' }
    if (r.changed) await saveSeeds(tx, gardenId, playerId, r.seeds)
    return { ok: true as const, changed: r.changed, where: 'satchel' as const, seed: r.seed ?? null }
  })
}

/**
 * Plant a satchel seed for its own player from the board, the same act the farm page sends (`plant-seed`): bare earth is
 * tilled first at the farm's own cost, the farm's rule decides, and the seed leaves the satchel only when it is in the ground.
 */
export async function plantSatchelSeed(txn: Txn, gardenId: string, playerId: string, seedId: string, slot: number, now: string, today: string) {
  let planted: Farm | null = null
  const where = { gardenId_playerId_key: { gardenId, playerId, key: 'farm' } }
  const out = await plantSeedAct(txn, gardenId, playerId, seedId, async (tx, seed) => {
    const row = await tx.betweenPrivate.findUnique({ where })
    const raw = row?.data as Partial<Farm> | undefined
    const cur: Farm = raw && typeof raw === 'object' ? { ...newFarm(), ...raw } : newFarm()
    const pr = tillAndPlant(settle(cur, today), slot, seed.captureId, seed.label, now, today)
    if (!pr.ok) return { ok: false, why: pr.why }
    const data = pr.farm as unknown as Prisma.InputJsonValue
    await tx.betweenPrivate.upsert({ where, create: { gardenId, playerId, key: 'farm', data }, update: { data } })
    planted = pr.farm
    return { ok: true }
  })
  if (!out.ok || !planted) return { ok: false as const, why: out.why ?? 'not planted' }
  const p = (planted as Farm).slots[String(slot)]?.plant
  return { ok: true as const, slot, barId: p?.barId ?? null, plantedAt: p?.plantedAt ?? null }
}

export const worldAndSeeds = async (db: Tx, gardenId: string, playerId: string) =>
  ({ world: await worldForPlayer(db, gardenId, playerId), satchelSeeds: (await loadSeeds(db, gardenId, playerId)).map(({ id, label }) => ({ id, label })) })

/**
 * Plant a satchel seed in one transaction. `run` plants it on the farm (the farm's own rule decides, so untilled soil
 * refuses); only when it says ok does the seed leave the satchel, so a refusal leaves everything as it was.
 */
export async function plantSeedAct(
  txn: Txn, gardenId: string, playerId: string, seedId: string,
  run: (tx: Tx, seed: Seed) => Promise<{ ok: boolean; why?: string }>,
) {
  return txn(async tx => {
    const seeds = await loadSeeds(tx, gardenId, playerId)
    const seed = seeds.find(x => x.id === seedId)
    if (!seed) return { ok: false as const, why: 'That seed is not in your satchel' }
    const r = await run(tx, seed)
    if (!r.ok) return { ok: false as const, why: r.why }
    await saveSeeds(tx, gardenId, playerId, seeds.filter(x => x.id !== seedId))
    return { ok: true as const }
  })
}

/** Same original BAR can arrive via a parcel, or already be in the player's own inventory. */
export async function sourceParcelState(db: Tx, gardenId: string, playerId: string, barId: string) {
  const [world, seeds] = await Promise.all([loadWorld(db, gardenId, playerId), loadSeeds(db, gardenId, playerId)])
  const parcels = world.parcels.filter(p => p.captureId === barId)
  if (parcels.length === 0) return { mode: 'direct' as const }
  if (parcels.length !== 1) return { mode: 'unavailable' as const }
  const parcel = parcels[0]
  if (parcel.state === 'sealed') return { mode: 'sealed' as const, parcelId: parcel.id }
  const matching = seeds.filter(s => s.parcelId === parcel.id && s.captureId === barId)
  if (parcel.state !== 'opened' || matching.length !== 1) return { mode: 'unavailable' as const }
  return { mode: 'carried' as const, parcelId: parcel.id, seedId: matching[0].id }
}
