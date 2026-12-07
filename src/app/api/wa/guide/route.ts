/**
 * @route GET|POST /api/wa/guide
 * @entity BAR
 * @description The village guides' link to a player's real BARs (look pg-guide-look-1, answer A). GET reads the guide
 * state: this player's BARs by place (hand, plot, bloomed), free plots, the Patreon campaign count and the Chapter 1 link
 * once the player has bloomed a BAR. POST { action: 'capture'|'plant'|'tend'|'quest', text?, barId?, goal? (hours|books|tour, required to plant) } does one move.
 * @permissions WorkAdventure room token (x-wa-token) or the session cookie; a guest reads the campaign count only and
 * every POST answers 401.
 * @relationships BAR (CustomBar), PLAYER
 * @example POST /api/wa/guide { "action": "capture", "text": "I keep avoiding telling people about my project" }
 * @agentDiscoverable false
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { WA_MAP_STORAGE_PUBLIC_URL } from '@/lib/wa/config'
import { elderQuestPlayer } from '@/lib/wa/elder-quest-identity'
import { captureBar, guideState, plantBar, takeQuest, tendBar } from '@/lib/wa/guide'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ORIGIN = new URL(WA_MAP_STORAGE_PUBLIC_URL).origin
const cors = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-wa-token',
  Vary: 'Origin',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: NextRequest) {
  const player = await elderQuestPlayer(request, 'guide', db)
  return json(await guideState(db, player?.id ?? null))
}

export async function POST(request: NextRequest) {
  const player = await elderQuestPlayer(request, 'guide', db)
  if (!player) return json({ ok: false, error: 'not signed in' }, 401)
  const body = (await request.json().catch(() => null)) as { action?: string; text?: string; barId?: string; goal?: string } | null
  const barId = String(body?.barId ?? '')
  const out =
    body?.action === 'capture' ? await captureBar(db, player.id, body.text ?? '')
    : body?.action === 'plant' ? await plantBar(db, player.id, barId, body.goal)
    : body?.action === 'tend' ? await tendBar(db, player.id, barId)
    : body?.action === 'quest' ? await takeQuest(db, player.id, barId)
    : null
  if (!out) return json({ ok: false, error: 'unknown action' }, 400)
  const state = await guideState(db, player.id)
  return json({ ...out, state }, out.ok ? 200 : 422)
}
