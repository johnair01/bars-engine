/**
 * @route POST /api/player-drive/attach
 * @description Attach a PNG the player picked in their own Drive to a BAR they own.
 * @params barId:string, fileId:string (JSON body)
 * @permissions authenticated player, BAR creator
 */
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { AttachError, attachDrivePng } from '@/lib/player-drive/attach'

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return new Response(null, { status: 403 })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  let body: { barId?: unknown; fileId?: unknown; capture?: boolean }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (!body || typeof body.barId !== 'string' || typeof body.fileId !== 'string') {
    return NextResponse.json({ error: 'barId and fileId are required' }, { status: 400 })
  }
  let d
  try {
    d = liveDeps(new URL(request.url).origin)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 })
  }
  try {
    return NextResponse.json(await attachDrivePng(d, player.id, { barId: body.barId, fileId: body.fileId, capture: body.capture === true }))
  } catch (e) {
    if (e instanceof AttachError) return NextResponse.json({ error: e.message }, { status: e.status })
    return NextResponse.json({ error: 'Drive read failed' }, { status: 502 })
  }
}
