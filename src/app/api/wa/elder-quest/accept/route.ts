/**
 * @route POST /api/wa/elder-quest/accept
 * @entity ENCOUNTER
 * @description The player pressed Accept on the Elder's offer: record the claim against the signed-in player with the
 * existing player-quest shape, so the quest shows on that player's side of the sect quest board (FR-014). A guest's
 * accept stays in their browser; this route is called once they sign in and return, or not at all.
 * @permissions WorkAdventure room token (x-wa-token) or the session cookie; 401 otherwise.
 * @relationships PLAYER_QUEST (the existing claim shape, no new table)
 * @example POST /api/wa/elder-quest/accept { "elder": "elder-shaman" }
 * @agentDiscoverable false
 *
 * Answers: 200 { accepted: true } | 400 unknown elder | 401 not signed in (the offer is not lost: the panel keeps it)
 * | 404 no active offer (FR-013).
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { ELDER_QUEST_LINK, buildElderOffer, claimElderQuest } from '@/lib/wa/elder-quest'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ORIGIN = new URL(WA_MAP_STORAGE_PUBLIC_URL).origin
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-wa-token',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { elder?: string } | null
  const elder = body?.elder ?? ELDER_QUEST_LINK.elder
  if (elder !== ELDER_QUEST_LINK.elder) return json({ error: 'unknown elder' }, 400)

  const offer = await buildElderOffer(db)
  if (!offer) return json({ error: 'no active offer' }, 404)

  const player = await elderQuestPlayer(request, 'elder-quest-accept', db)
  if (!player) return json({ error: 'not signed in' }, 401)

  await claimElderQuest(db, { playerId: player.id, questId: offer.questId })
  return json({ accepted: true })
}
