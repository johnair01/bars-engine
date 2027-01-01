import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import type { Harvest, Note } from '@/lib/between/farm'
import { readNativeRound } from '@/lib/cultivation/chat/native-bar'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'

/** An accepted harvest is material, not a milestone pass or a craft installation. */
export type FarmFruitMaterial = {
  schema: 'farm-fruit.v1'
  sourceBarId: string
  pickedOn: string
  line: string
  notes: Note[]
  crop?: Harvest['crop']
}
export type MoveFruitMaterial = {
  schema: 'move-fruit.v1'
  moveRecordId: string
  sourceBoardSaveId: string
  ticketId: string
  sourceBarId: string
  title: string
  description: string
  shows: string[]
}
export type FruitMaterial = FarmFruitMaterial | MoveFruitMaterial

/** Qualified native material starts generic; display/type projection is not part of the immutable receipt hash. */
export type DevelopmentFruit = { type: 'development-fruit'; appearance: 'generic-pod' }
const developmentFruit: DevelopmentFruit = { type: 'development-fruit', appearance: 'generic-pod' }
type FruitDb = Pick<PrismaClient, '$transaction' | 'fruitReceipt'>
type FruitTx = Pick<PrismaClient, 'betweenPrivate' | 'boardSave' | 'fruitMoveWitness' | 'customBar' | 'fruitReceipt'>
type Refusal = { ok: false; reason: string }
type Accepted = { ok: true; receipt: {
  id: string; sourceKind: string; sourceKey: string; ownerPlayerId: string
  sourceBarId: string; material: FruitMaterial; materialSha256: string
  acceptedByPlayerId: string; acceptedAt: Date; fruit?: DevelopmentFruit
}; replayed: boolean }

const refusal = (reason: string): Refusal => ({ ok: false, reason })
const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) :
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, x]) => [k, canonical(x)])) : v
const sha = (material: FruitMaterial) =>
  createHash('sha256').update(JSON.stringify(canonical(material))).digest('hex')

/** The server assigns the pick's id; a replanted BAR has a different source. */
export const farmHarvestKey = (gardenId: string, playerId: string, harvestId: string) =>
  `${gardenId}:${playerId}:${harvestId}`

function materialOf(raw: unknown): FarmFruitMaterial | null {
  if (!raw || typeof raw !== 'object') return null
  const h = raw as Partial<Harvest>
  if (typeof h.fromBarId !== 'string' || !h.fromBarId ||
      typeof h.pickedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(h.pickedOn) ||
      typeof h.line !== 'string' || !h.line.trim() || !Array.isArray(h.notes) ||
      h.notes.some(n => !n || typeof n.on !== 'string' || typeof n.line !== 'string')) return null
  const material: FarmFruitMaterial = {
    schema: 'farm-fruit.v1', sourceBarId: h.fromBarId, pickedOn: h.pickedOn,
    line: h.line, notes: h.notes.map(n => ({ on: n.on, line: n.line })),
  }
  if (h.crop && typeof h.crop.family === 'string' && typeof h.crop.form === 'string') {
    material.crop = { family: h.crop.family, form: h.crop.form }
  }
  return material
}

function accepted(row: {
  id: string; sourceKind: string; sourceKey: string; ownerPlayerId: string
  sourceBarId: string; material: Prisma.JsonValue; materialSha256: string
  acceptedByPlayerId: string; acceptedAt: Date
}, replayed: boolean): Accepted | Refusal {
  const material = row.material as FruitMaterial
  const schema = row.sourceKind === 'between-farm-pick' ? 'farm-fruit.v1' :
    row.sourceKind === 'move-showup-picked' ? 'move-fruit.v1' : null
  if (!schema || material?.schema !== schema || material.sourceBarId !== row.sourceBarId ||
      sha(material) !== row.materialSha256) return refusal('Fruit receipt failed its material readback.')
  return { ok: true, receipt: { ...row, material, ...(schema === 'move-fruit.v1' ? { fruit: developmentFruit } : {}) }, replayed }
}

/** Only an engine-written witness, pinned to one BoardSave row, can offer a native move output. */
export async function acceptPickedMoveFruit(db: FruitDb, input: {
  playerId: string; moveRecordId: string
}): Promise<Accepted | Refusal> {
  const { playerId, moveRecordId } = input
  if (!playerId || !/^move-[a-z0-9-]{12,180}$/.test(moveRecordId)) {
    return refusal('An exact native move record and owner are required.')
  }
  const sourceKind = 'move-showup-picked', sourceKey = moveRecordId
  const where = { sourceKind_sourceKey: { sourceKind, sourceKey } }
  const prior = await db.fruitReceipt.findUnique({ where })
  if (prior) return prior.ownerPlayerId === playerId ? accepted(prior, true) : refusal('Fruit is not owned by this player.')
  try {
    return await db.$transaction(async (tx: FruitTx) => {
      const existing = await tx.fruitReceipt.findUnique({ where })
      if (existing) return existing.ownerPlayerId === playerId ? accepted(existing, true) : refusal('Fruit is not owned by this player.')
      const witness = await tx.fruitMoveWitness.findUnique({ where: { moveRecordId } })
      if (!witness || witness.ownerPlayerId !== playerId) return refusal('No owned native picked-move witness exists.')
      const source = await tx.boardSave.findUnique({ where: { id: witness.boardSaveId }, select: { docId: true, data: true } })
      const data = source?.data as Record<string, unknown> | undefined
      const provenance = data?.provenance as Record<string, unknown> | undefined
      const record = provenance?.record as Record<string, unknown> | undefined
      if (source?.docId !== moveRecordId || provenance?.source !== 'log_move' ||
          provenance.move !== 'showUp' || record?.move !== 'showUp' || record.reached !== 'picked' ||
          provenance.ticket !== witness.ticketId || provenance.bar !== witness.sourceBarId ||
          !Array.isArray(record.shows) || !record.shows.length || record.shows.some(x => typeof x !== 'string')) {
        return refusal('The witnessed move no longer matches its source.')
      }
      const bar = await tx.customBar.findUnique({
        where: { id: witness.sourceBarId }, select: { id: true, creatorId: true, title: true, description: true },
      })
      if (!bar || bar.creatorId !== playerId) return refusal('The output BAR is not owned by this player.')
      const material: MoveFruitMaterial = {
        schema: 'move-fruit.v1', moveRecordId, sourceBoardSaveId: witness.boardSaveId,
        ticketId: witness.ticketId, sourceBarId: bar.id,
        title: bar.title, description: bar.description, shows: record.shows as string[],
      }
      const row = await tx.fruitReceipt.create({ data: {
        sourceKind, sourceKey, ownerPlayerId: playerId, sourceBarId: bar.id,
        material: material as unknown as Prisma.InputJsonValue, materialSha256: sha(material),
        acceptedByPlayerId: playerId,
      } })
      return accepted(row, false)
    })
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      const winner = await db.fruitReceipt.findUnique({ where })
      if (winner) return winner.ownerPlayerId === playerId ? accepted(winner, true) : refusal('Fruit is not owned by this player.')
    }
    throw error
  }
}

/** Owner acceptance is a separate, idempotent act after the ripe-gated pick was persisted. */
export async function acceptFarmFruit(db: FruitDb, input: {
  gardenId: string; playerId: string; harvestId: string
}): Promise<Accepted | Refusal> {
  const { gardenId, playerId, harvestId } = input
  if (!gardenId || !playerId || !/^[a-f0-9-]{36}$/.test(harvestId)) {
    return refusal('A stored harvest identity and owner are required.')
  }
  const sourceKind = 'between-farm-pick'
  const sourceKey = farmHarvestKey(gardenId, playerId, harvestId)
  const where = { sourceKind_sourceKey: { sourceKind, sourceKey } }
  // A source can be accepted only once; the unique index closes simultaneous requests.
  const prior = await db.fruitReceipt.findUnique({ where })
  if (prior) return accepted(prior, true)
  try {
    return await db.$transaction(async (tx: FruitTx) => {
      const existing = await tx.fruitReceipt.findUnique({ where })
      if (existing) return accepted(existing, true)
      const farm = await tx.betweenPrivate.findUnique({
        where: { gardenId_playerId_key: { gardenId, playerId, key: 'farm' } },
        select: { data: true },
      })
      const harvests = (farm?.data as { harvests?: unknown[] } | null)?.harvests
      const candidate = harvests?.find(h => h && typeof h === 'object' && (h as Harvest).id === harvestId)
      const material = materialOf(candidate)
      if (!material) return refusal('There is no persisted picked harvest with that identity.')
      // Typed seed captures need their own provenance adapter; an unresolvable string is not a BAR.
      const bar = await tx.customBar.findUnique({
        where: { id: material.sourceBarId }, select: { id: true, creatorId: true },
      })
      if (!bar || bar.creatorId !== playerId) return refusal('The harvested source BAR is not owned by this player.')
      const game = 'bar-native-' + bar.id
      if (ordinarySourceId(game) && (candidate as Harvest).sourcePlot) {
        // A native campaign harvest has a single material path. Do not issue a second farm receipt for it.
        const round = await readNativeRound(tx, playerId, game, 1)
        const plot = round?.payload.sourcePlot, harvested = (candidate as Harvest).sourcePlot
        if (round?.payload.campaignId && plot?.homeId === gardenId && plot.slot === harvested?.slot && plot.plantedAt === harvested?.plantedAt)
          return refusal('Finish the campaign Show Up to receive this native fruit.')
      }
      const row = await tx.fruitReceipt.create({ data: {
        sourceKind, sourceKey, ownerPlayerId: playerId, sourceBarId: bar.id,
        material: material as unknown as Prisma.InputJsonValue, materialSha256: sha(material),
        acceptedByPlayerId: playerId,
      } })
      return accepted(row, false)
    })
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      const winner = await db.fruitReceipt.findUnique({ where })
      if (winner) return accepted(winner, true)
    }
    throw error
  }
}

/** A milestone or station can resolve the same accepted material; access is checked per caller. */
export async function resolveAcceptedFruit(db: Pick<PrismaClient, 'fruitReceipt'>, id: string, requesterId: string) {
  if (!id || !requesterId) return refusal('Receipt and requester are required.')
  const row = await db.fruitReceipt.findUnique({ where: { id } })
  if (!row || row.ownerPlayerId !== requesterId) return refusal('Accepted fruit not available to this actor.')
  return accepted(row, true)
}
