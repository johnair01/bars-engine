/**
 * Sprite assembly for the board's MCP server (six-faces-council .specify/specs/wa-sprite-character-link).
 *
 * This module holds no catalog and no figure of its own. A part is a sheet in
 * `public/wa/woka/sect-parts/`, listed by `layer-catalog.ts`; the stack order is `WOKA_LAYER_ORDER`; and one
 * selection is flattened by `composeWokaLayers()` in `layers.ts`, which `/api/woka/compose` serves. What this
 * adds is what a chat with no checkout needs: name a part by id, by path or in plain words, and answer what a
 * sheet is made of and whether it holds.
 *
 * Nothing here stores a picture, saves a look or touches a player. A composition is a preview: it answers the
 * bytes, the recipe and the checks, and publication stays a separate authorized operation.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  WOKA_LAYER_ORDER,
  currentLayerIds,
  findLayerTexture,
  isRetiredLayerId,
  isSectPart,
  loadPlayerLayerCatalog,
  loadWokaLayerCatalog,
  type WokaLayerCatalog,
  type WokaLayerPart,
  type WokaLayerTexture,
} from '@/lib/wa/layer-catalog'

/** The stack order, re-exported so a tool that lists the layers names the catalog's own list. */
export { WOKA_LAYER_ORDER }

/** The route the parts are listed beside, as `layer-catalog.ts` keeps it. */
export const SPRITE_CATALOG_PATH = 'public/wa/woka/layers/catalog-sect.json'

/** A walker sheet is three frames across and four facings down, down / left / right / up. */
export const SPRITE_SHEET = { width: 96, frames: 3, facings: 4 } as const

/** Stock WorkAdventure cuts 32 px cells (96x128); the wa-tall fork reads `?fh=64` (96x256). */
export const SPRITE_FRAME_HEIGHTS = [32, 64] as const
export type SpriteFrameHeight = (typeof SPRITE_FRAME_HEIGHTS)[number]
export type SpriteSheetKind = 'tall' | 'stock'

export const SPRITE_FACINGS = ['down', 'left', 'right', 'up'] as const
export const SPRITE_FRAME_STEPS = ['idle', 'walk-1', 'walk-2'] as const

/** The Heaven sect parts are 96x256, 32x64 cells, drawn for the wa-tall fork. */
export const SPRITE_PART_FRAME_HEIGHT = 64

const PUBLIC_ROOT = path.join(process.cwd(), 'public')
const CELL_WIDTH = SPRITE_SHEET.width / SPRITE_SHEET.frames

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const bare = (value: string) =>
  value.trim().replace(/^\/+/, '').replace(/^public\//, '').replace(/\.png$/i, '')
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Every cell a sheet carries, in the order WorkAdventure cuts them. */
export function spriteFrameNames(): string[] {
  return SPRITE_FACINGS.flatMap((facing) => SPRITE_FRAME_STEPS.map((step) => `${facing}_${step}`))
}

/** The absolute path of a part's sheet, from the catalog's own `/wa/...` path. */
export function spritePartFile(texture: { path: string }): string {
  return path.join(PUBLIC_ROOT, texture.path.replace(/^\/+/, ''))
}

function layerKey(value: string): WokaLayerPart | null {
  const key = value.trim().toLowerCase()
  const found = WOKA_LAYER_ORDER.find((part) => part === key)
  return found ?? null
}

export function spriteCatalog(includeDeprecated = false):
  | { catalog: WokaLayerCatalog }
  | { error: string } {
  try {
    return { catalog: includeDeprecated ? loadWokaLayerCatalog() : loadPlayerLayerCatalog() }
  } catch (error) {
    return {
      error: `the Heaven sect parts catalog is not in this deployment: ${
        error instanceof Error ? error.message : String(error)
      }`,
    }
  }
}

export type SpritePartEntry = {
  layer: WokaLayerPart
  stack: number
  id: string
  name: string
  path: string
  tone?: string
  nationKey?: string
  retained: boolean
}

export type SpritePartList = {
  catalog: string
  collection: string
  license: string | null
  order: WokaLayerPart[]
  frameHeight: number
  sheet: { width: number; frames: number; facings: number; frameWidth: number; frameHeight: number }
  parts: SpritePartEntry[]
  counts: Record<string, number>
}

function entryOf(texture: WokaLayerTexture): SpritePartEntry {
  return {
    layer: texture.part,
    stack: WOKA_LAYER_ORDER.indexOf(texture.part),
    id: texture.id,
    name: texture.name,
    path: texture.path,
    ...(texture.tone ? { tone: texture.tone } : {}),
    ...(texture.nationKey ? { nationKey: texture.nationKey } : {}),
    /** false marks a part cut from the deprecated dojo walker, which a player can no longer pick. */
    retained: isSectPart(texture),
  }
}

/**
 * The parts a mix can be built from. Without `includeDeprecated` the list is the Heaven sect parts alone;
 * with it, the older dojo parts come too, each marked `retained: false`, so an audit can see both.
 */
export function listSpriteParts(
  options: { part?: string; q?: string; includeDeprecated?: boolean; limit?: number } = {},
): SpritePartList | { error: string } {
  const loaded = spriteCatalog(options.includeDeprecated === true)
  if ('error' in loaded) return loaded
  const { catalog } = loaded

  const only = options.part?.trim() ? layerKey(options.part) : null
  if (options.part?.trim() && !only)
    return { error: `${options.part} is not a woka layer: one of ${WOKA_LAYER_ORDER.join(', ')}` }

  const asked = squash(options.q ?? '')
  const limit = Number.isInteger(options.limit) && (options.limit as number) > 0
    ? Math.min(options.limit as number, 500)
    : 200

  const parts: SpritePartEntry[] = []
  const counts: Record<string, number> = {}
  for (const layer of WOKA_LAYER_ORDER) {
    if (only && layer !== only) continue
    counts[layer] = 0
    for (const texture of catalog.parts[layer]) {
      counts[layer] += 1
      const entry = entryOf(texture)
      if (asked && !squash(`${entry.id} ${entry.name} ${entry.path}`).includes(asked)) continue
      parts.push(entry)
    }
  }

  return {
    catalog: SPRITE_CATALOG_PATH,
    collection: catalog.collection,
    license: 'CC0',
    order: [...WOKA_LAYER_ORDER],
    frameHeight: SPRITE_PART_FRAME_HEIGHT,
    sheet: {
      width: SPRITE_SHEET.width,
      frames: SPRITE_SHEET.frames,
      facings: SPRITE_SHEET.facings,
      frameWidth: CELL_WIDTH,
      frameHeight: SPRITE_PART_FRAME_HEIGHT,
    },
    parts: parts.slice(0, limit),
    counts,
  }
}

export type ResolvedSpritePart = {
  layer: WokaLayerPart
  stack: number
  id: string
  name: string
  path: string
  asked: string
  replaced?: string
  retained: boolean
  texture: WokaLayerTexture
}

/** A name's words, so a name is matched on its word boundaries. Squashing alone made `male-skin3` name
 * `Sect · Female · Skin 3` as well as `Sect · Male · Skin 3`, because "sectfemaleskin3" ends with "maleskin3". */
function nameWords(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

/** Whether the asked words are a name's last words: `argyra` names `Sect robe · Argyra`, and `male-skin3` names
 * `Sect · Male · Skin 3` and leaves the female body its own name. */
function nameEndsWith(name: string, token: string): boolean {
  const asked = squash(token)
  const words = nameWords(name)
  if (!asked || words.length === 0) return false
  for (let start = 0; start < words.length; start += 1) {
    if (squash(words.slice(start).join(' ')) === asked) return true
  }
  return false
}

function textureMatches(texture: WokaLayerTexture, token: string): boolean {
  const asked = squash(token)
  if (!asked) return false
  if (texture.id.toLowerCase() === token.trim().toLowerCase()) return true
  const file = bare(texture.path)
  if (bare(token) === file) return true
  if (squash(path.posix.basename(file)) === asked) return true
  const last = texture.id.split(':').pop() ?? ''
  if (squash(last) === asked) return true
  return nameEndsWith(texture.name, token)
}

type Matched = { texture: WokaLayerTexture; replaced?: string } | { error: string }

function matchPart(catalog: WokaLayerCatalog, token: string, only?: WokaLayerPart): Matched {
  const text = token.trim()
  if (!text) return { error: 'an empty part name names nothing' }

  const exact = findLayerTexture(catalog, text)
  if (exact && (!only || exact.part === only)) return { texture: exact }

  if (isRetiredLayerId(text)) {
    const next = currentLayerIds([text])[0]
    const texture = next ? findLayerTexture(catalog, next) : undefined
    if (texture && (!only || texture.part === only)) return { texture, replaced: texture.id }
  }

  // A plain word names only a part a player can pick, a Heaven sect part. A deprecated dojo part still composes,
  // for an audit, but only when it is named by its full id above.
  const layers = only ? [only] : [...WOKA_LAYER_ORDER]
  const found: WokaLayerTexture[] = []
  for (const layer of layers) {
    for (const texture of catalog.parts[layer]) {
      if (isSectPart(texture) && textureMatches(texture, text)) found.push(texture)
    }
  }
  if (found.length === 1) return { texture: found[0] }
  if (found.length > 1)
    return {
      error: `"${text}" names ${found.length} parts: ${found
        .slice(0, 6)
        .map((texture) => texture.id)
        .join(', ')}${found.length > 6 ? ', and more' : ''}. Name one by id, or give its layer.`,
    }
  if (only && !catalog.parts[only].some(isSectPart))
    return {
      error: `the Heaven sect catalog has no ${only} part: the ${
        only === 'eyes' ? 'eyes are drawn in the body, so there is no eyes step' : `${only} layer is empty`
      }`,
    }
  return {
    error: `"${text}" names no ${only ? `${only} ` : ''}part in this catalog. list_sprite_parts answers what there is.`,
  }
}

/**
 * One part per layer, in the order the sheet stacks them. A retired id is swapped for the part that replaced
 * it and the swap is carried on the result, so a look saved before 2026-11-28 still composes.
 */
export function resolveSpriteSelection(
  catalog: WokaLayerCatalog,
  parts: Record<string, unknown> = {},
  ids: string[] = [],
): { parts: ResolvedSpritePart[] } | { error: string } {
  const chosen = new Map<WokaLayerPart, ResolvedSpritePart>()

  const take = (matched: Matched, asked: string, only?: WokaLayerPart) => {
    if ('error' in matched) return matched
    const { texture } = matched
    if (only && texture.part !== only)
      return { error: `"${asked}" is a ${texture.part} part, not a ${only} part` }
    const held = chosen.get(texture.part)
    if (held)
      return { error: `"${asked}" and "${held.asked}" are both ${texture.part} parts: one part per layer` }
    chosen.set(texture.part, {
      layer: texture.part,
      stack: WOKA_LAYER_ORDER.indexOf(texture.part),
      id: texture.id,
      name: texture.name,
      path: texture.path,
      asked,
      ...(matched.replaced ? { replaced: matched.replaced } : {}),
      retained: isSectPart(texture),
      texture,
    })
    return null
  }

  for (const raw of ids) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const asked = raw.trim()
    const refused = take(matchPart(catalog, asked), asked)
    if (refused) return refused
  }

  for (const [layer, raw] of Object.entries(parts)) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const part = layerKey(layer)
    if (!part) return { error: `${layer} is not a woka layer: one of ${WOKA_LAYER_ORDER.join(', ')}` }
    const asked = raw.trim()
    const refused = take(matchPart(catalog, asked, part), asked, part)
    if (refused) return refused
  }

  if (chosen.size === 0)
    return { error: 'compose_sprite needs the parts to stack: parts {body, hair, ...} or ids [wa:body:...]' }
  if (!chosen.has('body'))
    return { error: 'a mix needs a body part: the face, the eyes and the skin are drawn in it' }

  return {
    parts: WOKA_LAYER_ORDER.flatMap((layer) => {
      const part = chosen.get(layer)
      return part ? [part] : []
    }),
  }
}

export type SpriteFrameBounds = {
  frame: string
  column: number
  row: number
  opaque: number
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null
}

export type SpriteCheck = { id: string; level: 'fail' | 'note'; ok: boolean; detail: string }

export type SpriteSheetImage = {
  sheet: SpriteSheetKind
  frameHeight: SpriteFrameHeight
  width: number
  height: number
  frames: number
  sha256: string
  bytes: number
  png: Buffer
  frameBounds: SpriteFrameBounds[]
}

export type SpriteComposition = {
  ok: boolean
  recipe: { ids: string[]; order: WokaLayerPart[]; sheets: SpriteSheetKind[] }
  parts: {
    layer: WokaLayerPart
    stack: number
    id: string
    name: string
    path: string
    sha256: string
    bytes: number
    retained: boolean
    replaced?: string
  }[]
  sheets: SpriteSheetImage[]
  checks: SpriteCheck[]
  /** A preview is never a publication: nothing was stored, nobody's look changed. */
  published: false
}

type RawSheet = { data: Buffer; width: number; height: number; channels: number }

async function rawOf(png: Buffer): Promise<RawSheet> {
  const { default: sharp } = await import('sharp')
  const got = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data: got.data, width: got.info.width, height: got.info.height, channels: got.info.channels }
}

async function rawOfFile(file: string, height: number): Promise<RawSheet> {
  const { default: sharp } = await import('sharp')
  const got = await sharp(file)
    .resize(SPRITE_SHEET.width, height, { kernel: 'nearest' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data: got.data, width: got.info.width, height: got.info.height, channels: got.info.channels }
}

/** Each cell's opaque pixel count and its bounds inside the cell, so two layers can be compared. */
function framesOf(raw: RawSheet, frameHeight: number): SpriteFrameBounds[] {
  const frames: SpriteFrameBounds[] = []
  for (let row = 0; row < SPRITE_SHEET.facings; row += 1) {
    for (let column = 0; column < SPRITE_SHEET.frames; column += 1) {
      const x0 = column * CELL_WIDTH
      const y0 = row * frameHeight
      let opaque = 0
      let minX = Number.POSITIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let maxX = -1
      let maxY = -1
      for (let y = y0; y < Math.min(y0 + frameHeight, raw.height); y += 1) {
        for (let x = x0; x < Math.min(x0 + CELL_WIDTH, raw.width); x += 1) {
          if (raw.channels !== 4) continue
          if (raw.data[(y * raw.width + x) * 4 + 3] === 0) continue
          opaque += 1
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
      }
      frames.push({
        frame: `${SPRITE_FACINGS[row]}_${SPRITE_FRAME_STEPS[column]}`,
        column,
        row,
        opaque,
        bounds: opaque
          ? { minX: minX - x0, minY: minY - y0, maxX: maxX - x0, maxY: maxY - y0 }
          : null,
      })
    }
  }
  return frames
}

function overhang(inner: SpriteFrameBounds['bounds'], outer: SpriteFrameBounds['bounds']): string[] {
  if (!inner || !outer) return []
  const gaps: string[] = []
  if (inner.minX < outer.minX) gaps.push(`${outer.minX - inner.minX} px past the left`)
  if (inner.maxX > outer.maxX) gaps.push(`${inner.maxX - outer.maxX} px past the right`)
  if (inner.minY < outer.minY) gaps.push(`${outer.minY - inner.minY} px above`)
  if (inner.maxY > outer.maxY) gaps.push(`${inner.maxY - outer.maxY} px below`)
  return gaps
}

function sheetsFor(kind: string | undefined):
  | { sheets: SpriteSheetKind[] }
  | { error: string } {
  const asked = (kind ?? 'both').trim().toLowerCase()
  if (asked === 'both') return { sheets: ['tall', 'stock'] }
  if (asked === 'tall' || asked === 'stock') return { sheets: [asked] }
  return { error: `${kind} is not a sheet: tall (96x256), stock (96x128) or both` }
}

/**
 * Compose one selection and answer the sheets, what made them and whether they hold.
 *
 * The stack is `composeWokaLayers()`'s, which `/api/woka/compose` serves, so the preview and the world
 * cannot disagree about a look. A refused selection answers a sentence and composes nothing.
 */
export async function composeSprite(request: {
  parts?: Record<string, unknown>
  ids?: string[]
  sheet?: string
}): Promise<SpriteComposition | { error: string }> {
  const loaded = spriteCatalog(true)
  if ('error' in loaded) return loaded
  const { catalog } = loaded

  const resolved = resolveSpriteSelection(catalog, request.parts ?? {}, request.ids ?? [])
  if ('error' in resolved) return resolved

  const kinds = sheetsFor(request.sheet)
  if ('error' in kinds) return kinds

  const ids = resolved.parts.map((part) => part.id)
  const { composeWokaLayers } = await import('@/lib/wa/layers')

  const parts: SpriteComposition['parts'] = []
  for (const part of resolved.parts) {
    const bytes = await readFile(spritePartFile(part.texture))
    parts.push({
      layer: part.layer,
      stack: part.stack,
      id: part.id,
      name: part.name,
      path: part.path,
      sha256: sha256(bytes),
      bytes: bytes.length,
      retained: part.retained,
      ...(part.replaced ? { replaced: part.replaced } : {}),
    })
  }

  const checks: SpriteCheck[] = []
  const sheets: SpriteSheetImage[] = []

  for (const kind of kinds.sheets) {
    const frameHeight = kind === 'tall' ? 64 : 32
    const png = await composeWokaLayers(catalog, ids, frameHeight)
    if (!png) return { error: `the compositor refused ${ids.join(', ')} at frame height ${frameHeight}` }

    const raw = await rawOf(png)
    const frameBounds = framesOf(raw, frameHeight)
    const height = SPRITE_SHEET.facings * frameHeight

    const width = raw.width
    checks.push({
      id: `geometry-${kind}`,
      level: 'fail',
      ok: width === SPRITE_SHEET.width && raw.height === height,
      detail: `${width}x${raw.height}; WorkAdventure walkers at frame height ${frameHeight} are ${SPRITE_SHEET.width}x${height} (${SPRITE_SHEET.frames} frames x ${SPRITE_SHEET.facings} facings, ${CELL_WIDTH}x${frameHeight} px each)`,
    })

    checks.push({
      id: `alpha-${kind}`,
      level: 'fail',
      ok: raw.channels === 4,
      detail: raw.channels === 4 ? 'the sheet carries an alpha channel' : `the sheet carries ${raw.channels} channels`,
    })

    const empty = frameBounds.filter((frame) => frame.opaque === 0).map((frame) => frame.frame)
    checks.push({
      id: `frames-${kind}`,
      level: 'fail',
      ok: empty.length === 0,
      detail: empty.length === 0
        ? `all ${frameBounds.length} frames draw`
        : `${empty.length} of ${frameBounds.length} frames draw nothing: ${empty.join(', ')}`,
    })

    sheets.push({
      sheet: kind,
      frameHeight,
      width,
      height: raw.height,
      frames: frameBounds.length,
      sha256: sha256(png),
      bytes: png.length,
      png,
      frameBounds,
    })
  }

  for (const part of resolved.parts) {
    const raw = await rawOfFile(spritePartFile(part.texture), SPRITE_PART_FRAME_HEIGHT)
    const opaque = framesOf(raw, SPRITE_PART_FRAME_HEIGHT).reduce((total, frame) => total + frame.opaque, 0)
    checks.push({
      id: `part-${part.layer}`,
      level: 'fail',
      ok: opaque > 0,
      detail: opaque > 0 ? `${part.id} draws ${opaque} pixels` : `${part.id} draws nothing at all`,
    })
    if (!part.retained)
      checks.push({
        id: `deprecated-${part.layer}`,
        level: 'note',
        ok: false,
        detail: `${part.id} is cut from the deprecated dojo walker; the Heaven sect part stands in for it, and a player can no longer pick it`,
      })
  }

  const body = resolved.parts.find((part) => part.layer === 'body')
  for (const sheet of sheets) {
    const targetHeight = SPRITE_SHEET.facings * sheet.frameHeight
    const measured = new Map<WokaLayerPart, SpriteFrameBounds[]>()
    for (const part of resolved.parts) {
      const raw = await rawOfFile(spritePartFile(part.texture), targetHeight)
      measured.set(part.layer, framesOf(raw, sheet.frameHeight))
    }
    const base = body ? measured.get('body') ?? [] : []
    const gaps: string[] = []
    for (const part of resolved.parts) {
      if (part.layer === 'body') continue
      for (const frame of measured.get(part.layer) ?? []) {
        const inside = base.find((item) => item.frame === frame.frame)
        const past = overhang(frame.bounds, inside ? inside.bounds : null)
        if (past.length) gaps.push(`${part.layer} ${frame.frame}: ${past.join(', ')}`)
      }
    }
    checks.push({
      id: `register-${sheet.sheet}`,
      level: 'note',
      ok: gaps.length === 0,
      detail: gaps.length === 0
        ? `every layer sits inside the body's bounds in all ${base.length} frames`
        : `these layers reach past the body's bounds, which is right for a held item and wrong for a garment: ${gaps
            .slice(0, 6)
            .join('; ')}`,
    })
  }

  const first = kinds.sheets[0]
  const firstHeight = first === 'tall' ? 64 : 32
  const twice = await composeWokaLayers(catalog, ids, firstHeight)
  const once = sheets.find((sheet) => sheet.sheet === first)
  checks.push({
    id: 'deterministic',
    level: 'fail',
    ok: !!twice && !!once && sha256(twice) === once.sha256,
    detail: `the same recipe at frame height ${firstHeight} composed twice is ${
      twice && once && sha256(twice) === once.sha256 ? 'one sheet' : 'two different sheets'
    }`,
  })

  return {
    ok: checks.every((check) => check.level === 'note' || check.ok),
    recipe: { ids, order: [...WOKA_LAYER_ORDER], sheets: kinds.sheets },
    parts,
    sheets,
    checks,
    published: false,
  }
}

export type SpriteReadPart = {
  layer: WokaLayerPart
  id: string
  name: string
  path: string
  sha256: string
  bytes: number
  retained: boolean
  png: Buffer
}

/** One part's original sheet, byte for byte, as it sits in `public/`. */
export async function readSpritePart(
  request: { id?: string; path?: string },
): Promise<SpriteReadPart | { error: string }> {
  const loaded = spriteCatalog(true)
  if ('error' in loaded) return loaded
  const asked = request.id?.trim() || request.path?.trim() || ''
  if (!asked) return { error: 'read_sprite_part needs an id or a path: list_sprite_parts answers what there is' }

  const matched = matchPart(loaded.catalog, asked)
  if ('error' in matched) return matched
  const { texture } = matched
  const bytes = await readFile(spritePartFile(texture)).catch(() => null)
  if (!bytes) return { error: `${texture.path} is listed but not in this deployment` }

  return {
    layer: texture.part,
    id: texture.id,
    name: texture.name,
    path: texture.path,
    sha256: sha256(bytes),
    bytes: bytes.length,
    retained: isSectPart(texture),
    png: bytes,
  }
}
