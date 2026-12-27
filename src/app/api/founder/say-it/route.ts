/**
 * @route POST /api/founder/say-it
 * @entity PLAYER
 * @description The player says, in their own words, that they did the act of a seed: {"seed":"Raise Awareness","line":"told my sister"}. The line plants a second crop on their own farm (family from their packet, form from the seed). Safe to repeat: the same seed twice plants once. It never writes the shared shipped count (H-say-it).
 * @permissions signed-in player (bars_player_id cookie)
 * @agentDiscoverable false
 * @example POST /api/founder/say-it {"seed":"Raise Awareness","line":"told my sister"}
 */
import { NextRequest, NextResponse } from 'next/server'
import { currentPlayer } from '@/lib/between/store'
import { saySeedDone } from '@/lib/founder-gate/say-it-server'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  const player = await currentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to bars-engine to say it' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as { seed?: unknown; line?: unknown } | null
  if (typeof b?.seed !== 'string' || typeof b?.line !== 'string') return NextResponse.json({ error: 'seed and line, both words' }, { status: 400 })
  const r = await saySeedDone({ playerId: player.id, domain: b.seed, line: b.line })
  return NextResponse.json(r, { status: r.ok ? 200 : 422, headers: NO_STORE })
}
