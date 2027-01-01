import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { materialSoilFor, materialPick } from './material'
import { repairAdventureFor, repairAdventureView, repairAdventurePick } from './repair-adventure'
import { ordinarySourceId, isHomesteadPlacementOffer, requestsHiddenHomesteadPlacement, HOMESTEAD_PLACEMENT_REFUSAL } from '@/lib/cultivation/chat/source-game'
import { readOrdinarySource, ordinarySourceRevision } from '@/lib/cultivation/chat/native-bar'
import { playReadStored, playSayStored, recordPlayReading } from '@/lib/cultivation/chat/store'
import { enterScene, stepScene, recoverSceneStep, beginScenePlacement, cancelScenePlacement, readScenePlacement, sceneState } from '@/lib/homestead/scene-authority'
import { readOwnedSavedSoil } from '@/lib/between/farm-store'
import type { PlayAnswer } from '@/lib/cultivation/chat/play'
import { acceptPickedMoveFruit, resolveAcceptedFruit } from '@/lib/fruit/receipts'

export const dynamic = 'force-dynamic'
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const error = (message: string, status: number) => json({ ok: false, error: message }, status)
const gameFor = (id: unknown) => typeof id === 'string' && ordinarySourceId('bar-native-' + id) ? 'bar-native-' + id : null

// Only the player-facing offer and plot binding cross the sandbox. Never relay the replay or its private inputs.
function projection(a: PlayAnswer) {
  // Never advertise a numeric Between placement as an actionable scene offer.
  // Preserve offer numbers so an existing Inspect selection cannot become another act.
  const moves = a.moves.filter(m => !isHomesteadPlacementOffer(m))
  const text = moves.length === a.moves.length ? a.text : 'Placement is unavailable through numeric replies. Walk to this plot and use its scene action.'
  // These are candidates, never a remote action. Act must enter the server-owned scene receiver at a legal stance.
  const placementCandidates = a.moves.filter(isHomesteadPlacementOffer).map(m => ({ id:m.id, line:m.line }))
  return { barId: a.barId, phase: a.phase, digest: a.digest, moves, placementCandidates, text, refused: a.refused, observation: a.observation,
    plot: a.recorded?.sourcePlot?.slot ?? null }
}

const soilFor = (playerId: string) => materialSoilFor(db, playerId)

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
      return json({ ok: true, play: projection(await playReadStored(db, player.id, game)), soil: await soilFor(player.id), nativeFruit: await nativeFruitFor(player.id, id), repairAdventure: repairAdventureView(await repairAdventureFor(player.id, id)) })
    }
    const rows = await db.customBar.findMany({ where: { creatorId: player.id, status: 'active',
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
  if (b?.action === 'scene') {
    try {
      const answer = (r: { ok: boolean; status?: number }) => json(r, r.ok ? 200 : r.status ?? 409)
      if (b.op === 'enter') return answer(await enterScene(db, player.id))
      if (b.op === 'step') return answer(await stepScene(db, player.id, b.session, b.direction, b.expectedTick))
      if (b.op === 'recover_step') return answer(await recoverSceneStep(db, player.id, b.session, b.expectedTick))
      if (b.op === 'cancel') return answer(await cancelScenePlacement(db, player.id, b.session, b.event))
      if (b.op === 'begin') {
        const game = gameFor(b.barId), soil = await readOwnedSavedSoil(db, player.id)
        const source = game ? await readOrdinarySource(db, player.id, game) : null
        if (!game || !source || !soil) return error('BAR or saved soil not found in your custody.', 404)
        const play = await playReadStored(db, player.id, game)
        if (play.digest !== b.digest || !Number.isSafeInteger(b.slot) || !['till','plant'].includes(b.act) ||
            !play.moves.some(m => m.id === (b.act === 'till' ? 'till' : 'plant:' + b.slot))) return error('Inspect the current placement candidate first.',409)
        return answer(await beginScenePlacement(db,player.id,b.session,{act:b.act,slot:b.slot,barId:source.id,digest:play.digest,sourceRevision:ordinarySourceRevision(source),soilRevision:soil.revision.toISOString()}))
      }
      if (b.op === 'finish') {
        const selected = await readScenePlacement(db,player.id,b.session,b.event)
        if (!selected) return error('The exact scene clip has not landed or is no longer current.',409)
        const game = gameFor(selected.barId)
        if (!game) return error('BAR not found.',404)
        const {intent}=selected
        const play=await playSayStored(db,player.id,game,intent.act==='till'?'till: '+(intent.slot+1):'plant:'+intent.slot,intent.digest,{by:'homestead-scene',sourceSeedId:selected.barId,scenePlacement:intent})
        return json({ok:!play.refused,...(play.refused?{error:play.refused}:{}),play:projection(play),soil:await soilFor(player.id),nativeFruit:await nativeFruitFor(player.id,selected.barId),scene:await sceneState(db,player.id,b.session)},play.refused?409:200)
      }
      return error('Unsupported scene action.',400)
    } catch { return error('Your Homestead scene is unavailable.',503) }
  }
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
    if (b.action === 'enter_repair' || b.action === 'resume_repair' || b.action === 'return_repair') {
      const repair = await repairAdventurePick(player.id, b.barId, b.digest, b.action)
      return json(repair, repair.ok ? 200 : repair.status)
    }
    let play: PlayAnswer
    if (b.action === 'say' && typeof b.say === 'string' && b.say.length <= 4000) {
      // Read the same authoritative offer list used by GET. Reject its hidden
      // placement ids and numbers before any write receiver sees the request.
      // The store keeps its independent placement and revision guards for races.
      const current = await playReadStored(db, player.id, game)
      if (requestsHiddenHomesteadPlacement(b.say, current.moves)) {
        const refused = current.digest === b.digest ? HOMESTEAD_PLACEMENT_REFUSAL :
          'This BAR changed since you last saw it. Here is where it stands now.'
        play = { ...current, refused }
      } else {
        play = await playSayStored(db, player.id, game, b.say, b.digest, { by: 'homestead-account', sourceSeedId: b.barId })
      }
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
