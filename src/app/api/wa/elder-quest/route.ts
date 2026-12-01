/** GET /api/wa/elder-quest?elder=elder-shaman — the offer. Readable when signed out (spec FR-005). */
import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { getElderState, knownElder, needsCharacter } from '@/lib/elder-book-quest/offer'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const elder = request.nextUrl.searchParams.get('elder') ?? 'elder-shaman'
  if (!knownElder(elder)) return NextResponse.json({ error: 'unknown_elder' }, { status: 404 })
  const player = await getCurrentPlayer()
  const state = await getElderState(elder, player?.id ?? null)
  const finishCharacter = player ? await needsCharacter(player.id) : false
  return NextResponse.json({ ...state, signedIn: !!player, finishCharacter })
}
