/** POST /api/wa/elder-quest/note { elder, text } — saves the player's words as a BAR (FR-017). */
import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { knownElder, saveElderNote } from '@/lib/elder-book-quest/offer'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { elder?: unknown; text?: unknown }
  if (!knownElder(body.elder)) return NextResponse.json({ error: 'unknown_elder' }, { status: 404 })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'sign_in' }, { status: 401 })
  const res = await saveElderNote(body.elder, player.id, body.text)
  if ('error' in res) return NextResponse.json(res, { status: res.error === 'not_accepted' ? 409 : 400 })
  return NextResponse.json(res)
}
