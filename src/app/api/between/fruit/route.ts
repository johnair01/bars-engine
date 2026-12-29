/** A player's accepted farm fruit. Acceptance is a deliberate act after picking. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { currentPlayer, ensureHome } from '@/lib/between/store'
import { loadFarm } from '@/lib/between/farm-store'
import { acceptFarmFruit, acceptPickedMoveFruit, farmHarvestKey, resolveAcceptedFruit } from '@/lib/fruit/receipts'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to see your fruit.' }, { status: 401 })
  const id = req.nextUrl.searchParams.get('id')
  if (id) {
    const result = await resolveAcceptedFruit(db, id, player.id)
    return result.ok ? NextResponse.json(result.receipt) : NextResponse.json({ error: result.reason }, { status: 404 })
  }
  const { home } = await ensureHome(player.id)
  if (!home) return NextResponse.json({ error: 'No homeroom yet.' }, { status: 409 })
  const [farm, receipts, moves] = await Promise.all([
    loadFarm(db, home.id, player.id),
    db.fruitReceipt.findMany({ where: { ownerPlayerId: player.id }, orderBy: { acceptedAt: 'desc' } }),
    db.fruitMoveWitness.findMany({ where: { ownerPlayerId: player.id }, orderBy: { createdAt: 'desc' } }),
  ])
  const bySource = new Map(receipts.map(r => [`${r.sourceKind}/${r.sourceKey}`, r.id]))
  return NextResponse.json({
    harvests: farm.harvests.map((harvest, index) => ({ index, harvest,
      receipt: harvest.id ? bySource.get(`between-farm-pick/${farmHarvestKey(home.id, player.id, harvest.id)}`) ?? null : null,
      acceptability: harvest.id ? 'ready' : 'legacy-source-needs-provenance' })),
    moves: moves.map(move => ({ moveRecordId: move.moveRecordId, sourceBarId: move.sourceBarId,
      receipt: bySource.get(`move-showup-picked/${move.moveRecordId}`) ?? null })),
  })
}

export async function POST(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to accept your fruit.' }, { status: 401 })
  const body = await req.json().catch(() => null) as { harvestId?: unknown; moveRecordId?: unknown } | null
  if (body && typeof body.moveRecordId === 'string') {
    const result = await acceptPickedMoveFruit(db, { playerId: player.id, moveRecordId: body.moveRecordId })
    return result.ok ? NextResponse.json({ receipt: result.receipt, replayed: result.replayed }, { status: result.replayed ? 200 : 201 }) :
      NextResponse.json({ error: result.reason }, { status: 422 })
  }
  if (!body || typeof body.harvestId !== 'string') {
    return NextResponse.json({ error: 'A stored harvest identity is required.' }, { status: 400 })
  }
  const { home } = await ensureHome(player.id)
  if (!home) return NextResponse.json({ error: 'No homeroom yet.' }, { status: 409 })
  const result = await acceptFarmFruit(db, { gardenId: home.id, playerId: player.id,
    harvestId: body.harvestId })
  return result.ok ? NextResponse.json({ receipt: result.receipt, replayed: result.replayed }, { status: result.replayed ? 200 : 201 }) :
    NextResponse.json({ error: result.reason }, { status: 422 })
}
