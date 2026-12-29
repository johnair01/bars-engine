import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { changeCreation, readCreation, type CreationStore } from '@/lib/live/player-creations'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const store = db as unknown as CreationStore
type Context = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Context) {
  const player = await getCurrentPlayer()
  const { id } = await params
  const result = await readCreation(store, player?.id ?? null, id)
  return NextResponse.json(result, { status: result.ok ? 200 : result.status, headers })
}

export async function PATCH(req: Request, { params }: Context) {
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(req.url).host) return NextResponse.json({ error: 'Cross-site creation' }, { status: 403, headers })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  const body = await req.json().catch(() => null)
  if (!body || !(['act', 'collective'].includes(body.kind)) ||
      (body.kind === 'act' && typeof body.eventId !== 'string') ||
      (body.kind === 'collective' && typeof body.shared !== 'boolean'))
    return NextResponse.json({ error: 'Invalid creation action' }, { status: 400, headers })
  const result = await changeCreation(store, player.id, (await params).id, body)
  return NextResponse.json(result, { status: result.ok ? 200 : result.status, headers })
}
