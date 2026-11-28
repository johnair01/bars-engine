/**
 * The woka catalog WorkAdventure's customize screen reads.
 *
 * A woka texture is a single 96x128 sheet (3 frames x 4 facings, 32px cells).
 * The catalog is generated from ARDS-coloured walker sheets and validated by
 * `public/wa/check_assets.py`, so the list WA receives and the art the maps use
 * come from the same contract.
 *
 * The texture id carries the character choice: `wa:<nation>:<archetype>`.
 * Saving textures therefore writes `Player.avatarConfig`, and the portrait,
 * spatial walker, and WorkAdventure avatar all follow one stored choice.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseAvatarConfig, type AvatarConfig } from '@/lib/avatar-utils'
import {
  WOKA_LAYER_ORDER,
  findLayerTexture,
  layerTexturesForIds,
  type WokaLayerCatalog,
  type WokaLayerTexture,
} from '@/lib/wa/layer-catalog'

export type WokaTexture = {
  id: string
  name: string
  path: string
  nationKey: string
  archetypeKey: string
  genderKey?: AvatarConfig['genderKey']
  provisional?: boolean
  /** Set on Heaven sect looks (npc-elder, npc-disciple, player-sample). */
  kind?: string
}

export type WokaCatalog = {
  version: number
  collection: string
  about?: string
  textures: WokaTexture[]
}

export type WokaListTexture = {
  id: string
  name: string
  url: string
}

export type WokaList = Record<
  string,
  {
    collections: Array<{ name: string; textures: WokaListTexture[] }>
    required?: boolean
  }
>

const CATALOG_PATH = path.join(process.cwd(), 'public', 'wa', 'woka', 'catalog.json')
const SECT_CATALOG_PATH = path.join(process.cwd(), 'public', 'wa', 'woka', 'catalog-sect.json')

/** Heaven sect looks carry this id prefix. Choosing one changes the walker only, never the character sheet. */
export const SECT_LOOK_PREFIX = 'wa:sect:'

export function isSectLook(texture: { id: string }): boolean {
  return texture.id.startsWith(SECT_LOOK_PREFIX)
}

/**
 * Wendell, 2026-11-28: "players even guests shouldn't be able to play elders". The Elders stay in the catalog for
 * NPC use, but no player can pick, save or be echoed one.
 */
export function isPlayableLook(texture: { id: string; kind?: string }): boolean {
  return !(isSectLook(texture) && texture.kind === 'npc-elder')
}

/**
 * The woka catalog, with the Heaven sect looks appended when `catalog-sect.json` is present. Pass `sectPath: null`
 * to read the main catalog alone.
 */
export function loadWokaCatalog(
  catalogPath = CATALOG_PATH,
  sectPath: string | null = catalogPath === CATALOG_PATH ? SECT_CATALOG_PATH : null,
): WokaCatalog {
  const raw = JSON.parse(readFileSync(catalogPath, 'utf8')) as WokaCatalog
  if (!Array.isArray(raw.textures) || raw.textures.length === 0) {
    throw new Error(`woka catalog at ${catalogPath} has no textures`)
  }
  if (!sectPath || !existsSync(sectPath)) return raw
  const sect = JSON.parse(readFileSync(sectPath, 'utf8')) as WokaCatalog
  const looks = (sect.textures ?? []).filter(isSectLook)
  return { ...raw, textures: [...raw.textures, ...looks] }
}

function absolute(pathOrUrl: string, publicUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  return `${publicUrl.replace(/\/+$/, '')}/${pathOrUrl.replace(/^\/+/, '')}`
}

/**
 * The one whole-character choice the picker offers (Wendell, 2026-11-25: "the artifacts from the other WOKA need to
 * go so we're only building from parts that actually work"). It is not a sheet of its own: it stands for the tan
 * Argyran body in the ceremonial robe, so choosing it is the same as building that look from the parts.
 */
export const ARGYRAN_DEFAULT_LOOK = {
  id: 'wa:look:argyran-sorceress',
  name: 'Argyran Sorceress',
  layerIds: ['wa:body:masculine-tan', 'wa:clothes:argyra:ceremonial'],
} as const

export function isArgyranDefaultLook(id: string): boolean {
  return id === ARGYRAN_DEFAULT_LOOK.id
}

export function wokaListFromCatalog(
  catalog: WokaCatalog,
  publicUrl: string,
  layers?: WokaLayerCatalog,
  frameHeight: number = 32,
): WokaList {
  // Frame height travels in two parts: static preset sheets come from the
  // prebuilt tall directory (a ?fh query cannot change a CDN PNG), and layer
  // compose URLs carry ?fh=64 which /api/woka/compose honors. The wa-tall
  // fork parses fh back out of the URLs; a top-level field would fail the
  // pusher zod schema (wokaList = z.record(wokaPartType)).
  const tall = frameHeight !== 32
  const withFh = (p: string) => (tall ? p.replace('/woka/sheets/', '/woka/sheets-tall/') : p) + (tall ? `?fh=${frameHeight}` : '')
  const [bodyId, clothesId] = ARGYRAN_DEFAULT_LOOK.layerIds
  const defaultLookUrl =
    `${absolute('/api/woka/compose', publicUrl)}?body=${encodeURIComponent(bodyId)}` +
    `&clothes=${encodeURIComponent(clothesId)}${tall ? `&fh=${frameHeight}` : ''}`
  const sectLooks = catalog.textures.filter((texture) => isSectLook(texture) && isPlayableLook(texture))
  const list: WokaList = {
    woka: {
      required: true,
      collections: [
        {
          name: layers ? 'Argyra' : catalog.collection,
          // With the layer catalog present the picker offers one whole look, the Argyran sorceress, and the parts.
          // Without it (older callers and tests) the preset sheets are still listed.
          textures: layers
            ? [{ id: ARGYRAN_DEFAULT_LOOK.id, name: ARGYRAN_DEFAULT_LOOK.name, url: defaultLookUrl }]
            : catalog.textures
                .filter((texture) => !isSectLook(texture))
                .map((texture) => ({
                  id: texture.id,
                  name: texture.name,
                  url: withFh(absolute(texture.path, publicUrl)),
                })),
        },
        // The Heaven sect characters from the sect style kit, drawn for the tall cell like the sorceress parts.
        ...(sectLooks.length > 0
          ? [
              {
                name: 'Heaven sect',
                textures: sectLooks.map((texture) => ({
                  id: texture.id,
                  name: texture.name,
                  url: withFh(absolute(texture.path, publicUrl)),
                })),
              },
            ]
          : []),
      ],
    },
  }
  if (layers) {
    for (const part of WOKA_LAYER_ORDER) {
      // Wendell, 2026-11-25: "show just the argyran parts". Only the sorceress parts are built to work with the
      // tall cell, so the picker offers those and leaves out a part type that has none (eyes, hat).
      const textures = layers.parts[part].filter(isArgyranPart)
      if (textures.length === 0) continue
      list[part] = {
        required: part === 'body',
        collections: [
          {
            name: `${catalog.collection} · ${part}`,
            textures: textures.map((texture) => ({
              id: texture.id,
              name: texture.name,
              url: withFh(absolute(texture.path, publicUrl)),
            })),
          },
        ],
      }
    }
  }
  return list
}

/** A layer part drawn for the tall Argyran sorceress. The files live in public/wa/woka/sorceress/. */
export function isArgyranPart(texture: { path: string }): boolean {
  return texture.path.includes('/woka/sorceress/')
}

export function textureId(nationKey: string, archetypeKey: string): string {
  return `wa:${nationKey}:${archetypeKey}`
}

/**
 * Read WorkAdventure's `characterTextureIds` query parameter.
 *
 * WA's server uses axios, which serialises arrays as `characterTextureIds[]=...`
 * by default. Some proxies and manual calls use the bare repeated key. Accept
 * both (plus comma-separated values) so the Admin API does not silently see an
 * empty list and reject a valid anonymous pick.
 */
export function requestedTextureIds(searchParams: {
  getAll(name: string): string[]
}): string[] {
  const raw = [
    ...searchParams.getAll('characterTextureIds'),
    ...searchParams.getAll('characterTextureIds[]'),
  ]
  const seen = new Set<string>()
  const ids: string[] = []
  for (const value of raw) {
    for (const id of value.split(',')) {
      const trimmed = id.trim()
      if (!trimmed || seen.has(trimmed)) continue
      seen.add(trimmed)
      ids.push(trimmed)
    }
  }
  return ids
}

/**
 * The textures an unauthenticated client already chose, limited to the
 * catalog. WorkAdventure keeps an anonymous pick in localStorage because
 * there is no player row to save it to; the socket upgrade sends it back as
 * `characterTextureIds`, and the Admin API echoes the valid ones so the
 * client does not fall back to the placeholder sprite.
 */
export function resolveRequestedCharacter(
  catalog: WokaCatalog,
  layers: WokaLayerCatalog,
  ids: string[],
): { textures: Array<WokaTexture | WokaLayerTexture>; valid: boolean } {
  if (ids.some(isArgyranDefaultLook)) {
    const textures = layerTexturesForIds(layers, [...ARGYRAN_DEFAULT_LOOK.layerIds])
    return { textures: textures ?? [], valid: Boolean(textures) }
  }
  const hasLayerId = ids.some((id) => Boolean(findLayerTexture(layers, id)))
  if (hasLayerId) {
    const textures = layerTexturesForIds(layers, ids)
    return { textures: textures ?? [], valid: Boolean(textures) }
  }
  const textures = resolveRequestedWoka(catalog, ids)
  return { textures, valid: textures.length > 0 }
}

export function resolveRequestedWoka(catalog: WokaCatalog, ids: string[]): WokaTexture[] {
  const seen = new Set<string>()
  const textures: WokaTexture[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    const texture = findTexture(catalog, id)
    if (!texture || !isPlayableLook(texture)) continue
    seen.add(id)
    textures.push(texture)
  }
  return textures
}

export function findTexture(catalog: WokaCatalog, id: string): WokaTexture | undefined {
  return catalog.textures.find((texture) => texture.id === id)
}

/**
 * The saved look, if the player has one. The `waWokaId` key is a forward
 * compatible escape hatch for a texture that is not a nation x archetype pair;
 * today every entry is one, so `avatarConfig` alone is enough.
 */
export function resolveWokaForPlayer(
  catalog: WokaCatalog,
  avatarConfig: string | null | undefined,
): WokaTexture | null {
  if (!avatarConfig?.trim()) return null
  let raw: Record<string, unknown> = {}
  try {
    raw = JSON.parse(avatarConfig) as Record<string, unknown>
  } catch {
    return null
  }

  if (typeof raw.waWokaId === 'string') {
    const explicit = findTexture(catalog, raw.waWokaId)
    if (explicit && isPlayableLook(explicit)) return explicit
  }

  const parsed = parseAvatarConfig(avatarConfig)
  if (!parsed?.nationKey || !parsed.archetypeKey) return null
  return (
    findTexture(catalog, textureId(parsed.nationKey, parsed.archetypeKey)) ??
    catalog.textures.find(
      (texture) =>
        !isSectLook(texture) &&
        texture.nationKey === parsed.nationKey &&
        texture.archetypeKey === parsed.archetypeKey,
    ) ??
    null
  )
}

export function wokaDetail(
  texture: { id: string; path: string },
  publicUrl: string,
  frameHeight: number = 32,
) {
  // The wa-tall fork sizes its cells from this ?fh tag; stock WA ignores it.
  const fh = frameHeight === 32 ? '' : `?fh=${frameHeight}`
  const p = fh ? texture.path.replace('/woka/sheets/', '/woka/sheets-tall/') : texture.path
  return { id: texture.id, url: absolute(p, publicUrl) + fh }
}

/** Extra keys the bridge stores inside `Player.avatarConfig`. */
export type WokaConfigExtras = {
  waWokaId?: string
  waLayers?: string[]
}

export function readWokaExtras(
  avatarConfig: string | null | undefined,
): WokaConfigExtras {
  if (!avatarConfig?.trim()) return {}
  try {
    const raw = JSON.parse(avatarConfig) as Record<string, unknown>
    return {
      waWokaId: typeof raw.waWokaId === 'string' ? raw.waWokaId : undefined,
      waLayers: Array.isArray(raw.waLayers)
        ? raw.waLayers.filter((id): id is string => typeof id === 'string')
        : undefined,
    }
  } catch {
    return {}
  }
}

/** The saved layer stack, if the player built one. */
export function resolveWokaLayersForPlayer(
  layers: WokaLayerCatalog,
  avatarConfig: string | null | undefined,
): WokaLayerTexture[] | null {
  const ids = readWokaExtras(avatarConfig).waLayers
  if (!ids?.length) return null
  return layerTexturesForIds(layers, ids)
}

/**
 * Turn a WorkAdventure texture choice into bars-engine's stored avatar config.
 * Returns null when the id is not in the catalog, so the caller can reject a
 * forged or stale selection instead of writing it.
 */
export function avatarConfigForTexture(
  catalog: WokaCatalog,
  id: string,
  existingAvatarConfig?: string | null,
): string | null {
  const texture = findTexture(catalog, id)
  if (!texture || !isPlayableLook(texture)) return null

  const raw = readRawConfig(existingAvatarConfig)
  if (isSectLook(texture)) {
    // A sect look is how the player appears, not who they are: keep the nation, archetype and the rest as they were.
    delete raw.waLayers
    raw.waWokaId = texture.id
    return JSON.stringify(raw)
  }

  const existing = parseAvatarConfig(existingAvatarConfig ?? null)
  const next: AvatarConfig = {
    nationKey: texture.nationKey,
    archetypeKey: texture.archetypeKey,
    variant: 'default',
    genderKey: texture.genderKey ?? existing?.genderKey ?? 'default',
  }
  if (existing?.domainKey) next.domainKey = existing.domainKey
  delete raw.waLayers
  if (texture.id === textureId(texture.nationKey, texture.archetypeKey)) {
    delete raw.waWokaId
  } else {
    raw.waWokaId = texture.id
  }
  return JSON.stringify({ ...raw, ...next })
}

/**
 * Turn a native WA layer selection into `avatarConfig`. The clothes layer
 * carries the nation x archetype pair when the player has no identity yet;
 * an existing narrative identity is preserved.
 */
export function avatarConfigForLayers(
  layers: WokaLayerCatalog,
  ids: string[],
  existingAvatarConfig?: string | null,
): string | null {
  const textures = layerTexturesForIds(layers, ids)
  if (!textures) return null

  const existing = parseAvatarConfig(existingAvatarConfig ?? null)
  const raw = readRawConfig(existingAvatarConfig)
  const clothes = textures.find((texture) => texture.part === 'clothes')
  const nationKey = existing?.nationKey || clothes?.nationKey || ''
  const archetypeKey = existing?.archetypeKey || clothes?.archetypeKey || ''
  if (!nationKey || !archetypeKey) {
    // A player with no nation and archetype yet (a new account) still gets to dress the figure. The look is saved
    // on its own as `waLayers`; the character sheet fields are left for bars-engine moves to set. Found on
    // 2026-11-25: the Argyran robe has a nation but no archetype, so this used to answer 400.
    delete raw.waWokaId
    return JSON.stringify({ ...raw, waLayers: textures.map((texture) => texture.id) })
  }

  const next: AvatarConfig = {
    nationKey,
    archetypeKey,
    variant: 'default',
    genderKey: existing?.genderKey ?? 'default',
  }
  if (existing?.domainKey) next.domainKey = existing.domainKey

  delete raw.waWokaId
  return JSON.stringify({
    ...raw,
    ...next,
    waLayers: textures.map((texture) => texture.id),
  })
}

function readRawConfig(avatarConfig?: string | null): Record<string, unknown> {
  if (!avatarConfig?.trim()) return {}
  try {
    const parsed = JSON.parse(avatarConfig) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}
