/**
 * @route POST /api/card-copy
 * @entity PLAYER
 * @description A card's wording for the published card pages; the signed-in player keeps it as a private BAR
 * @permissions signed-in player
 * @relationships PLAYER (CustomBar)
 * @example POST /api/card-copy { "set": "oracle", "cardId": "aligned-action-001-07" }
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { currentPlayer } from '@/lib/between/store'
import { CARD_SETS, type CardSet, cardCopy, keepCardBar } from '@/lib/card-copy'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const no = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status, headers })

export async function POST(req: NextRequest) {
  // JSON only: a form on another site cannot send this content type without a preflight.
  if (!req.headers.get('content-type')?.startsWith('application/json')) return no(400, 'invalid_argument', 'Send JSON')
  const player = await currentPlayer()
  if (!player) return no(401, 'unauthenticated', 'Sign in to see this card')
  const body = (await req.json().catch(() => null)) as { set?: unknown; cardId?: unknown } | null
  const set = CARD_SETS.find((s) => s === body?.set) as CardSet | undefined
  const cardId = typeof body?.cardId === 'string' ? body.cardId : ''
  if (!set || !cardId) return no(400, 'invalid_argument', 'Name a set and a card')
  const copy = cardCopy(set, cardId)
  if (!copy) return no(404, 'not_found', 'There is no such card')
  const barId = await keepCardBar(player.id, set, cardId, copy)
  return NextResponse.json({ barId, card: copy.body }, { headers })
}
