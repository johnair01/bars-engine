/** A player's accepted farm fruit. Acceptance is a deliberate act after picking. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { currentPlayer, ensureHome } from '@/lib/between/store'
import { loadFarm } from '@/lib/between/farm-store'
import { acceptFarmFruit, farmHarvestKey, resolveAcceptedFruit } from '@/lib/fruit/receipts'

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
  const [farm, receipts] = await Promise.all([
    loadFarm(db, home.id, player.id),
    db.fruitReceipt.findMany({ where: { ownerPlayerId: player.id, sourceKind: 'between-farm-pick' }, orderBy: { acceptedAt: 'desc' } }),
  ])
  return NextResponse.json({
    harvests: farm.harvests.map((harvest, index) => ({ index, harvest,
      receipt: harvest.id ? receipts.find(r => r.sourceKey === farmHarvestKey(home.id, player.id, harvest.id!))?.id ?? null : null,
      acceptability: harvest.id ? 'ready' : 'legacy-source-needs-provenance' })),
  })
}

export async function POST(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to accept your fruit.' }, { status: 401 })
  const body = await req.json().catch(() => null) as { harvestId?: unknown } | null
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
