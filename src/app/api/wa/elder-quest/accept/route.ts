/** POST /api/wa/elder-quest/accept { elder } — records the claim for the signed-in player (FR-014). */
import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { acceptElderQuest, knownElder } from '@/lib/elder-book-quest/offer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { elder?: unknown }
  if (!knownElder(body.elder)) return NextResponse.json({ error: 'unknown_elder' }, { status: 404 })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'sign_in' }, { status: 401 })
  const res = await acceptElderQuest(body.elder, player.id)
  if ('error' in res) return NextResponse.json(res, { status: 409 })
  return NextResponse.json(res)
}
