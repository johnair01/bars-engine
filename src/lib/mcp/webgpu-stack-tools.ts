/**
 * WebGPU starter stack tools for the council MCP server. Read-only: report the stack's stages and pins, the
 * preflight findings, the Workbench maps derived from the Calrunia scenes, and the Sculta -> Hullyeah ->
 * glTF-Transform -> Directed GLB Viewer command plan for a new asset. Data lives in tools/webgpu-stack/stack.json
 * and workbench/calrunia/maps, so the tools and the docs cannot drift apart.
 */
import stack from '../../../tools/webgpu-stack/stack.json'
import tradeDeck from '../../../workbench/calrunia/maps/trade-deck/layout.json'
import livingShip from '../../../workbench/calrunia/maps/living-ship/layout.json'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (value: unknown, isError = false): Result => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  isError,
})
const bad = (message: string) => out(message, true)

type MapLayout = typeof tradeDeck
const MAPS: Record<string, MapLayout> = { 'trade-deck': tradeDeck, 'living-ship': livingShip }

export const WEBGPU_STACK_TOOLS = [
  {
    name: 'webgpu_stack_status',
    title: 'WebGPU starter stack status',
    description: 'Report each stage of the bars-engine WebGPU starter stack (FoundationGuard, Workbench, Directed Lighting, Directed Ocean, Sculta, Hullyeah, glTF-Transform): its pinned commit, licence and integration status, plus what is unverified.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'webgpu_stack_preflight',
    title: 'WebGPU starter stack preflight findings',
    description: 'Return the recorded preflight: how many glTF files were checked, the 21 failing cave GLBs by group with their Khronos validator issues and repair status, the reference scan note and the verified CDN URLs. Run `node tools/webgpu-stack/preflight.mjs` for a live scan.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'webgpu_stack_list_maps',
    title: 'List the derived Calrunia Workbench maps',
    description: 'List the Workbench maps under workbench/calrunia (trade-deck and living-ship): each map id, name, piece count, spawn point and the note that says which scene code it was derived from.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'webgpu_stack_read_map',
    title: 'Read one derived Calrunia Workbench map',
    description: 'Return the full layout.json of one derived Workbench map: frame, spawn, pieces with kinds and positions, and the provenance note.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { map: { type: 'string', enum: ['trade-deck', 'living-ship'], description: 'Map folder name under workbench/calrunia/maps.' } },
      required: ['map'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'webgpu_stack_asset_plan',
    title: 'Plan a WebGPU stack asset build',
    description: 'Build the ordered command plan for a new asset: Sculta 0.4.7 eval --strict (separate npx CLI process, GPL-3.0-or-later, never embedded), Hullyeah 0.4.0 eval --strict --quantize, then tools/phone-budget/optimize.mjs (glTF-Transform), and the Directed GLB Viewer check. Does not run anything.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,39}$', description: 'Asset name: lowercase letters, digits, hyphens.' },
        script: { type: 'string', description: 'Path to the Sculta script, ending in .sculta.' },
        className: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,24}$', description: 'phone-budget class; defaults to prop.' },
      },
      required: ['name', 'script'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

export async function callWebgpuStackTool(name: string, args: Record<string, unknown>): Promise<Result | null> {
  if (name === 'webgpu_stack_status') {
    return out({
      updated: stack.updated,
      spec: stack.spec,
      stages: stack.stages.map((s) => ({ id: s.id, status: s.status, pin: s.pin, licence: s.licence, summary: s.summary })),
      paths: stack.paths,
      unverified: stack.unverified,
    })
  }
  if (name === 'webgpu_stack_preflight') return out(stack.preflight)
  if (name === 'webgpu_stack_list_maps') {
    return out({
      project: stack.paths.workbench,
      maps: Object.entries(MAPS).map(([id, m]) => ({ id, name: m.name, pieces: m.pieces.length, spawn: m.spawn, note: m.note })),
    })
  }
  if (name === 'webgpu_stack_read_map') {
    const map = typeof args.map === 'string' ? MAPS[args.map] : undefined
    return map ? out(map) : bad(`unknown map: ${String(args.map)} (known: ${Object.keys(MAPS).join(', ')})`)
  }
  if (name === 'webgpu_stack_asset_plan') {
    const asset = typeof args.name === 'string' ? args.name.trim() : ''
    const script = typeof args.script === 'string' ? args.script.trim() : ''
    const className = typeof args.className === 'string' && args.className.trim() ? args.className.trim() : 'prop'
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(asset)) return bad('name must be lowercase letters, digits and hyphens, at most 40 characters')
    if (!/^[a-z][a-z0-9-]{0,24}$/.test(className)) return bad('className must be lowercase letters, digits and hyphens, at most 25 characters')
    if (!script || script.includes('\0') || !/\.sculta$/i.test(script)) return bad('script must be a path to a .sculta file')
    const work = `out/webgpu-stack/${asset}`
    const steps = [
      { id: 'sculta', licence: 'GPL-3.0-or-later', command: ['npx', '-y', 'sculta-3d@0.4.7', 'eval', '--strict', '--out', `${work}/${asset}.sculta.glb`, script], note: 'Separate npx CLI process; the app never imports or bundles Sculta.' },
      { id: 'hullyeah', licence: 'MIT OR Apache-2.0', command: ['npx', '-y', 'hullyeah-3d@0.4.0', 'eval', '--strict', '--quantize', '--out', `${work}/${asset}.ready.glb`, `${work}/${asset}.sculta.glb`] },
      { id: 'gltf-transform', licence: 'MIT', command: ['node', 'tools/phone-budget/optimize.mjs', `${work}/${asset}.ready.glb`, className, `${work}/${asset}`], note: 'Existing phone-budget optimiser; writes lod files and a report.' },
    ]
    return out({
      name: asset, script, class: className, steps,
      run: `node tools/webgpu-stack/pipeline.mjs run --name ${asset} --script ${script} --class ${className}`,
      viewer: { url: 'https://directedgames.com/viewer/', check: `Drop ${work}/${asset}.lod*.glb into the viewer and confirm load, scale and materials.` },
    })
  }
  return null
}
