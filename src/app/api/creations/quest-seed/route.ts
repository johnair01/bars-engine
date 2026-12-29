import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { awardCommonsSeed, readCommonsSeed, type CommonsSeedStore } from '@/lib/live/commons-first-adventure-seed'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const store = db as unknown as CommonsSeedStore

export async function GET() {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  const result = await readCommonsSeed(store, player.id)
  return NextResponse.json(result, { status: result.ok ? 200 : result.status, headers })
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(req.url).host) return NextResponse.json({ error: 'Cross-site seed' }, { status: 403, headers })
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })
  const body = await req.json().catch(() => null)
  if (!body || body.quest !== 'commons-first-forging' || typeof body.intention !== 'string')
    return NextResponse.json({ error: 'Quest response required' }, { status: 400, headers })
  const result = await awardCommonsSeed(store, player.id, body.intention)
  return NextResponse.json(result, { status: result.ok ? 201 : result.status, headers })
}
