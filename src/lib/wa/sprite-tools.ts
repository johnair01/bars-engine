/**
 * The sprite assembly tools of the board's MCP server (six-faces-council .specify/specs/wa-sprite-character-link).
 *
 * The route (`src/app/api/mcp/route.ts`) spreads `SPRITE_TOOLS` into its list and asks `callSpriteTool()`
 * before it refuses an unknown name, so the gateway gains three tools and the route keeps its own shape. The
 * work is `sprite-assembly.ts`'s: this module only gives it the MCP's words and image content.
 */
import { composeSprite, listSpriteParts, readSpritePart, WOKA_LAYER_ORDER } from './sprite-assembly'

export type SpriteToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

export type SpriteToolResult = { content: SpriteToolContent[]; isError: boolean }

const text = (value: unknown): SpriteToolContent => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
})
const ok = (value: unknown, images: SpriteToolContent[] = []): SpriteToolResult => ({
  content: [text(value), ...images],
  isError: false,
})
const bad = (message: string): SpriteToolResult => ({ content: [text(message)], isError: true })
const imageOf = (png: Buffer): SpriteToolContent => ({
  type: 'image',
  data: png.toString('base64'),
  mimeType: 'image/png',
})

const LAYER_ENUM = [...WOKA_LAYER_ORDER]
const PART_ARG = {
  type: 'object',
  description:
    'One part per layer, each named by id (`wa:body:sect-male-skin3`), by path (`sect-parts/body/male-skin3.png`), '
    + 'by file (`male-skin3`) or in words (`Sect · Male · Skin 3`). A retired id is swapped for the part that '
    + 'replaced it. The eyes are drawn in the body, so there is no eyes part.',
  properties: Object.fromEntries(LAYER_ENUM.map((layer) => [layer, { type: 'string' }])),
  additionalProperties: false,
} as const

export const SPRITE_TOOL_NAMES = ['list_sprite_parts', 'read_sprite_part', 'compose_sprite'] as const

export const SPRITE_TOOLS = [
  {
    name: 'list_sprite_parts',
    title: 'Find the parts a character is built from',
    description:
      'Answer the parts the Heaven sect sprite catalog holds: body, hair, clothes, hat and accessory sheets, with '
      + 'each part\'s id, path, tone and nation, so a chat with no checkout can find the part to name. The parts a '
      + 'player can pick come back alone; `includeDeprecated` adds the parts cut from the deprecated dojo walker, '
      + 'marked `retained: false`, which is the audit of the newer tall sprites against the older ones.',
    inputSchema: {
      type: 'object',
      properties: {
        part: { type: 'string', enum: LAYER_ENUM, description: 'Only this layer\'s parts.' },
        q: { type: 'string', description: 'Only parts whose id, name or path holds these words.' },
        includeDeprecated: { type: 'boolean', description: 'true also lists the deprecated dojo parts.' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Most parts to answer; 200 unless given.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'read_sprite_part',
    title: 'See one sprite part',
    description:
      'Answer one part\'s original sheet as image content, by id, by path or in words, so a client looks at the '
      + 'bytes instead of trusting a link. It answers the file as it sits in `public/`, with its sha256 and size, '
      + 'and changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The part id, e.g. `wa:hair:sect-topknot-black`.' },
        path: { type: 'string', description: 'The part\'s path, e.g. `/wa/woka/sect-parts/hair/topknot-black.png`.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'compose_sprite',
    title: 'Compose a character sheet',
    description:
      'Compose one selection of parts into a walker sheet and answer the image itself, what made it and whether it '
      + 'holds: the tall 96x256 sheet the wa-tall fork reads at `?fh=64`, the stock 96x128 WorkAdventure sheet, or '
      + 'both. The stack is the same `composeWokaLayers()` that `/api/woka/compose` serves, so a preview and the '
      + 'world cannot disagree. Every answer carries the recipe, each part\'s sha256, the sheet\'s sha256 and the '
      + 'checks (geometry, alpha, all twelve frames, each part drawing, registration, determinism). It is a preview: '
      + 'nothing is stored, no look is saved and no player changes, and publication is a separate authorized step.',
    inputSchema: {
      type: 'object',
      properties: {
        parts: PART_ARG,
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'The parts as a list, instead of `parts`; one per layer, the body among them.',
        },
        sheet: {
          type: 'string',
          enum: ['tall', 'stock', 'both'],
          description: '`tall` is 96x256 (frame height 64), `stock` is 96x128 (frame height 32); both unless given.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
]

/** Answer one sprite tool, or null when the name is not one of them. */
export async function callSpriteTool(
  name: string,
  args: Record<string, unknown>,
): Promise<SpriteToolResult | null> {
  if (name === 'list_sprite_parts') {
    const listed = listSpriteParts({
      part: typeof args.part === 'string' ? args.part : undefined,
      q: typeof args.q === 'string' ? args.q : undefined,
      includeDeprecated: args.includeDeprecated === true,
      limit: typeof args.limit === 'number' ? args.limit : undefined,
    })
    if ('error' in listed) return bad(listed.error)
    return ok({ board: 'council', ...listed })
  }

  if (name === 'read_sprite_part') {
    const part = await readSpritePart({
      id: typeof args.id === 'string' ? args.id : undefined,
      path: typeof args.path === 'string' ? args.path : undefined,
    })
    if ('error' in part) return bad(part.error)
    return ok(
      {
        board: 'council',
        part: {
          layer: part.layer,
          id: part.id,
          name: part.name,
          path: part.path,
          sha256: part.sha256,
          bytes: part.bytes,
          retained: part.retained,
        },
      },
      [imageOf(part.png)],
    )
  }

  if (name === 'compose_sprite') {
    const parts = args.parts && typeof args.parts === 'object' && !Array.isArray(args.parts)
      ? (args.parts as Record<string, unknown>)
      : {}
    const ids = Array.isArray(args.ids)
      ? args.ids.filter((id): id is string => typeof id === 'string')
      : []
    const composed = await composeSprite({
      parts,
      ids,
      sheet: typeof args.sheet === 'string' ? args.sheet : undefined,
    })
    if ('error' in composed) return bad(composed.error)
    return ok(
      {
        board: 'council',
        ok: composed.ok,
        published: composed.published,
        recipe: composed.recipe,
        parts: composed.parts,
        sheets: composed.sheets.map((sheet) => ({
          sheet: sheet.sheet,
          frameHeight: sheet.frameHeight,
          width: sheet.width,
          height: sheet.height,
          frames: sheet.frames,
          sha256: sheet.sha256,
          bytes: sheet.bytes,
          frameBounds: sheet.frameBounds,
        })),
        checks: composed.checks,
      },
      composed.sheets.map((sheet) => imageOf(sheet.png)),
    )
  }

  return null
}
