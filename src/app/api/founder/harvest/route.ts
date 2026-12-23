/**
 * @route GET /api/founder/harvest
 * @entity PLAYER
 * @description The first harvest as the player stands in it: the quest state and the common pot. The pot shows crops and days, never a player.
 * @permissions signed-in player (bars_player_id cookie)
 * @agentDiscoverable false
 *
 * @route POST /api/founder/harvest
 * @description The player's own taps (ffl-basket-meet-1, Wendell answered A, 2026-11-29): {"act":"basket"} takes the basket the Diplomat Elder offered; {"act":"pot"} carries the ripe harvest to the common pot and finishes the quest. Carrying is safe to repeat; a second basket tap is refused with its reason.
 * @permissions signed-in player (bars_player_id cookie)
 * @example POST /api/founder/harvest {"act":"basket"}
 */
import { NextRequest, NextResponse } from 'next/server'
import { currentPlayer } from '@/lib/between/store'
import { loadQuestFor, takeBasket } from '@/lib/founder-gate/quest-state-server'
import { carryToPot, readPot } from '@/lib/founder-gate/pot-server'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET() {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to bars-engine to open the first harvest' }, { status: 401 })
  const [quest, pot] = await Promise.all([loadQuestFor(player.id), readPot()])
  return NextResponse.json({ quest: { state: quest.state, offerer: quest.offerer }, pot }, { headers: NO_STORE })
}

export async function POST(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to bars-engine to take the first harvest' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as { act?: unknown } | null
  if (b?.act === 'basket') {
    const r = await takeBasket(player.id)
    return NextResponse.json({ ok: r.ok, why: r.why, quest: { state: r.record.state } }, { status: r.ok ? 200 : 422, headers: NO_STORE })
  }
  if (b?.act === 'pot') {
    const r = await carryToPot(player.id)
    return NextResponse.json(r, { status: r.ok ? 200 : 422, headers: NO_STORE })
  }
  return NextResponse.json({ error: 'act: "basket" or "pot"' }, { status: 400 })
}
