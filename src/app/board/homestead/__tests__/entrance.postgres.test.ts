import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Prisma, PrismaClient } from '@prisma/client'
import { plantedHome } from '@/lib/between/rules'
import { enter, newFarm, STARTING_MANA, till } from '@/lib/between/farm'
import { ensureOwnerHomeRecord, initializeOwnerHomestead, readHomesteadEntrance, readFarmSave, saveFarm } from '@/lib/between/farm-store'
const auth = vi.hoisted(() => ({ player: null as { id: string } | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => auth.player }))
vi.mock('@/lib/db', async () => ({ db: new (await import('@prisma/client')).PrismaClient() }))
import { db } from '@/lib/db'
import { POST } from '../enter/route'

const local = process.env.BARS_HOMESTEAD_ENTRANCE_DB_TEST === '1'
const otherDb = new PrismaClient()
const ids: string[] = []
const actor = () => {
  const id = 'homestead-entrance-test-' + randomUUID()
  ids.push(id)
  return id
}
const home = (owner: string, member = owner) => db.betweenGarden.create({
  data: {
    startedById: owner, inviteToken: randomUUID(),
    data: plantedHome(owner) as Prisma.InputJsonValue,
    members: { create: { playerId: member } },
  },
  select: { id: true },
})
const owned = (owner: string) => db.betweenGarden.findMany({
  where: { startedById: owner, data: { path: ['kind'], equals: 'home' } },
  include: { members: true },
})
const submit = (owner: string) => {
  auth.player = { id: owner }
  return POST(new Request('https://example.test/board/homestead/enter', {
    method: 'POST',
    headers: { origin: 'https://example.test' },
    body: new URLSearchParams(),
  }))
}

describe.skipIf(!local)('canonical Homestead first entry — disposable local PostgreSQL', () => {
  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('local database only')
  })
  afterEach(async () => {
    await db.betweenGarden.deleteMany({ where: { startedById: { in: ids.splice(0) } } })
    auth.player = null
  })
  afterAll(async () => {
    await db.$disconnect()
    await otherDb.$disconnect()
  })
  it('GET-side read is silent; concurrent POST and legacy first entry register exactly one owner home and empty saved soil', async () => {
    const owner = actor()
    expect(await readHomesteadEntrance(db, owner)).toEqual({ status: 'needs-home' })
    expect(await owned(owner)).toHaveLength(0)
    const [response, native, legacy] = await Promise.all([
      submit(owner),
      initializeOwnerHomestead(otherDb, owner),
      ensureOwnerHomeRecord(otherDb, owner),
    ])
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('https://example.test/board/homestead')
    const rows = await owned(owner)
    expect(rows).toHaveLength(1)
    const homeId = rows[0].id
    expect(native).toEqual({ status: 'ready', homeId })
    expect(legacy).toEqual({ status: 'owned', homeId })
    expect(rows[0].members.map(r => r.playerId)).toEqual([owner])
    const first = await readFarmSave(db, homeId, owner)
    expect(first.revision).not.toBeNull()
    expect(first.farm.firstEntryAt).not.toBeNull()
    expect(first.farm.mana).toBe(STARTING_MANA)
    expect(first.farm.slots).toEqual({})
    expect(first.farm.harvests).toEqual([])
    expect(await readHomesteadEntrance(otherDb, owner)).toEqual({ status: 'ready', homeId })
    // Double submission/reload cannot write or stamp the saved row again.
    await Promise.all([submit(owner), initializeOwnerHomestead(otherDb, owner)])
    expect(await readFarmSave(otherDb, homeId, owner)).toEqual(first)
    expect(await owned(owner)).toHaveLength(1)
  })
  it('initializes an existing registered home without replacing the home', async () => {
    const owner = actor()
    const created = await home(owner)
    expect(await readHomesteadEntrance(db, owner)).toEqual({ status: 'needs-soil', homeId: created.id })
    expect((await readFarmSave(db, created.id, owner)).revision).toBeNull()
    expect((await submit(owner)).headers.get('location')).toBe('https://example.test/board/homestead')
    expect(await readHomesteadEntrance(db, owner)).toEqual({ status: 'ready', homeId: created.id })
    expect((await owned(owner)).map(r => r.id)).toEqual([created.id])
  })
  it('preserves a pre-existing farm with a real tilled soil slot byte-for-byte and revision-for-revision', async () => {
    const owner = actor(), created = await home(owner), now = new Date().toISOString()
    const farm = till(enter(newFarm(), now), 3, now).farm
    await saveFarm(db, created.id, owner, farm)
    const before = await readFarmSave(db, created.id, owner)
    expect(Object.keys(before.farm.slots)).toContain('3')
    expect(await initializeOwnerHomestead(otherDb, owner)).toEqual({ status: 'ready', homeId: created.id })
    expect(await readFarmSave(otherDb, created.id, owner)).toEqual(before)
  })
  it('refuses a foreign home membership, does not create an owner home or alter foreign soil', async () => {
    const owner = actor(), foreign = actor(), created = await home(foreign, owner)
    await saveFarm(db, created.id, foreign, newFarm())
    const before = await readFarmSave(db, created.id, foreign)
    expect(await readHomesteadEntrance(db, owner)).toEqual({ status: 'blocked' })
    expect((await submit(owner)).headers.get('location')).toContain('entrance=blocked')
    expect(await ensureOwnerHomeRecord(otherDb, owner)).toEqual({ status: 'blocked' })
    expect(await owned(owner)).toHaveLength(0)
    expect(await readFarmSave(db, created.id, foreign)).toEqual(before)
  })
  it('refuses ambiguous duplicate owner homes without guessing or initializing a soil row', async () => {
    const owner = actor()
    const [first, second] = await Promise.all([home(owner), home(owner)])
    expect(await readHomesteadEntrance(db, owner)).toEqual({ status: 'blocked' })
    expect(await initializeOwnerHomestead(otherDb, owner)).toEqual({ status: 'blocked' })
    expect(await ensureOwnerHomeRecord(db, owner)).toEqual({ status: 'blocked' })
    expect((await readFarmSave(db, first.id, owner)).revision).toBeNull()
    expect((await readFarmSave(db, second.id, owner)).revision).toBeNull()
    expect(await owned(owner)).toHaveLength(2)
  })
  it('refuses a malformed owner home membership and never creates a replacement', async () => {
    const owner = actor(), foreign = actor(), created = await home(owner, foreign)
    expect(await initializeOwnerHomestead(db, owner)).toEqual({ status: 'blocked' })
    expect((await readFarmSave(db, created.id, owner)).revision).toBeNull()
    expect(await owned(owner)).toHaveLength(1)
  })
})
