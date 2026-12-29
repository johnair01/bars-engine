import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { readOwnedSavedSoil } from '@/lib/between/farm-store'
import { settle } from '@/lib/between/farm'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'
import { readOrdinarySource } from '@/lib/cultivation/chat/native-bar'
import { playReadStored, playSayStored, recordPlayReading } from '@/lib/cultivation/chat/store'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'
import { acceptPickedMoveFruit, resolveAcceptedFruit } from '@/lib/fruit/receipts'

export const dynamic = 'force-dynamic'
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const error = (message: string, status: number) => json({ ok: false, error: message }, status)
const gameFor = (id: unknown) => typeof id === 'string' && ordinarySourceId('bar-native-' + id) ? 'bar-native-' + id : null

// Only the player-facing offer and plot binding cross the sandbox. Never relay the replay or its private inputs.
function projection(a: PlayAnswer) {
  return { barId: a.barId, phase: a.phase, digest: a.digest, moves: a.moves, text: a.text, refused: a.refused,
    plot: a.recorded?.sourcePlot?.slot ?? null }
}

async function soilFor(playerId: string) {
  const saved = await readOwnedSavedSoil(db, playerId)
  if (!saved) return null
  const farm = settle(saved.farm, new Date().toISOString().slice(0, 10))
  return { mana: farm.mana, plots: Object.fromEntries(Object.entries(farm.slots).map(([k, s]) => [k, {
    state: s.state, barId: s.plant?.barId ?? null, ripe: s.plant?.ripe ?? false, days: s.plant?.tendedDays ?? 0,
  }])), harvests: farm.harvests.map(h => ({ id: h.id, fromBarId: h.fromBarId })) }
}

// The existing native witness/receipt is the only source of usable Development Fruit.
async function nativeFruitFor(playerId: string, barId: string) {
  const witnesses = await db.fruitMoveWitness.findMany({ where: { ownerPlayerId: playerId, sourceBarId: barId }, take: 2 })
  if (witnesses.length !== 1) return null
  const moveRecordId = witnesses[0].moveRecordId
  const row = await db.fruitReceipt.findUnique({ where: { sourceKind_sourceKey: { sourceKind: 'move-showup-picked', sourceKey: moveRecordId } }, select: { id: true } })
  const accepted = row ? await resolveAcceptedFruit(db, row.id, playerId) : null
  if (row && !accepted?.ok) return null
  return { moveRecordId, receipt: accepted?.ok ? { id: accepted.receipt.id, fruit: accepted.receipt.fruit, materialSha256: accepted.receipt.materialSha256 } : null }
}

export async function GET(req: Request) {
  const player = await getCurrentPlayer()
  if (!player) return error('Sign in to enter your Homestead.', 401)
  try {
    const id = new URL(req.url).searchParams.get('barId')
    if (id !== null) {
      const game = gameFor(id)
      if (!game || !await readOrdinarySource(db, player.id, game)) return error('BAR not found in your custody.', 404)
      return json({ ok: true, play: projection(await playReadStored(db, player.id, game)), soil: await soilFor(player.id), nativeFruit: await nativeFruitFor(player.id, id) })
    }
    const rows = await db.customBar.findMany({ where: { creatorId: player.id, type: 'insight', status: 'active',
      visibility: { in: ['private', 'campaign'] }, archivedAt: null, isSystem: false, mergedIntoId: null, claimedById: null,
      OR: [{ gardenId: null }, { gardenId: 'personal:' + player.id }] }, select: { id: true, title: true }, orderBy: { id: 'asc' } })
    const bars = rows.filter(r => gameFor(r.id))
    return json({ ok: true, bars, soil: await soilFor(player.id) })
  } catch { return error('Your Homestead is unavailable.', 503) }
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  try { if (origin && new URL(origin).origin !== new URL(req.url).origin) return error('Cross-site cultivation', 403) }
  catch { return error('Cross-site cultivation', 403) }
  const player = await getCurrentPlayer()
  if (!player) return error('Sign in to tend your Homestead.', 401)
  const b = await req.json().catch(() => null)
  if (!b || typeof b.digest !== 'string' || !/^[a-f0-9]{64}$/.test(b.digest)) return error('A current offer is required.', 400)
  const game = gameFor(b.barId)
  try {
    if (!game || !await readOrdinarySource(db, player.id, game)) return error('BAR not found in your custody.', 404)
    let play: PlayAnswer
    if (b.action === 'say' && typeof b.say === 'string' && b.say.length <= 4000) {
      play = await playSayStored(db, player.id, game, b.say, b.digest, { by: 'homestead-account', sourceSeedId: b.barId })
    } else if (b.action === 'reading' && (b.when === 'before' || b.when === 'after')) {
      play = await recordPlayReading(db, player.id, game, b.digest, b.when, b.reading)
    } else if (b.action === 'accept_fruit' && typeof b.moveRecordId === 'string') {
      play = await playReadStored(db, player.id, game)
      if (play.digest !== b.digest) return error('The BAR changed. Read it again.', 409)
      const offered = await nativeFruitFor(player.id, b.barId)
      if (!offered || offered.moveRecordId !== b.moveRecordId) return error('No matching owned native fruit is offered.', 422)
      const accepted = await acceptPickedMoveFruit(db, { playerId: player.id, moveRecordId: offered.moveRecordId })
      if (!accepted.ok) return error(accepted.reason, 422)
    } else return error('Unsupported cultivation act.', 400)
    return json({ ok: true, play: projection(play), soil: await soilFor(player.id), nativeFruit: await nativeFruitFor(player.id, b.barId) })
  } catch { return error('Your Homestead is unavailable.', 503) }
}
