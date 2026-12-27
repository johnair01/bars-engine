import { describe, expect, it } from 'vitest'
import { newFarm, till, plant, ripen, pick } from '@/lib/between/farm'
import { acceptFarmFruit, resolveAcceptedFruit } from '../receipts'

const day = '2026-12-27'
const harvestId = '11111111-2222-4333-8444-555555555555'

function specimen() {
  const soil = till(newFarm(), 0, day)
  const growing = plant(soil.farm, 0, 'source-bar-1', 'Make a useful material', day, day)
  const ripe = ripen(growing.farm, 0, 'I did the work', day)
  const picked = pick(ripe.farm, 0, day, harvestId)
  expect(picked.ok).toBe(true)
  return picked.farm
}

function store(farm = specimen(), sourceOwner = 'owner') {
  const receipts = new Map<string, any>()
  const db = {
    betweenPrivate: { findUnique: async ({ where }: any) =>
      where.gardenId_playerId_key.playerId === 'owner' ? { data: farm } : null },
    customBar: { findUnique: async ({ where }: any) =>
      where.id === 'source-bar-1' ? { id: 'source-bar-1', creatorId: sourceOwner,
        title: 'Useful piece', description: 'A completed practice output' } : null },
    fruitReceipt: {
      findUnique: async ({ where }: any) => receipts.get(where.id ??
        `${where.sourceKind_sourceKey.sourceKind}/${where.sourceKind_sourceKey.sourceKey}`) ?? null,
      create: async ({ data }: any) => {
        const key = `${data.sourceKind}/${data.sourceKey}`
        if (receipts.has(key)) throw Object.assign(new Error('duplicate'), { code: 'P2002' })
        const row = { ...data, id: 'fruit-1', acceptedAt: new Date('2026-12-27T12:00:00Z') }
        receipts.set(key, row); receipts.set(row.id, row)
        return row
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  } as any
  return { db, farm, receipts }
}

describe('accepted fruit from a real farm pick', () => {
  it('binds one persisted harvest, source owner, material and idempotent acceptance; a consumer resolves it', async () => {
    const { db, farm } = store()
    const first = await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId })
    expect(first).toMatchObject({ ok: true, replayed: false, receipt: {
      sourceKind: 'between-farm-pick', sourceKey: `home:owner:${harvestId}`, sourceBarId: 'source-bar-1',
      ownerPlayerId: 'owner', acceptedByPlayerId: 'owner',
      material: { schema: 'farm-fruit.v1', notes: [{ line: 'I did the work' }] },
    } })
    if (!first.ok) throw new Error(first.reason)
    expect(first.receipt.materialSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(farm.harvests[0].vibeulon).toBe(1) // currency stays separate
    expect(await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId }))
      .toMatchObject({ ok: true, replayed: true, receipt: { id: first.receipt.id } })
    expect(await resolveAcceptedFruit(db, first.receipt.id, 'owner')).toMatchObject({ ok: true, receipt: { id: first.receipt.id } })
    expect(await resolveAcceptedFruit(db, first.receipt.id, 'other')).toMatchObject({ ok: false })
  })

  it('refuses an unpicked plant, missing source BAR, foreign owner and forged identity', async () => {
    const { db } = store()
    expect(await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' })).toMatchObject({ ok: false })
    expect(await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId: 'not-a-pick' })).toMatchObject({ ok: false })
    expect(await acceptFarmFruit(store(specimen(), 'other').db,
      { gardenId: 'home', playerId: 'owner', harvestId })).toMatchObject({ ok: false })
    expect(await acceptFarmFruit(store({ ...newFarm(), harvests: [{ ...specimen().harvests[0], fromBarId: 'unknown' }] }).db,
      { gardenId: 'home', playerId: 'owner', harvestId })).toMatchObject({ ok: false })
    const legacy = { ...specimen().harvests[0], id: undefined }
    expect(await acceptFarmFruit(store({ ...newFarm(), harvests: [legacy] }).db,
      { gardenId: 'home', playerId: 'owner', harvestId })).toMatchObject({ ok: false })
  })

  it('finds a pick by identity after another harvest shifts its array position', async () => {
    const target = specimen().harvests[0]
    const earlier = { ...target, id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }
    const { db } = store({ ...newFarm(), harvests: [earlier, target] })
    expect(await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId }))
      .toMatchObject({ ok: true, receipt: { sourceKey: `home:owner:${harvestId}` } })
  })

  it('detects a changed stored receipt rather than admitting false material', async () => {
    const { db, receipts } = store()
    const result = await acceptFarmFruit(db, { gardenId: 'home', playerId: 'owner', harvestId })
    if (!result.ok) throw new Error(result.reason)
    const row = receipts.get(result.receipt.id)
    receipts.set(result.receipt.id, { ...row, material: { ...row.material, line: 'something else' } })
    expect(await resolveAcceptedFruit(db, result.receipt.id, 'owner')).toMatchObject({ ok: false })
  })
})
