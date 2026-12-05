/**
 * Greybox instrument tools of the board's MCP server. They proxy to the always-on service on the box
 * (tools/foundry/instruments/serve.py); URL and token come from FOUNDRY_TOOLS_URL and FOUNDRY_TOOLS_TOKEN.
 * The route spreads FOUNDRY_TOOLS into its list and asks callFoundryTool() before it refuses an unknown name.
 */
export type FoundryToolResult = { content: { type: 'text'; text: string }[]; isError: boolean }

const num = { type: 'number', description: 'Finite number (no NaN/Infinity).' }
const bounds = {
  type: 'object',
  description: 'Axis-aligned rectangle in the plan (x east-west, z north-south): x0<x1 and z0<z1, all four finite numbers.',
  properties: { x0: num, x1: num, z0: num, z1: num },
  required: ['x0', 'x1', 'z0', 'z1'],
}
const SIDES = ['x0', 'x1', 'z0', 'z1']
const RELATIONSHIPS = ['interior', 'boundary_attached', 'boundary_spanning', 'shared_boundary']
const space = {
  type: 'object',
  description:
    'A space: { id, bounds, objects }. Every object needs id (unique within the space), bounds (inside the space bounds) and relationship. ' +
    'sides (subset of x0|x1|z0|z1, no repeats) must match the relationship: interior -> none; boundary_attached -> exactly one; boundary_spanning -> two or more; shared_boundary -> one or more. ' +
    'Each listed side of the object must lie exactly on the same side of the space bounds. minimumArea (number, optional) is read by greybox_transform when a move shrinks the space.',
  properties: {
    id: { type: 'string' },
    bounds,
    minimumArea: { type: 'number', description: 'Optional. A contraction that leaves less area than this is refused.' },
    objects: {
      type: 'array',
      description: 'May be empty.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          bounds,
          relationship: { type: 'string', enum: RELATIONSHIPS },
          sides: { type: 'array', items: { type: 'string', enum: SIDES }, uniqueItems: true },
        },
        required: ['id', 'bounds', 'relationship'],
      },
    },
  },
  required: ['id', 'bounds', 'objects'],
}
const SPACE_EXAMPLE =
  '{"id":"s1","bounds":{"x0":0,"x1":10,"z0":0,"z1":10},"objects":[{"id":"a","bounds":{"x0":1,"x1":2,"z0":1,"z1":2},"relationship":"interior"}]}'

const idItem = (extra: Record<string, unknown>, required: string[], description: string) => ({
  type: 'array',
  description,
  items: { type: 'object', properties: { id: { type: 'string' }, ...extra }, required: ['id', ...required] },
})
const idList = { type: 'array', items: { type: 'string' } }
const mapSchema = {
  type: 'object',
  description: 'A greybox map. All five of solids, zones, anchors, cameras, graph are required (arrays may be empty); ids must be unique within each list (graph nodes and edges likewise).',
  properties: {
    solids: idItem(
      {
        kind: { type: 'string', description: 'Required. Real maps use slab, blocker, ramp or disc; the audit only branches on "ramp" (a ramp becomes its own assembly) and accepts any other string.' },
        role: { type: 'string', description: 'Optional. fall_guard, balustrade, balcony_rail, parapet and kerb are listed as protectedReview; other roles are free text.' },
        stair: { type: 'string', description: 'Optional. Names the stair assembly this solid belongs to; a solid cannot be in two kinds of assembly with one name.' },
        draw: { type: 'boolean', description: 'Optional. false also lists the solid in protectedReview.' },
      },
      ['kind'],
      'Each solid: { id, kind }. Geometry fields (x0,x1,z0,z1,y0,top for slab/blocker/ramp; x,z,r for disc) are carried but not read by the audit.',
    ),
    zones: idItem({}, [], 'Each zone: { id }. Real maps add name, level and bounds as [x0,z0,x1,z1]; the audit does not read them.'),
    anchors: idItem({ zone: { type: 'string', description: 'id of a zone; an anchor whose zone is missing is reported as an issue.' } }, [], 'Each anchor: { id }, plus zone (zone id) to be checked and attached to assemblies. Real maps add kind, x, z, facing_deg, radius_m.'),
    cameras: idItem(
      { must_see: { description: 'Optional. A solid, zone, anchor or assembly id, or an array of them; unknown references are reported, not refused.', oneOf: [{ type: 'string' }, idList] } },
      [],
      'Each camera: { id }, plus optional must_see.',
    ),
    graph: {
      type: 'object',
      properties: {
        nodes: idItem({ zone: { type: 'string', description: 'id of a zone; a missing zone is reported as an issue.' } }, ['zone'], 'Each node: { id, zone }.'),
        edges: idItem(
          { from: { type: 'string', description: 'node id' }, to: { type: 'string', description: 'node id' }, via: { ...idList, description: 'Optional. Assembly ids (stair or ramp assemblies) the edge passes through.' } },
          ['from', 'to'],
          'Each edge: { id, from, to }, plus optional via.',
        ),
      },
      required: ['nodes', 'edges'],
    },
  },
  required: ['solids', 'zones', 'anchors', 'cameras', 'graph'],
}
const ro = { readOnlyHint: true, openWorldHint: false }

export const FOUNDRY_TOOLS = [
  { name: 'greybox_recognize', title: 'Recognize a greybox space', annotations: ro,
    description:
      'Deterministic spatial-transformer recognition: validates the space and returns its dimensions and each object\'s dependency. Refused (422) for duplicate object ids, objects outside the space, or sides that do not match the relationship. ' +
      'Example: {"space":' + SPACE_EXAMPLE + '}',
    inputSchema: { type: 'object', additionalProperties: false, properties: { space }, required: ['space'] } },
  { name: 'greybox_transform', title: 'Transform a greybox space', annotations: ro,
    description:
      'Move one side (x0, x1, z0 or z1) of the space by a non-zero delta and return the staged candidate with its journal. Objects attached to that side move with it; the result status is staged, review_required or refused. Nothing is stored. ' +
      'Example: {"space":' + SPACE_EXAMPLE + ',"side":"x1","delta":2}',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: { space, side: { type: 'string', enum: SIDES }, delta: { type: 'number', description: 'Finite and not zero; the new bounds must still have positive width and depth.' } },
      required: ['space', 'side', 'delta'] } },
  { name: 'greybox_insert', title: 'Insert width into a greybox space', annotations: ro,
    description:
      'Insert a strip of width at an x cut: the space grows west (bounds.x0 decreases by width) and solids west of the cut are translated west if permissions say so. Solids east of the cut stay. ' +
      'This is not the recognize/transform space: it has bounds and solids, not objects. cut must lie strictly between bounds.x0 and bounds.x1; width must be above 0. ' +
      'Each solid needs a unique id and either x0,x1 (slab, blocker, ramp) or x,r with kind "disc". permissions maps a solid id to "translate" (a solid wholly west of the cut) or "extend_floor" (a spanning solid with kind "slab" and role "floor"); a solid that needs a permission it lacks makes the result review_required and lists it under unresolved. Pass {} for none. ' +
      'Example: {"space":{"bounds":{"x0":-10,"x1":10},"solids":[{"id":"ground","kind":"slab","role":"floor","x0":-10,"x1":10,"z0":0,"z1":10}]},"cut":0,"width":2,"permissions":{"ground":"extend_floor"}}',
    inputSchema: { type: 'object', additionalProperties: false,
      properties: {
        space: {
          type: 'object',
          description: '{ bounds: {x0, x1}, solids: [{ id, ... }] }. Other fields (z bounds, metrics, y0, top, role, ...) are carried through unchanged.',
          properties: {
            bounds: { type: 'object', properties: { x0: num, x1: num }, required: ['x0', 'x1'] },
            solids: {
              type: 'array',
              description: 'May be empty.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  kind: { type: 'string', description: '"disc" uses x and r; anything else uses x0 and x1. "slab" with role "floor" can be extended.' },
                  role: { type: 'string' },
                  x0: num, x1: num, x: num, r: num,
                },
                required: ['id'],
              },
            },
          },
          required: ['bounds', 'solids'],
        },
        cut: { type: 'number', description: 'x coordinate strictly inside (bounds.x0, bounds.x1).' },
        width: { type: 'number', description: 'Greater than 0.' },
        permissions: { type: 'object', description: 'solid id -> "translate" | "extend_floor". May be {}.', additionalProperties: { type: 'string', enum: ['translate', 'extend_floor'] } },
      },
      required: ['space', 'cut', 'width', 'permissions'] } },
  { name: 'greybox_audit', title: 'Audit a greybox map', annotations: ro,
    description:
      'Architect audit of a map: stair and ramp assemblies, protected items (roles fall_guard, balustrade, balcony_rail, parapet, kerb, or draw:false), unresolved membership, camera references and reference issues. ' +
      'Required: solids (each id + kind), zones (id), anchors (id), cameras (id), graph {nodes (id + zone), edges (id + from + to)}; empty arrays are fine. Duplicate ids in a list are refused. ' +
      'Example: {"map":{"solids":[{"id":"r1","kind":"ramp"}],"zones":[{"id":"z1"},{"id":"z2"}],"anchors":[{"id":"a1","zone":"z1"}],"cameras":[{"id":"c1","must_see":["a1"]}],"graph":{"nodes":[{"id":"n1","zone":"z1"},{"id":"n2","zone":"z2"}],"edges":[{"id":"e1","from":"n1","to":"n2","via":["r1"]}]}}}',
    inputSchema: { type: 'object', additionalProperties: false, properties: { map: mapSchema }, required: ['map'] } },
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
