/**
 * @route GET /api/wa/elder-quest
 * @entity CHARACTER
 * @description The Shaman Elder's offer for a WorkAdventure player: the quest, her scripted lines, whether this
 * player has accepted, and whether their character is still half-written. Called by the map script and the panel.
 * @permissions WorkAdventure room token (x-wa-token) or the session cookie; neither means a guest, who still reads
 * the offer (FR-005, spec elder-book-quest).
 * @relationships QUEST (CustomBar), PLAYER
 * @example GET /api/wa/elder-quest?elder=elder-shaman
 * @agentDiscoverable false
 *
 * Answers: 200 { elder, offer: null | { questId, title, sectLines[], writtenAheadLine, bookWords, placeholderLines },
 * accepted, noted, characterIncomplete, authenticated }. No active quest offers nothing and shows no error (FR-013).
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { ELDER_QUEST_LINK, buildElderQuestState } from '@/lib/wa/elder-quest'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The map script runs on the box's origin and calls us from the browser.
const ORIGIN = new URL(WA_MAP_STORAGE_PUBLIC_URL).origin
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-wa-token',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: NextRequest) {
  const elder = request.nextUrl.searchParams.get('elder') ?? ELDER_QUEST_LINK.elder
  if (elder !== ELDER_QUEST_LINK.elder) return json({ error: 'unknown elder' }, 400)

  const player = await elderQuestPlayer(request, 'elder-quest', db)
  const state = await buildElderQuestState(db, player ? { playerId: player.id } : null, player ?? null)
  return json({ elder, ...state })
}
