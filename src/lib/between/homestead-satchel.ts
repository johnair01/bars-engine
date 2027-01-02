/**
 * One satchel: a seed is a BAR its holder owns, and the Homestead lists every such BAR (GET /api/homestead).
 *
 * Until 2027-01-02 a seed sent through the board was a line in the old farm's pouch, which the Homestead never reads, so
 * it could not be carried to a bed there (weed-farm-satchel-seed-not-in-homestead-20270101-001). Now it lands here.
 * - A BAR the player already owns is its own seed. Nothing is written.
 * - Somebody else's BAR gives the player a seed of their own, with the giver's BAR as its parent. It carries the seed's
 *   label and never the parent's words, which may be private.
 * Sending the same BAR to the same player again finds the same seed. A pouch line for it is taken out once it is here.
 */
import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { stowSeed, type Seed } from './farm-world'
import { loadSeeds, saveSeeds } from './farm-world-store'

type Tx = Pick<PrismaClient, 'betweenPrivate' | 'customBar'>
type Txn = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>

/** The id of the seed a player gets from someone else's BAR. Shaped like any BAR id, so the Homestead can read it. */
export const ownSeedId = (playerId: string, captureId: string) =>
  'c' + createHash('sha256').update(JSON.stringify(['homestead-seed-v1', playerId, captureId])).digest('hex').slice(0, 24)

const slotOf = (farm: unknown, barId: string) => {
  const slots = (farm as { slots?: Record<string, { plant?: { barId?: unknown } | null }> } | undefined)?.slots ?? {}
  return Object.keys(slots).find(k => slots[k]?.plant?.barId === barId)
}

export async function grantSeed(txn: Txn, gardenId: string, playerId: string, input: { captureId?: unknown; label?: unknown }, now: string) {
  // The pouch's own rule still decides what a seed needs: the BAR it came from, and a label.
  const asked = stowSeed([], input, now)
  if (!asked.ok || !asked.seed) return { ok: false as const, why: asked.why ?? 'not stowed' }
  const { captureId, label } = asked.seed
  return txn(async tx => {
    const source = await tx.customBar.findUnique({ where: { id: captureId }, select: { id: true, creatorId: true, rootId: true, campaignRef: true } })
    const own = source?.creatorId === playerId
    const id = own ? captureId : ownSeedId(playerId, captureId)
    const farm = (await tx.betweenPrivate.findUnique({ where: { gardenId_playerId_key: { gardenId, playerId, key: 'farm' } } }))?.data
    const slot = slotOf(farm, id) ?? slotOf(farm, captureId)
    const pouch = await loadSeeds(tx, gardenId, playerId)
    if (pouch.some(s => s.captureId === captureId)) await saveSeeds(tx, gardenId, playerId, pouch.filter(s => s.captureId !== captureId))
    if (slot !== undefined) return { ok: true as const, changed: false, where: 'plot' as const, slot: Number(slot), seed: null }
    const seed: Seed = { ...asked.seed!, id }
    if (own || await tx.customBar.findUnique({ where: { id }, select: { id: true } }))
      return { ok: true as const, changed: false, where: 'satchel' as const, seed }
    await tx.customBar.create({ data: {
      id, creatorId: playerId, title: label, description: label, type: 'insight', visibility: 'private', status: 'active', inputs: '[]',
      parentId: source?.id ?? null, rootId: source?.rootId ?? source?.id ?? id, campaignRef: source?.campaignRef ?? null,
      strandMetadata: JSON.stringify({ seedOf: captureId, provenance: { source: 'farm_world_change seed', date: now.slice(0, 10) } }),
    } satisfies Prisma.CustomBarUncheckedCreateInput })
    return { ok: true as const, changed: true, where: 'satchel' as const, seed }
  })
}

/** The BAR a caller means by a seed: the id grantSeed answered, or the old `seed-<capture>` name for it. */
export const seedBarIds = (playerId: string, seedId: string) => {
  const raw = seedId.replace(/^seed-/, '')
  return [raw, ownSeedId(playerId, raw)]
}
