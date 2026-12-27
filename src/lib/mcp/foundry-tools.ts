/**
 * Greybox instrument tools of the board's MCP server. They proxy to the always-on service on the box
 * (tools/foundry/instruments/serve.py); URL and token come from FOUNDRY_TOOLS_URL and FOUNDRY_TOOLS_TOKEN.
 * The route spreads FOUNDRY_TOOLS into its list and asks callFoundryTool() before it refuses an unknown name.
 */
export type FoundryToolResult = { content: { type: 'text'; text: string }[]; isError: boolean }

const bounds = {
  type: 'object',
  description: 'Axis-aligned rectangle in the plan: x0<x1, z0<z1, finite numbers.',
  properties: { x0: { type: 'number' }, x1: { type: 'number' }, z0: { type: 'number' }, z1: { type: 'number' } },
  required: ['x0', 'x1', 'z0', 'z1'],
}
const space = {
  type: 'object',
  description: 'A space: { id, bounds, objects: [{ id, bounds, relationship: interior|boundary_attached|boundary_spanning|shared_boundary, sides?: [x0|x1|z0|z1] }] }. Duplicate ids are refused.',
  properties: { id: { type: 'string' }, bounds, objects: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, bounds, relationship: { type: 'string', enum: ['interior', 'boundary_attached', 'boundary_spanning', 'shared_boundary'] }, sides: { type: 'array', items: { type: 'string', enum: ['x0', 'x1', 'z0', 'z1'] } } }, required: ['id', 'bounds', 'relationship'] } } },
  required: ['id', 'bounds', 'objects'],
}
const ro = { readOnlyHint: true, openWorldHint: false }

export const FOUNDRY_TOOLS = [
  { name: 'greybox_recognize', title: 'Recognize a greybox space', annotations: ro,
    description: 'Deterministic spatial-transformer recognition: validates the space and returns its dimensions and object dependencies.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { space }, required: ['space'] } },
  { name: 'greybox_transform', title: 'Transform a greybox space', annotations: ro,
    description: 'Move one side (x0, x1, z0 or z1) of the space by delta and return the staged candidate with its journal. Nothing is stored.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { space, side: { type: 'string', enum: ['x0', 'x1', 'z0', 'z1'] }, delta: { type: 'number' } },
      required: ['space', 'side', 'delta'] } },
  { name: 'greybox_insert', title: 'Insert width into a greybox space', annotations: ro,
    description: 'Insert a strip of the given width at an x cut, translating what lies beyond it, as the insertion instrument does.',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { space: { type: 'object', description: '{ bounds, solids: [{ id, ... }] }' }, cut: { type: 'number' },
        width: { type: 'number' }, permissions: { type: 'object' } },
      required: ['space', 'cut', 'width', 'permissions'] } },
  { name: 'greybox_audit', title: 'Audit a greybox map', annotations: ro,
    description: 'Architect audit of a map: assemblies, protected items and unresolved references. The map has solids, zones, anchors, cameras and graph{nodes,edges}, each item with an id.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { map: { type: 'object',
      properties: { solids: { type: 'array' }, zones: { type: 'array' }, anchors: { type: 'array' }, cameras: { type: 'array' },
        graph: { type: 'object', properties: { nodes: { type: 'array' }, edges: { type: 'array' } }, required: ['nodes', 'edges'] } },
      required: ['solids', 'zones', 'anchors', 'cameras', 'graph'] } }, required: ['map'] } },
]

const NAMES = new Set(FOUNDRY_TOOLS.map((t) => t.name))
const TIMEOUT_MS = 15_000
const text = (v: unknown): FoundryToolResult['content'] => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }]
const bad = (m: string): FoundryToolResult => ({ content: text(m), isError: true })
const OFFLINE = 'instruments offline: the foundry instrument service on the box did not answer. Try again later; nothing was changed.'

export async function callFoundryTool(name: string, args: Record<string, unknown>): Promise<FoundryToolResult | null> {
  if (!NAMES.has(name)) return null
  const url = process.env.FOUNDRY_TOOLS_URL?.replace(/\/+$/, '')
  const token = process.env.FOUNDRY_TOOLS_TOKEN
  if (!url || !token) return bad('instruments offline: FOUNDRY_TOOLS_URL / FOUNDRY_TOOLS_TOKEN are not set on this deployment.')
  let res: Response
  try {
    res = await fetch(`${url}/tool/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    return bad(OFFLINE)
  }
  if (res.status === 502 || res.status === 503) return bad(OFFLINE)
  let body: { result?: unknown; error?: string } | null = null
  try { body = await res.json() } catch { /* not JSON */ }
  if (res.ok && body && 'result' in body) return { content: text(body.result), isError: false }
  if (res.status === 401) return bad('instruments refused the token: FOUNDRY_TOOLS_TOKEN does not match the box.')
  if (!body) return bad(OFFLINE)
  return bad(`${name} refused: ${body.error ?? `HTTP ${res.status}`}`)
}
