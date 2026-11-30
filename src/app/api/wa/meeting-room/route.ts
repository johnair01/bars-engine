/**
 * @route GET|POST /api/wa/meeting-room
 * @entity WA_MEETING_ROOM
 * @description The switch for the Heaven Sect court's one meeting room. GET says whether it is booked (the map script and
 * the NPC bot read it). POST turns it on or off; only an admin may, proven by the WorkAdventure room token.
 * @permissions GET public; POST admin via WA.player.userRoomToken (WA_ROOM_TOKEN_SECRET)
 * @example POST /api/wa/meeting-room { "room": "founders-hall", "on": true, "title": "Recording", "minutes": 90, "userRoomToken": "<jwt>" }
 *
 * Answers: 200 { room, on, title, until, jitsiRoom } | 400 bad body or unknown room | 401 bad token | 403 not an admin | 404 no player.
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { MEETING_ROOMS, canToggleMeeting, meetingState, parseToggle } from '@/lib/wa/meeting-room'
import { findPlayerByIdentifier, playerNotFoundResponse } from '@/lib/wa/player-lookup'
import { userIdentifierFromRoomToken } from '@/lib/wa/room-token'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ORIGIN = new URL(WA_MAP_STORAGE_PUBLIC_URL).origin
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: NextRequest) {
  const room = request.nextUrl.searchParams.get('room') ?? 'founders-hall'
  if (!MEETING_ROOMS[room]) return json({ error: 'unknown room' }, 400)
  const row = await db.waMeetingRoom.findUnique({ where: { id: room } })
  return json(meetingState(room, row))
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const room = typeof body?.room === 'string' ? body.room : 'founders-hall'
  if (!MEETING_ROOMS[room]) return json({ error: 'unknown room' }, 400)
  const toggle = parseToggle(body)
  if (!toggle.ok) return json({ error: toggle.error }, 400)

  const who = userIdentifierFromRoomToken(body?.userRoomToken)
  if (!who.ok) return json({ error: who.error }, who.status)

  const found = await findPlayerByIdentifier(who.userIdentifier, { id: true }, 'meeting-room')
  const player = found
    ? await db.player.findUnique({
        where: { id: found.id },
        select: { id: true, name: true, roles: { select: { role: { select: { key: true } } } } },
      })
    : null
  if (!player) {
    const r = playerNotFoundResponse(who.userIdentifier)
    return new Response(r.body, { status: 404, headers: { ...cors, 'Content-Type': 'application/json' } })
  }
  if (!canToggleMeeting(player)) return json({ error: 'only an admin switches the meeting room' }, 403)

  const until = toggle.on && toggle.minutes ? new Date(Date.now() + toggle.minutes * 60_000) : null
  const data = { on: toggle.on, title: toggle.on ? toggle.title : null, until, updatedBy: player.id }
  const row = await db.waMeetingRoom.upsert({ where: { id: room }, create: { id: room, ...data }, update: data })
  return json(meetingState(room, row))
}
