import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { materialSoilFor, materialPick } from './material'
import { ordinarySourceId } from '@/lib/cultivation/chat/source-game'
import { readOrdinarySource } from '@/lib/cultivation/chat/native-bar'
import { playReadStored, playSayStored, recordPlayReading } from '@/lib/cultivation/chat/store'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'

export const dynamic = 'force-dynamic'
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const error = (message: string, status: number) => json({ ok: false, error: message }, status)
const gameFor = (id: unknown) => typeof id === 'string' && ordinarySourceId('bar-native-' + id) ? 'bar-native-' + id : null

// Only the player-facing offer and plot binding cross the sandbox. Never relay the replay or its private inputs.
function projection(a: PlayAnswer) {
  return { barId: a.barId, phase: a.phase, digest: a.digest, moves: a.moves, text: a.text, refused: a.refused,
    plot: a.recorded?.sourcePlot?.slot ?? null }
}

const soilFor = (playerId: string) => materialSoilFor(db, playerId)

export async function GET(req: Request) {
  const player = await getCurrentPlayer()
  if (!player) return error('Sign in to enter your Homestead.', 401)
  try {
    const id = new URL(req.url).searchParams.get('barId')
    if (id !== null) {
      const game = gameFor(id)
      if (!game || !await readOrdinarySource(db, player.id, game)) return error('BAR not found in your custody.', 404)
      return json({ ok: true, play: projection(await playReadStored(db, player.id, game)), soil: await soilFor(player.id) })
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
  if (b.action === 'material') {
    try {
      const out = await materialPick(db, player.id, { digest:b.digest, offerId:b.offerId, line:b.line })
      if (!out.ok) return error(out.error, out.status)
      return json(out)
    } catch { return error('Your Homestead is unavailable.',503) }
  }
  const game = gameFor(b.barId)
  try {
    if (!game || !await readOrdinarySource(db, player.id, game)) return error('BAR not found in your custody.', 404)
    let play: PlayAnswer
    if (b.action === 'say' && typeof b.say === 'string' && b.say.length <= 4000) {
      play = await playSayStored(db, player.id, game, b.say, b.digest, { by: 'homestead-account', sourceSeedId: b.barId })
    } else if (b.action === 'reading' && (b.when === 'before' || b.when === 'after')) {
      play = await recordPlayReading(db, player.id, game, b.digest, b.when, b.reading)
    } else return error('Unsupported cultivation act.', 400)
    return json({ ok: true, play: projection(play), soil: await soilFor(player.id) })
  } catch { return error('Your Homestead is unavailable.', 503) }
}
