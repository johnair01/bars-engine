/**
 * Who is asking: the panel's and the map script's identity resolution for the
 * elder-quest routes (FR-001, FR-003). Primary is WorkAdventure's
 * `userRoomToken` (the JWT the box signs, verified with `WA_ROOM_TOKEN_SECRET`,
 * the same identity the quest payout proves); the session cookie
 * (`bars_player_id`) is the fallback for a panel opened outside the frame.
 * Neither means a guest: the offer stays readable (FR-005).
 */
import { cookies } from 'next/headers'
import { userIdentifierFromRoomToken } from './room-token'
import type { PrismaClient } from '@prisma/client'
import { findPlayerByIdentifier } from './player-lookup'

const PLAYER_SELECT = { id: true, nationId: true, archetypeId: true } as const

export type ElderPlayer = { id: string; nationId: string | null; archetypeId: string | null }

export async function elderQuestPlayer(
  request: Request,
  route: string,
  db: PrismaClient,
): Promise<ElderPlayer | null> {
  const header = request.headers.get('x-wa-token') ?? undefined
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || undefined
  const token = header || bearer
  if (token) {
    const who = userIdentifierFromRoomToken(token)
    if (!who.ok) return null
    return findPlayerByIdentifier(who.userIdentifier, PLAYER_SELECT, route, db)
  }
  const cookieStore = await cookies()
  const pid = cookieStore.get('bars_player_id')?.value
  if (!pid) return null
  return db.player.findUnique({ where: { id: pid }, select: PLAYER_SELECT })
}
