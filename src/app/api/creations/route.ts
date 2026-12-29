import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { collectiveCreations, keepCreation, myCreations, type CreationStore } from '@/lib/live/player-creations'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const store = db as unknown as CreationStore

export async function GET(req: Request) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  if (new URL(req.url).searchParams.get('scope') === 'collective') return NextResponse.json(await collectiveCreations(store), { headers })
  return NextResponse.json(await myCreations(store, player.id), { headers })
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(req.url).host) return NextResponse.json({ error: 'Cross-site creation' }, { status: 403, headers })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  const body = await req.json().catch(() => null)
  if (!body || typeof body.barId !== 'string' || typeof body.label !== 'string' || !body.recipe || typeof body.recipe !== 'object' || Array.isArray(body.recipe))
    return NextResponse.json({ error: 'BAR, label and recipe required' }, { status: 400, headers })
  const result = await keepCreation(store, player.id, body)
  return NextResponse.json(result, { status: result.ok ? 201 : result.status, headers })
}
