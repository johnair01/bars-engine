/**
 * WorkAdventure saves a player's chosen woka here. The woka id carries the
 * nation x archetype pair, so this writes the same `avatarConfig` the rest of
 * bars-engine already reads. Character creation and the WorkAdventure avatar
 * are one choice, not two.
 */
import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { findPlayerByIdentifier, playerNotFoundResponse } from '@/lib/wa/player-lookup'
import { adminApiAuthorized, adminApiErrorResponse } from '@/lib/wa/admin-auth'
import { findLayerTexture, isRetiredLayerId, isSectPart, loadWokaLayerCatalog } from '@/lib/wa/layer-catalog'
import {
  avatarConfigForLayers,
  starterLookLayerIds,
} from '@/lib/wa/woka'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type SaveTexturesBody = {
  playUri?: string
  userIdentifier?: string
  textures?: string[]
}

export async function POST(request: NextRequest) {
  if (!adminApiAuthorized(request.headers.get('authorization'))) {
    return adminApiErrorResponse()
  }

  let body: SaveTexturesBody
  try {
    body = (await request.json()) as SaveTexturesBody
  } catch {
    return Response.json({ error: 'expected a JSON body' }, { status: 400 })
  }

  const userIdentifier = body.userIdentifier?.trim()
  const asked = (body.textures ?? []).map((texture) => texture.trim()).filter(Boolean)
  // A starter look from the picker's first step is saved as the sect parts it stands for.
  const textures = (asked.length === 1 && starterLookLayerIds(asked[0])) || asked
  if (!userIdentifier || textures.length === 0) {
    return Response.json({ error: 'userIdentifier and textures are required' }, { status: 400 })
  }

  const player = await findPlayerByIdentifier(
    userIdentifier,
    { id: true, avatarConfig: true },
    'save-textures'
  )
  if (!player) return playerNotFoundResponse(userIdentifier)

  const layers = loadWokaLayerCatalog()
  // Players save sect parts only. The old monk parts and the whole-sheet presets are retired (Wendell, 2026-11-29).
  const found = textures.map((id) => findLayerTexture(layers, id))
  if (found.some((texture) => texture && !isSectPart(texture))) {
    return Response.json({ error: 'that woka part is retired; pick Heaven sect parts' }, { status: 400 })
  }
  const layerIds = textures.filter((id) => findLayerTexture(layers, id) || isRetiredLayerId(id))

  let avatarConfig: string | null
  if (layerIds.length > 0) {
    if (layerIds.length !== textures.length) {
      return Response.json({ error: 'cannot mix a woka preset with layer parts' }, { status: 400 })
    }
    avatarConfig = avatarConfigForLayers(layers, textures, player.avatarConfig)
    if (!avatarConfig) {
      return Response.json({ error: 'unknown or incomplete woka layer selection' }, { status: 400 })
    }
  } else {
    return Response.json({ error: `unknown woka texture: ${textures[0]}` }, { status: 400 })
  }

  await db.player.update({
    where: { id: player.id },
    data: { avatarConfig },
  })

  return new Response(null, { status: 204 })
}
