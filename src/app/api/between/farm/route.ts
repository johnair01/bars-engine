/**
 * @route GET /api/between/farm
 * @entity PLAYER
 * @description The signed-in player's private farm: the slot grid, mana, harvests. Weeds are settled against the player's local date.
 * @permissions signed-in player (bars_player_id cookie)
 * @relationships PLAYER (BetweenPrivate key "farm" on the homeroom)
 * @example GET /api/between/farm?today=2026-11-09
 * @agentDiscoverable false
 *
 * @route POST /api/between/farm
 * @description One farm act: enter, till, plant, water, ripen, reclear, pick (six-faces-council .specify/specs/bars-farm)
 * @permissions signed-in player (bars_player_id cookie)
 * @example POST /api/between/farm { "act": "till", "i": 17, "today": "2026-11-09" }
 */
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { currentPlayer, ensureHome } from '@/lib/between/store'
import { mintVibulon } from '@/actions/economy'
import * as F from '@/lib/between/farm'
import { plantSeedAct, worldAndSeeds } from '@/lib/between/farm-world-store'
import { readFarmSave, writeFarmSave } from '@/lib/between/farm-store'
import { shippedNotice } from '@/lib/founder-gate/shipped-notice'

export const dynamic = 'force-dynamic'

const localDay = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toISOString().slice(0, 10))

async function load(playerId: string) {
  const { home } = await ensureHome(playerId)
  if (!home) return null
  return await readFarmSave(db, home.id, playerId)
}

class FarmChanged extends Error {}
const changed = () => NextResponse.json({ error: 'Farm changed. Read it again.' }, { status: 409 })

export async function GET(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to bars-engine to open the farm' }, { status: 401 })
  const s = await load(player.id)
  if (!s) return NextResponse.json({ error: 'No homeroom yet' }, { status: 409 })
  const today = localDay(req.nextUrl.searchParams.get('today'))
  const farm = F.settle(s.farm, today)
  // What agents changed in this farm (farm-world-write): applied signs, notes and objects, and the not-yets. Read-only here.
  const { world, satchelSeeds } = await worldAndSeeds(db, s.gardenId, player.id).catch(() => ({ world: { changes: [], notYet: [], parcels: [] }, satchelSeeds: [] }))
  return NextResponse.json({ farm, today, shippedNotice: shippedNotice(farm), first: !s.farm.firstEntryAt, cols: F.COLS, rows: F.ROWS, world, parcels: world.parcels, satchelSeeds })
}

export async function POST(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to bars-engine to tend the farm' }, { status: 401 })
  const b = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!b || typeof b.act !== 'string') return NextResponse.json({ error: 'Name the act' }, { status: 400 })
  const s = await load(player.id)
  if (!s) return NextResponse.json({ error: 'No homeroom yet' }, { status: 409 })
  const today = localDay(b.today)
  const now = new Date().toISOString()
  const i = Number(b.i)
  const base = F.settle(s.farm, today)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  if (b.act === 'plant-seed') {
    const seedId = str(b.seedId)
    let planted: F.Farm | null = null
    const out = await plantSeedAct(fn => db.$transaction(tx => fn(tx)), s.gardenId, player.id, seedId, async (tx, seed) => {
      // Read the farm inside the transaction so two tabs cannot plant the same seed twice.
      const observed = await readFarmSave(tx, s.gardenId, player.id)
      const pr = F.plant(F.settle(observed.farm, today), i, seed.captureId, seed.label, now, today)
      if (!pr.ok) return { ok: false, why: pr.why }
      if (!await writeFarmSave(tx, observed, pr.farm)) throw new FarmChanged()
      planted = pr.farm
      return { ok: true }
    }).catch(error => {
      if (error instanceof FarmChanged) return { ok: false as const, why: 'Farm changed. Read it again.' }
      throw error
    })
    if (!out.ok || !planted) return NextResponse.json({ error: out.why ?? 'That did not work', farm: base }, { status: 422 })
    const sat = await worldAndSeeds(db, s.gardenId, player.id)
    return NextResponse.json({ farm: planted, mint: 0, harvest: null, satchelSeeds: sat.satchelSeeds })
  }
  if (b.act === 'pick') {
    // Assign the pick its own identity; replanting or another writer cannot
    // turn an array position into a different fruit's source identity.
    const harvestId = randomUUID()
    let picked: F.Result
    try {
      picked = await db.$transaction(async tx => {
        const observed = await readFarmSave(tx, s.gardenId, player.id)
        const current = F.settle(observed.farm, today)
        const result = F.pick(current, i, today, harvestId)
        if (!result.ok) return result
        const credited = { ...result, farm: F.credit(result.farm, result.mint, today) }
        if (!await writeFarmSave(tx, observed, credited.farm)) throw new FarmChanged()
        return credited
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (error) {
      if (error instanceof FarmChanged || (error as { code?: string }).code === 'P2034') {
        return NextResponse.json({ error: 'Farm changed while picking. Read it again.' }, { status: 409 })
      }
      throw error
    }
    if (!picked.ok) return NextResponse.json({ error: picked.why, farm: picked.farm }, { status: 422 })
    await mintVibulon(player.id, picked.mint, { source: 'farm', id: `farm-${i}-${today}`, title: 'Farm harvest' })
    return NextResponse.json({ farm: picked.farm, mint: picked.mint, harvest: picked.harvest })
  }
  let r: F.Result
  switch (b.act) {
    case 'enter': r = { farm: F.enter(base, now), ok: true, mint: 0 }; break
    case 'till': r = F.till(base, i, now); break
    case 'plant': {
      const barId = str(b.barId)
      const row = barId && !F.isTypedSeedId(barId) ? await db.customBar.findUnique({ where: { id: barId }, select: { creatorId: true, status: true, archivedAt: true, type: true } }) : null
      if (barId && !F.canPlantBar(barId, player.id, row)) return NextResponse.json({ error: 'That BAR is not one you hold', farm: base }, { status: 422 })
      r = F.tillAndPlant(base, i, barId, str(b.line), now, today, b.crop)
      break
    }
    case 'water': r = F.water(base, i, typeof b.aligned === 'string' && b.aligned ? { aligned: b.aligned } : 'mana', today); break
    case 'ripen': r = F.ripen(base, i, str(b.line), today); break
    case 'reclear': r = F.reclear(base, i, str(b.line), today); break
    case 'satchel': r = F.setSatchel(base, b.ids); break
    default: return NextResponse.json({ error: 'Unknown act' }, { status: 400 })
  }
  if (!r.ok) return NextResponse.json({ error: r.why, farm: base }, { status: 422 })
  r = { ...r, farm: F.credit(r.farm, r.mint, today) }
  if (!await writeFarmSave(db, s, r.farm)) return changed()
  if (r.mint > 0) {
    const title = b.act === 'reclear' ? 'Farm return' : 'Farm aligned action'
    await mintVibulon(player.id, r.mint, { source: 'farm', id: `farm-${i}-${today}`, title })
  }
  return NextResponse.json({ farm: r.farm, mint: r.mint, harvest: r.harvest ?? null })
}
