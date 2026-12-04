/**
 * @route POST /api/wa/elder-quest/note
 * @entity BAR
 * @description The player's "Write what changed" note becomes their own BAR: private, the text unchanged, no form
 * fields beyond the note, linked to the quest (FR-017). Nation and archetype never block it (FR-019, Wendell's steer
 * and `ebq-no-nation-1`). A guest who presses save is sent to sign-in with the note held in their browser, and this
 * route saves it when they return.
 * @permissions WorkAdventure room token (x-wa-token) or the session cookie; 401 otherwise.
 * @relationships CUSTOMBAR (the BAR), PLAYER_QUEST (the claim rides along, FR-014)
 * @example POST /api/wa/elder-quest/note { "elder": "elder-shaman", "text": "..." }
 * @agentDiscoverable false
 *
 * Answers: 200 { barId } | 400 empty note or unknown elder | 401 not signed in | 404 no active offer (FR-013).
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { ELDER_QUEST_LINK, buildElderOffer, saveElderQuestNote } from '@/lib/wa/elder-quest'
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
  const body = (await request.json().catch(() => null)) as { elder?: string; text?: string; requestId?: string } | null
  const elder = body?.elder ?? ELDER_QUEST_LINK.elder
  if (elder !== ELDER_QUEST_LINK.elder) return json({ error: 'unknown elder' }, 400)
  const text = String(body?.text ?? '')

  const offer = await buildElderOffer(db)
  if (!offer) return json({ error: 'no active offer' }, 404)

  const player = await elderQuestPlayer(request, 'elder-quest-note', db)
  if (!player) return json({ error: 'not signed in' }, 401)

  const out = await saveElderQuestNote(db, {
    playerId: player.id,
    text,
    questId: offer.questId,
    title: offer.card.keep.barTitle,
    elder,
    requestId: body?.requestId,
  })
  if (out.error) return json({ error: out.error }, out.conflict ? 409 : 400)
  return json({ barId: out.barId })
}
