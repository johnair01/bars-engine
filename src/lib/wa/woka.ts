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
  isRetiredLayerId,
  isSectPart,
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
 * Wendell, 2026-11-28: "players even guests shouldn't be able to play elders", and "changing the appearance also
 * follows the woka steps". The whole sect looks (Elders, disciples, the guest sample) stay in the catalog for NPC
 * use. Players build a sect appearance from the sect parts in the body, hair, clothes, hat and accessory steps, so
 * no player can pick, save or be echoed a whole sect look.
 */
export function isPlayableLook(texture: { id: string; kind?: string }): boolean {
  return !isSectLook(texture)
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
 * The whole-character choices in the picker's first step. Neither is a sheet of its own: each stands for a set of
 * Heaven sect parts, so choosing one is the same as building that look in the steps. Wendell, 2026-11-28: "we can
 * totally lose the sorceress Argyran", so these replaced the Argyran sorceress look.
 */
export const STARTER_LOOKS = [
  {
    id: 'wa:look:sect-disciple-female',
    name: 'Sect disciple · Female',
    layerIds: ['wa:body:sect-female-skin3', 'wa:hair:sect-bun-black', 'wa:clothes:sect-robe-argyra'],
  },
  {
    id: 'wa:look:sect-disciple-male',
    name: 'Sect disciple · Male',
    layerIds: ['wa:body:sect-male-skin3', 'wa:hair:sect-topknot-black', 'wa:clothes:sect-robe-argyra'],
  },
] as const

/** The retired Argyran sorceress look. A guest's browser may still send it, so it opens as the male starter. */
const RETIRED_LOOKS: Record<string, string> = {
  'wa:look:argyran-sorceress': 'wa:look:sect-disciple-male',
}

/** The parts a whole-look id stands for, or null when the id is not a starter look. */
export function starterLookLayerIds(id: string): string[] | null {
  const look = STARTER_LOOKS.find((item) => item.id === (RETIRED_LOOKS[id] ?? id))
  return look ? [...look.layerIds] : null
}

/**
 * A look saved before the sect parts, or one of the old whole-sheet presets, drew the Ninja Adventure monk. It now
 * opens as a sect disciple in the player's nation robe (female or male by the saved gender key), so no player is
 * drawn as the old figure.
 */
export function sectStarterIdsFor(layers: WokaLayerCatalog, avatarConfig: string | null | undefined): string[] {
  const parsed = parseAvatarConfig(avatarConfig ?? null)
  const starter = STARTER_LOOKS[parsed?.genderKey === 'female' ? 0 : 1]
  const robe = parsed?.nationKey ? `wa:clothes:sect-robe-${parsed.nationKey}` : null
  return starter.layerIds.map((id) => (id.startsWith('wa:clothes:') && robe && findLayerTexture(layers, robe) ? robe : id))
}

/**
 * The look to draw for a signed-in player: their saved sect parts, or the sect disciple that stands in for an old
 * monk look or a preset sheet. A player who has chosen nothing and has no nation gets null and meets the picker.
 */
export function resolvePlayerLook(
  layers: WokaLayerCatalog,
  avatarConfig: string | null | undefined,
): WokaLayerTexture[] | null {
  if (!avatarConfig?.trim()) return null
  const saved = resolveWokaLayersForPlayer(layers, avatarConfig)
  if (saved && saved.every(isSectPart)) return saved
  const extras = readWokaExtras(avatarConfig)
  const parsed = parseAvatarConfig(avatarConfig)
  const hadOldLook = Boolean(saved) || Boolean(extras.waWokaId) || Boolean(parsed?.nationKey && parsed.archetypeKey)
  if (!hadOldLook) return null
  return layerTexturesForIds(layers, sectStarterIdsFor(layers, avatarConfig))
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
  const starterLookUrl = (layerIds: readonly string[]) =>
    `${absolute('/api/woka/compose', publicUrl)}?` +
    layerIds.map((id) => `${id.split(':')[1]}=${encodeURIComponent(id)}`).join('&') +
    (tall ? `&fh=${frameHeight}` : '')
  const list: WokaList = {
    woka: {
      required: true,
      collections: [
        {
          name: layers ? 'Heaven sect' : catalog.collection,
          // With the layer catalog present the picker offers the starter looks and the parts. Without it (older
          // callers and tests) the preset sheets are still listed.
          textures: layers
            ? STARTER_LOOKS.map((look) => ({ id: look.id, name: look.name, url: starterLookUrl(look.layerIds) }))
            : catalog.textures
                .filter((texture) => !isSectLook(texture))
                .map((texture) => ({
                  id: texture.id,
                  name: texture.name,
                  url: withFh(absolute(texture.path, publicUrl)),
                })),
        },
      ],
    },
  }
  if (layers) {
    const listed = (textures: WokaLayerTexture[]) =>
      textures.map((texture) => ({
        id: texture.id,
        name: texture.name,
        url: withFh(absolute(texture.path, publicUrl)),
      }))
    for (const part of WOKA_LAYER_ORDER) {
      // Only parts drawn for the tall cell are offered, which since 2026-11-28 means the Heaven sect parts. A part
      // type with no sect art (eyes) is left out.
      const sect = layers.parts[part].filter(isSectPart)
      const collections = sect.length > 0 ? [{ name: `Heaven sect · ${part}`, textures: listed(sect) }] : []
      if (collections.length === 0) continue
      list[part] = { required: part === 'body', collections }
    }
  }
  return list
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
  const starter = ids.map(starterLookLayerIds).find(Boolean)
  if (starter) {
    const textures = layerTexturesForIds(layers, starter)
    return { textures: textures ?? [], valid: Boolean(textures) }
  }
  const hasLayerId = ids.some((id) => Boolean(findLayerTexture(layers, id)) || isRetiredLayerId(id))
  if (hasLayerId) {
    const textures = layerTexturesForIds(layers, ids)
    // A guest's browser may still hold the old monk parts; they open as the male starter.
    if (textures && !textures.every(isSectPart)) return openAsMaleStarter(layers)
    return { textures: textures ?? [], valid: Boolean(textures) }
  }
  // An old whole-sheet preset a guest's browser still holds opens as the male starter too.
  if (resolveRequestedWoka(catalog, ids).length > 0) return openAsMaleStarter(layers)
  return { textures: [], valid: false }
}

function openAsMaleStarter(layers: WokaLayerCatalog): { textures: WokaLayerTexture[]; valid: boolean } {
  const textures = layerTexturesForIds(layers, [...STARTER_LOOKS[1].layerIds])
  return { textures: textures ?? [], valid: Boolean(textures) }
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
  // Sect clothes are how the player appears, not who they are: their nation colours never set the character sheet.
  const clothes = textures.find((texture) => texture.part === 'clothes' && !isSectPart(texture))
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
