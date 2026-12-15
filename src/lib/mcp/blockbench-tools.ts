/**
 * Blockbench bridge tools of the Council MCP server (Authoring Kit, stage 1).
 *
 * foundry_file_blockbench_check reads a `.bbmodel` source and/or `.glb` export from the live store and reports UV, pivot and
 * animation-clip findings. foundry_file_blockbench_register runs the same check and registers three linked Foundry assets:
 * the `.glb` (kind given, default `glb`), the editable `.bbmodel` source (`data`) and, when clips exist, an
 * `animation` asset whose composed spec pins the `.glb` and lists the clip names. Errors refuse registration;
 * warnings are written into the qualification and the answer.
 *
 * The tool names use the foundry_file_ prefix so the existing MCP route dispatch branch reaches them through
 * foundry-file-tools.ts without editing the route file; they still write Asset Foundry records.
 */
import 'server-only'
import { KINDS, liveKey, registerAsset } from '@/lib/live/asset-foundry'
import { readLiveFile } from '@/lib/live/store'
import { checkBlockbenchExport, parseBbmodel } from '@/lib/blockbench/inspect'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (value: unknown, isError = false): Result => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], isError })
const bad = (m: string) => out(m, true)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined)

export const BLOCKBENCH_TOOLS = [
  { name: 'foundry_file_blockbench_check', title: 'Check a Blockbench source and GLB export',
    description: 'Read a live `.bbmodel` source and/or `.glb` export and report the Authoring Kit checks: UVs (TEXCOORD_0 on every mesh primitive), pivots (Blockbench groups and node transforms) and animation clip names (source clips against GLB clips). Read only; give one path or both. Errors are findings that block foundry_file_blockbench_register; warnings are recorded in qualification.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      bbmodel_path: { type: 'string', description: 'Live path `/live/<game>/<file>.bbmodel`.' },
      glb_path: { type: 'string', description: 'Live path `/live/<game>/<file>.glb`.' } } },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'foundry_file_blockbench_register', title: 'Register a Blockbench source, GLB export and clips',
    description: 'Check a `.bbmodel` and `.glb` pair already published with put_live_files, then register three foundry assets in one call: the `.glb` (kind, default `glb`), the `.bbmodel` source (`data`, id `<id>-source`) and, when the GLB has clips, an `animation` asset (`<id>-clips`) whose spec pins the `.glb` ref and lists the clip names. Refuses invalid pairs and clip mismatches. Publish `.bbmodel` as text and `.glb` as base64 with put_live_files first.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      id: { type: 'string', description: 'Asset id for the GLB; the source and clip assets add `-source` and `-clips`.' },
      label: { type: 'string' },
      kind: { type: 'string', enum: ['glb', 'character', 'object', 'architecture', 'building', 'vegetation', 'spirit'], description: 'Foundry kind of the GLB asset (default `glb`).' },
      bbmodel_path: { type: 'string', description: 'Live path `/live/<game>/<file>.bbmodel`.' },
      glb_path: { type: 'string', description: 'Live path `/live/<game>/<file>.glb`.' },
      tool_version: { type: 'string', description: 'Blockbench version used to export, e.g. `5.2.4`.' },
      tags: { type: 'array', items: { type: 'string' } },
      note: { type: 'string' },
      provenance: { type: 'object' },
      by: { type: 'string' } },
      required: ['id', 'label', 'bbmodel_path', 'glb_path'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
] as const

async function readLiveBytes(path: string, label: string): Promise<Uint8Array> {
  const key = liveKey(path)
  if (!key) throw new Error(`${label} must be a /live/<game>/<file> path`)
  const got = await readLiveFile(key)
  if (!got) throw new Error(`${label} is not live: ${path}. Publish it first with put_live_files.`)
  return new Uint8Array(await new Response(got.body).arrayBuffer())
}

export async function callBlockbenchTool(name: string, args: Record<string, unknown>, who = 'mcp'): Promise<Result | null> {
  try {
    if (name === 'foundry_file_blockbench_check') {
      const bbPath = str(args.bbmodel_path), glbPath = str(args.glb_path)
      if (!bbPath && !glbPath) return bad('foundry_file_blockbench_check needs bbmodel_path, glb_path, or both')
      const bbBytes = bbPath ? await readLiveBytes(bbPath, 'bbmodel_path') : null
      const glbBytes = glbPath ? await readLiveBytes(glbPath, 'glb_path') : null
      if (!glbBytes) return out({ ok: true, bbmodel: parseBbmodel(new TextDecoder().decode(bbBytes as Uint8Array)) })
      return out(checkBlockbenchExport({
        ...(bbBytes ? { bbmodel: new TextDecoder().decode(bbBytes) } : {}),
        glb: glbBytes,
      }))
    }

    if (name === 'foundry_file_blockbench_register') {
      const id = str(args.id) ?? ''
      const label = str(args.label) ?? ''
      const bbPath = str(args.bbmodel_path) ?? ''
      const glbPath = str(args.glb_path) ?? ''
      if (!bbPath.endsWith('.bbmodel')) return bad('bbmodel_path must name a .bbmodel file')
      if (!glbPath.endsWith('.glb')) return bad('glb_path must name a .glb file')
      if (id.length > 72) return bad('id is too long: the source and clip assets add suffixes up to 7 characters')
      const bbBytes = await readLiveBytes(bbPath, 'bbmodel_path')
      const glbBytes = await readLiveBytes(glbPath, 'glb_path')
      const check = checkBlockbenchExport({ bbmodel: new TextDecoder().decode(bbBytes), glb: glbBytes })
      if (!check.ok || !check.bbmodel || !check.glb) return out({ ok: false, registered: null, checks: check }, true)
      const bb = check.bbmodel, glb = check.glb
      const kind = str(args.kind) ?? 'glb'
      if (!(KINDS as readonly string[]).includes(kind)) return bad(`kind must be one of ${KINDS.join(', ')}`)

      const warnings = check.findings.filter((f) => f.severity === 'warning')
      const qualification = {
        status: warnings.length
          ? `blockbench check passed with ${warnings.length} warning(s): ${warnings.map((f) => f.code).join(', ')}`
          : 'blockbench check passed',
        checks: {
          clips: glb.clipNames,
          uv: { withUv: glb.primitivesWithUv, withoutUv: glb.primitivesWithoutUv, primitives: glb.primitives },
          pivots: { groups: bb.pivots.length, glbNodesWithTransform: glb.nodes.withTransform },
          findings: check.findings,
        },
      }
      const userProv = obj(args.provenance) ?? {}
      const tags = Array.isArray(args.tags)
        ? args.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
        : []
      const toolVersion = str(args.tool_version)
      const note = str(args.note)

      const glbResult = await registerAsset({
        id, kind, label, path: glbPath,
        provenance: {
          ...userProv,
          tool: 'blockbench',
          ...(toolVersion ? { tool_version: toolVersion } : {}),
          source: bbPath,
          generator: glb.generator,
          format: { model: bb.modelFormat, version: bb.formatVersion },
        },
        compat: { runtime: 'three', runtime_version: '0.160.0', format: 'gltf-2.0-glb', clips: glb.clipNames },
        qualification,
        tags: [...new Set(['blockbench', ...tags])],
        ...(note ? { note } : {}),
      }, who)

      const sourceResult = await registerAsset({
        id: `${id}-source`, kind: 'data', label: `${label} (Blockbench source)`, path: bbPath,
        provenance: {
          tool: 'blockbench', model: glbResult.ref,
          ...(toolVersion ? { tool_version: toolVersion } : {}),
          cubes: bb.cubes, cubesWithUv: bb.cubesWithUv, groups: bb.groups, clips: bb.clipNames,
        },
        tags: ['blockbench', 'source', 'bbmodel'],
      }, who)

      let animationResult = null
      if (glb.clipNames.length > 0) {
        animationResult = await registerAsset({
          id: `${id}-clips`, kind: 'animation', label: `${label} animation clips (${glb.clipNames.length})`,
          spec: { source: glbResult.ref, clips: glb.clipNames },
          provenance: { tool: 'blockbench', source: bbPath, model: glbResult.ref },
          qualification: { status: 'clip names match the Blockbench source', clips: glb.clipNames },
        }, who)
      }

      return out({
        ok: true, checks: check,
        registered: {
          glb: glbResult.ref, source: sourceResult.ref, animation: animationResult?.ref ?? null,
          results: { glb: glbResult, source: sourceResult, animation: animationResult },
        },
      })
    }
  } catch (e) {
    return bad(e instanceof Error ? e.message : String(e))
  }
  return null
}
