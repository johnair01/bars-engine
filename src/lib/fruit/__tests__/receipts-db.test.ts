import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { newFarm, pick, plant, ripen, till } from '@/lib/between/farm'
import { acceptFarmFruit, acceptPickedMoveFruit, resolveAcceptedFruit } from '../receipts'
import { witnessPickedMove } from '../move-source'

// Run only against the disposable database supplied by fruit-receipt-qualification.yml.
const url = process.env.FRUIT_DB_TEST_URL
const db = url ? new PrismaClient({ datasources: { db: { url } } }) : null
afterAll(async () => { await db?.$disconnect() })

describe.skipIf(!db)('accepted fruit on disposable PostgreSQL', () => {
  it('persists a real pick, accepts it once, rejects foreign and unpicked material, and resolves the exact receipt', async () => {
    if (!db) throw new Error('FRUIT_DB_TEST_URL is required')
    const suffix = randomUUID(), ownerId = `fruit-owner-${suffix}`, otherId = `fruit-other-${suffix}`
    const invite = await db.invite.create({ data: { token: `fruit-${suffix}` } })
    const owner = await db.player.create({ data: { id: ownerId, name: 'Fruit test owner', contactType: 'test',
      contactValue: `fruit-${suffix}`, inviteId: invite.id } })
    const other = await db.player.create({ data: { id: otherId, name: 'Fruit test other', contactType: 'test',
      contactValue: `fruit-other-${suffix}`, inviteId: invite.id } })
    const bar = await db.customBar.create({ data: { creatorId: owner.id, title: 'Cultivated source', description: 'A real pick' } })
    const garden = await db.betweenGarden.create({ data: { startedById: owner.id, inviteToken: `fruit-garden-${suffix}`, data: {} } })
    const day = '2026-12-27', harvestId = randomUUID()
    const soil = till(newFarm(), 0, day)
    const growing = plant(soil.farm, 0, bar.id, 'A cultivated seed', day, day)
    const full = ripen(growing.farm, 0, 'This grew', day)
    const picked = pick(full.farm, 0, day, harvestId)
    expect([soil.ok, growing.ok, full.ok, picked.ok]).toEqual([true, true, true, true])
    await db.betweenPrivate.create({ data: { gardenId: garden.id, playerId: owner.id, key: 'farm',
      data: picked.farm as unknown as Prisma.InputJsonValue } })

    try {
      expect(await acceptFarmFruit(db, { gardenId: garden.id, playerId: owner.id, harvestId: randomUUID() }))
        .toMatchObject({ ok: false })
      expect(await acceptFarmFruit(db, { gardenId: garden.id, playerId: other.id, harvestId }))
        .toMatchObject({ ok: false })
      const first = await acceptFarmFruit(db, { gardenId: garden.id, playerId: owner.id, harvestId })
      expect(first).toMatchObject({ ok: true, replayed: false, receipt: { sourceBarId: bar.id,
        material: { schema: 'farm-fruit.v1', notes: [{ line: 'This grew' }] } } })
      if (!first.ok) throw new Error(first.reason)
      expect(await acceptFarmFruit(db, { gardenId: garden.id, playerId: owner.id, harvestId }))
        .toMatchObject({ ok: true, replayed: true, receipt: { id: first.receipt.id } })
      expect(await resolveAcceptedFruit(db, first.receipt.id, owner.id))
        .toMatchObject({ ok: true, receipt: { id: first.receipt.id } })
      expect(await resolveAcceptedFruit(db, first.receipt.id, other.id)).toMatchObject({ ok: false })
      expect(await db.fruitReceipt.count({ where: { sourceKind: 'between-farm-pick', sourceBarId: bar.id } })).toBe(1)

      const moveId = `move-${suffix}`, ticketId = `ticket-${suffix}`
      const saved = { provenance: { source: 'log_move', move: 'showUp', ticket: ticketId, bar: bar.id,
        record: { move: 'showUp', reached: 'picked', shows: ['https://example.test/played'] } } }
      const boardSave = await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: moveId,
        data: saved, source: 'db-test' } })
      expect(await acceptPickedMoveFruit(db, { playerId: owner.id, moveRecordId: moveId })).toMatchObject({ ok: false })
      expect(await witnessPickedMove(db, { moveRecordId: moveId, expectedData: { changed: true },
        ticketId, sourceBarId: bar.id, ownerPlayerId: owner.id })).toMatchObject({ ok: false })
      expect(await witnessPickedMove(db, { moveRecordId: moveId, expectedData: saved,
        ticketId, sourceBarId: bar.id, ownerPlayerId: owner.id })).toMatchObject({ ok: true })
      const moveFruit = await acceptPickedMoveFruit(db, { playerId: owner.id, moveRecordId: moveId })
      expect(moveFruit).toMatchObject({ ok: true, replayed: false, receipt: {
        material: { sourceBoardSaveId: boardSave.id, sourceBarId: bar.id } } })
      if (!moveFruit.ok) throw new Error(moveFruit.reason)
      expect(await acceptPickedMoveFruit(db, { playerId: owner.id, moveRecordId: moveId }))
        .toMatchObject({ ok: true, replayed: true, receipt: { id: moveFruit.receipt.id } })
      expect(await resolveAcceptedFruit(db, moveFruit.receipt.id, other.id)).toMatchObject({ ok: false })
    } finally {
      await db.fruitReceipt.deleteMany({ where: { ownerPlayerId: owner.id } })
      await db.fruitMoveWitness.deleteMany({ where: { ownerPlayerId: owner.id } })
      await db.boardSave.deleteMany({ where: { docId: `move-${suffix}` } })
      await db.betweenGarden.delete({ where: { id: garden.id } })
      await db.customBar.delete({ where: { id: bar.id } })
      await db.player.deleteMany({ where: { id: { in: [owner.id, other.id] } } })
      await db.invite.delete({ where: { id: invite.id } })
    }
  })
})
