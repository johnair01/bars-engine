/**
 * @route GET /api/player-drive/assets/[id]
 * @description Private retrieval: re-reads the PNG from the owner's Drive and checks its sha256.
 * @permissions asset owner only. Never public, never cached by shared caches.
 */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { liveDeps } from '@/lib/player-drive/deps'
import { AttachError, retrieveDrivePng } from '@/lib/player-drive/attach'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  const { id } = await params
  const asset = await db.asset.findUnique({
    where: { id },
    select: { ownerId: true, type: true, metadataJson: true },
  })
  if (!asset) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  let d
  try {
    d = liveDeps(new URL(request.url).origin)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 })
  }
  try {
    const bytes = await retrieveDrivePng(d, player.id, asset)
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    if (e instanceof AttachError) return NextResponse.json({ error: e.message }, { status: e.status })
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
