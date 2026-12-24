/**
 * The six WorkAdventure layer parts, without the image compositor.
 *
 * This module is safe to import from routes/pages that must not pull `sharp`
 * into their serverless bundle (notably `/api/woka/list`). The compositor lives
 * in `layers.ts`.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const WOKA_LAYER_ORDER = [
  'body',
  'eyes',
  'hair',
  'clothes',
  'hat',
  'accessory',
] as const

export type WokaLayerPart = (typeof WOKA_LAYER_ORDER)[number]

export type WokaLayerTexture = {
  id: string
  name: string
  path: string
  part: WokaLayerPart
  nationKey?: string
  archetypeKey?: string
  tone?: string
  /**
   * Per-presentation variants of this layer (Heaven sect clothes). The
   * picker lists the shared sheet once; the compositor swaps in the variant
   * that matches the body presentation (sect-female / sect-male).
   */
  variants?: { female?: string; male?: string }
}

export type WokaLayerCatalog = {
  version: number
  collection: string
  about?: string
  order: WokaLayerPart[]
  parts: Record<WokaLayerPart, WokaLayerTexture[]>
}

export type WokaLayerSelection = Partial<Record<WokaLayerPart, WokaLayerTexture>>

const LAYER_CATALOG_PATH = path.join(process.cwd(), 'public', 'wa', 'woka', 'layers', 'catalog.json')
/** The Heaven sect parts, split from the sect style kit by wa-sprites/tools/sect_layers.py. */
const SECT_LAYER_CATALOG_PATH = path.join(process.cwd(), 'public', 'wa', 'woka', 'layers', 'catalog-sect.json')

/** A layer part split from the Heaven sect style kit. The files live in public/wa/woka/sect-parts/. */
export function isSectPart(texture: { path: string }): boolean {
  return texture.path.includes('/woka/sect-parts/')
}

function readLayerCatalog(catalogPath: string): WokaLayerCatalog {
  const raw = JSON.parse(readFileSync(catalogPath, 'utf8')) as WokaLayerCatalog
  for (const part of WOKA_LAYER_ORDER) {
    if (!Array.isArray(raw.parts?.[part])) {
      throw new Error(`layer catalog at ${catalogPath} is missing part "${part}"`)
    }
  }
  return raw
}

/**
 * The layer parts. The default load also appends the Heaven sect parts, so
 * the picker steps, the compositor and saving all see one list.
 */
export function loadWokaLayerCatalog(
  catalogPath = LAYER_CATALOG_PATH,
  sectPath: string | null = catalogPath === LAYER_CATALOG_PATH ? SECT_LAYER_CATALOG_PATH : null,
): WokaLayerCatalog {
  const catalog = readLayerCatalog(catalogPath)
  if (!sectPath || !existsSync(sectPath)) return catalog
  const sect = readLayerCatalog(sectPath)
  const parts = Object.fromEntries(
    WOKA_LAYER_ORDER.map((part) => [part, [...catalog.parts[part], ...sect.parts[part]]]),
  ) as Record<WokaLayerPart, WokaLayerTexture[]>
  return { ...catalog, parts }
}

/**
 * The parts a player can pick from: the Heaven sect parts alone. The old parts, cut from the Ninja Adventure dojo
 * walker, stay in the catalog so a saved look that names one can still be read and moved to the sect (Wendell,
 * 2026-11-29: use the accepted sprites and chase down every place still using the old figures).
 */
export function loadPlayerLayerCatalog(): WokaLayerCatalog {
  const catalog = loadWokaLayerCatalog()
  const parts = Object.fromEntries(
    WOKA_LAYER_ORDER.map((part) => [part, catalog.parts[part].filter(isSectPart)]),
  ) as Record<WokaLayerPart, WokaLayerTexture[]>
  return { ...catalog, parts }
}

export function findLayerTexture(
  catalog: WokaLayerCatalog,
  id: string,
): WokaLayerTexture | undefined {
  for (const part of WOKA_LAYER_ORDER) {
    const texture = catalog.parts[part].find((item) => item.id === id)
    if (texture) return texture
  }
  return undefined
}

/**
 * The Argyran sorceress parts, retired on 2026-11-28 (Wendell: "we can totally lose the sorceress Argyran"), and the
 * Heaven sect part that now stands in for each, so a look saved with them still opens. null drops the part.
 */
const RETIRED_LAYER_IDS: Record<string, string | null> = {
  'wa:body:masculine-tan': 'wa:body:sect-male-skin3',
  'wa:hair:topknot-black': 'wa:hair:sect-topknot-black',
  'wa:hair:topknot-brown': 'wa:hair:sect-topknot-brown',
  'wa:hair:topknot-auburn': 'wa:hair:sect-topknot-rust',
  'wa:hair:topknot-silver': 'wa:hair:sect-topknot-silver',
  'wa:clothes:argyra:ceremonial': 'wa:clothes:sect-robe-argyra',
  'wa:accessory:bold-heart-sorceress': null,
}

export function isRetiredLayerId(id: string): boolean {
  return id in RETIRED_LAYER_IDS
}

/** Swap retired part ids for the parts that replaced them. */
export function currentLayerIds(ids: string[]): string[] {
  return ids.flatMap((id) => {
    if (!isRetiredLayerId(id)) return [id]
    const next = RETIRED_LAYER_IDS[id]
    return next ? [next] : []
  })
}

export function layerTexturesForIds(
  catalog: WokaLayerCatalog,
  ids: string[],
): WokaLayerTexture[] | null {
  const byPart = new Map<WokaLayerPart, WokaLayerTexture>()
  for (const id of currentLayerIds(ids)) {
    const texture = findLayerTexture(catalog, id)
    if (!texture) return null
    if (byPart.has(texture.part)) return null
    byPart.set(texture.part, texture)
  }
  const body = byPart.get('body')
  if (!body) return null
  // Presentation variant swap: a shared sheet (sect clothes) resolves to the
  // variant cut for the chosen body, so the silhouette matches without
  // doubling the picker. A body without a presentation, or a layer without
  // that variant, keeps the shared sheet.
  const presentation = /sect-female/.test(body.id) ? 'female' : /sect-male/.test(body.id) ? 'male' : null
  return WOKA_LAYER_ORDER.flatMap((part) => {
    const texture = byPart.get(part)
    if (!texture) return []
    const variantPath = presentation ? texture.variants?.[presentation] : undefined
    if (variantPath && variantPath !== texture.path) {
      return [{ ...texture, path: variantPath }]
    }
    return [texture]
  })
}

export function layerSelection(
  catalog: WokaLayerCatalog,
  ids: string[] | null | undefined,
): WokaLayerSelection | null {
  if (!ids?.length) return null
  const textures = layerTexturesForIds(catalog, ids)
  if (!textures) return null
  return Object.fromEntries(textures.map((texture) => [texture.part, texture])) as WokaLayerSelection
}

/**
 * The builder's opening state: a visible body, eyes, and hair, then the
 * nation/archetype outfit. Missing nation/archetype falls back to the first
 * catalog choice rather than an empty preview.
 */
export function defaultLayerSelection(
  catalog: WokaLayerCatalog,
  nationKey?: string | null,
  archetypeKey?: string | null,
): WokaLayerSelection {
  const pick = (part: WokaLayerPart, id?: string) =>
    (id ? catalog.parts[part].find((texture) => texture.id === id) : undefined) ??
    catalog.parts[part][0]

  const clothesId =
    nationKey && archetypeKey ? `wa:clothes:${nationKey}:${archetypeKey}` : undefined
  return {
    body: pick('body', 'wa:body:warm'),
    eyes: pick('eyes', 'wa:eyes:ink'),
    hair: pick('hair', 'wa:hair:black'),
    clothes: pick('clothes', clothesId),
    hat: pick('hat', nationKey ? `wa:hat:${nationKey}` : undefined),
    accessory: pick(
      'accessory',
      archetypeKey ? `wa:accessory:${archetypeKey}` : undefined,
    ),
  }
}

export function layerIdsForSelection(selection: WokaLayerSelection): string[] {
  return WOKA_LAYER_ORDER.flatMap((part) => {
    const texture = selection[part]
    return texture ? [texture.id] : []
  })
}

/** Read `avatarConfig.waLayers` without trusting the rest of the JSON. */
export function layerIdsFromAvatarConfig(
  avatarConfig: string | null | undefined,
): string[] | null {
  if (!avatarConfig?.trim()) return null
  try {
    const parsed = JSON.parse(avatarConfig) as Record<string, unknown>
    if (!Array.isArray(parsed.waLayers)) return null
    const ids = parsed.waLayers.filter((id): id is string => typeof id === 'string')
    return ids.length ? ids : null
  } catch {
    return null
  }
}
