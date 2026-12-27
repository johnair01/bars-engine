/**
 * @route GET,POST /api/between/:gardenId/events
 * @entity PLAYER
 * @description The Between's append-only event list for Manifestation: read it whole, or add one event at the next place
 * @permissions a member of the garden
 * @relationships PLAYER (BetweenGarden, BetweenMember, BetweenEvent)
 * @example POST /api/between/clx.../events { "event": { "seq": 3, "kind": "quest-yes", "by": "test-player-a", "questId": "quest:twined:1" } }
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { currentPlayer } from '@/lib/between/store'
import { appendEvent, loadEvents } from '@/lib/between/event-store'

export const dynamic = 'force-dynamic'

const MAX_BYTES = 12_000

async function member(gardenId: string) {
  const player = await currentPlayer()
  if (!player) return { res: NextResponse.json({ error: 'Sign in to bars-engine to tend the garden', code: 'unauthenticated' }, { status: 401 }) }
  const m = await db.betweenMember.findUnique({ where: { gardenId_playerId: { gardenId, playerId: player.id } } })
  if (!m) return { res: NextResponse.json({ error: 'There is no garden here', code: 'not_found' }, { status: 404 }) }
  return { player }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ gardenId: string }> }) {
  const { gardenId } = await params
  const who = await member(gardenId)
  if (!who.player) return who.res
  return NextResponse.json({ ok: true, events: await loadEvents(db, gardenId) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ gardenId: string }> }) {
  const { gardenId } = await params
  const who = await member(gardenId)
  if (!who.player) return who.res
  const raw = await req.text()
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: 'That is too long to set down', code: 'invalid_argument' }, { status: 413 })
  let body: { event?: unknown }
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Send JSON', code: 'invalid_argument' }, { status: 400 }) }
  const r = await appendEvent(db, gardenId, who.player.id, body.event)
  if (r.ok) return NextResponse.json({ ok: true, seq: r.seq })
  const status = r.why === 'conflict' ? 409 : 400
  return NextResponse.json({ error: r.line, code: r.why === 'conflict' ? 'conflict' : 'invalid_argument', have: r.have }, { status })
}
