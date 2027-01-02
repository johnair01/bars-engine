/**
 * @route GET|POST /api/commons/saves
 * @entity CUSTOM_BAR
 * @description Save what a player proves and makes in a Commons exhibit to their account, and read what they hold.
 *   POST { do: "proof", practiceKey, outcome, fields[4], practice?, hexagram? } saves a tried proof as a private BAR and
 *   mints its vibeulons once. POST { do: "item", kind, title, sourceBarId, workshop? } saves a talisman or crafted asset
 *   linked to a BAR the player proved. POST { do: "character", recipe } keeps the character made in the creator room, one
 *   per player. GET reads the player's inventory (titles only, never a proof's sentences).
 * @permissions Signed-in player (session cookie). A live exhibit page runs in an opaque origin and cannot call this
 *   itself: the host page /commons/play/[slug] relays its messages (src/app/commons/play/).
 * @relationships CUSTOM_BAR, ASSET, VIBULON, PROOF_CLAIM
 * @example POST /api/commons/saves { "do": "item", "kind": "talisman", "title": "Inner No stone", "sourceBarId": "bar_1" }
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { readWalk, saveWalk, type WalkResult } from '@/lib/commons/walk-saves'
import { readCharacter, saveCharacter, type CharacterResult } from '@/lib/commons/character-saves'
import { readInventory, saveItem, saveProof, type ItemResult, type ProofResult, type Refusal } from '@/lib/commons/player-saves'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET() {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: NO_STORE })
  return NextResponse.json({ ...(await readInventory(db, player.id)), walk: await readWalk(db, player.id), character: await readCharacter(db, player.id) }, { headers: NO_STORE })
}

export async function POST(req: NextRequest) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in first.' }, { status: 401, headers: NO_STORE })
  const text = await req.text()
  if (text.length > 20_000) return NextResponse.json({ error: 'Too large.' }, { status: 413, headers: NO_STORE })
  let body: Record<string, unknown> | null = null
  try { body = JSON.parse(text) } catch { /* falls through to 400 */ }
  if (!body || (body.do !== 'proof' && body.do !== 'item' && body.do !== 'walk' && body.do !== 'character')) {
    return NextResponse.json({ error: 'Send { do: "proof" | "item" | "walk" | "character", ... }.' }, { status: 400, headers: NO_STORE })
  }
  const input = body as never
  const result: ProofResult | ItemResult | WalkResult | CharacterResult | Refusal = await db.$transaction(async (tx) =>
    body!.do === 'proof' ? saveProof(tx, player.id, input) : body!.do === 'walk' ? saveWalk(tx, player.id, input) : body!.do === 'character' ? saveCharacter(tx, player.id, input) : saveItem(tx, player.id, input),
  )
  if ('status' in result) return NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE })
  return NextResponse.json({ ...result, inventory: await readInventory(db, player.id) }, { headers: NO_STORE })
}
