/**
 * Blockbench source (.bbmodel) and binary glTF (.glb) checks for the Authoring Kit.
 *
 * A Blockbench export is a pair: the editable `.bbmodel` (JSON, format_version up to 5.0) and the `.glb` the game loads
 * (glTF 2.0). This module reads both without Three.js or a browser so the same check runs in the Council MCP server,
 * in vitest and in scripts/blockbench/demo.ts. It reports three things the kit names: UVs (TEXCOORD_0 on every mesh
 * primitive), pivots (named groups and node transforms) and animation clip names (the .bbmodel animations against the
 * .glb clips). Errors refuse registration; warnings are recorded in the Foundry qualification.
 */

export type Vec3 = [number, number, number]

export class BlockbenchError extends Error {}

export type BlockbenchPivot = { name: string; origin: Vec3 | null; rotation: Vec3 | null }
export type BlockbenchTexture = { name: string; width: number | null; height: number | null; uvWidth: number | null; uvHeight: number | null }

export type BbmodelSummary = {
  formatVersion: string | null
  modelFormat: string | null
  name: string | null
  resolution: { width: number; height: number } | null
  cubes: number
  cubesWithUv: number
  groups: number
  pivots: BlockbenchPivot[]
  textures: BlockbenchTexture[]
  clipNames: string[]
}

export type GlbPivot = { name: string; translation: Vec3 | null; rotation: number[] | null; scale: Vec3 | null; matrix: number[] | null }

export type GlbInspect = {
  version: number
  byteLength: number
  generator: string | null
  meshes: number
  primitives: number
  primitivesWithUv: number
  primitivesWithoutUv: number
  nodes: { count: number; names: string[]; withTransform: number; pivots: GlbPivot[] }
  skins: number
  joints: number
  textures: number
  materials: number
  clipNames: string[]
}

export type Finding = { severity: 'error' | 'warning'; code: string; message: string; details?: Record<string, unknown> }

export type BlockbenchCheck = {
  /** True when no error finding blocks registration. Warnings may still be present. */
  ok: boolean
  /** True when there are no findings at all. */
  clean: boolean
  findings: Finding[]
  bbmodel: BbmodelSummary | null
  glb: GlbInspect | null
}

export type BlockbenchCheckInput = { bbmodel?: string | unknown; glb: Uint8Array }

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const vec3 = (v: unknown): Vec3 | null => (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => num(n) !== null)
  ? [v[0] as number, v[1] as number, v[2] as number] : null)
const numList = (v: unknown): number[] | null => (Array.isArray(v) && v.length > 0 && v.every((n) => num(n) !== null) ? v as number[] : null)

/** Read a Blockbench project source: meta, cubes, outliner groups (pivots), textures and animation names. */
export function parseBbmodel(source: string | unknown): BbmodelSummary {
  let doc: unknown = source
  if (typeof source === 'string') {
    try { doc = JSON.parse(source) } catch { throw new BlockbenchError('The Blockbench source (.bbmodel) is not valid JSON.') }
  }
  if (!isRec(doc)) throw new BlockbenchError('The Blockbench source (.bbmodel) is not a JSON object.')
  const meta = isRec(doc.meta) ? doc.meta : null
  if (!meta) throw new BlockbenchError('The .bbmodel file has no meta block; a Blockbench project always carries one.')
  const formatVersion = text(meta.format_version) ?? text(meta.format) ?? null
  const modelFormat = text(meta.model_format) ?? null

  const elements = Array.isArray(doc.elements) ? doc.elements : list(doc.cubes)
  const cubes = elements.filter(isRec)
  const cubeHasUv = (el: Rec): boolean => {
    if (Array.isArray(el.uv_offset)) return true
    const faces = isRec(el.faces) ? Object.values(el.faces) : []
    return faces.some((face) => isRec(face) && Array.isArray(face.uv))
  }
  const cubesWithUv = cubes.filter(cubeHasUv).length

  const pivots: BlockbenchPivot[] = []
  const walk = (nodes: unknown[]) => {
    for (const node of nodes) {
      if (!isRec(node)) continue
      const children = Array.isArray(node.children) ? node.children : null
      if (!children) continue
      pivots.push({
        name: text(node.name) ?? `group-${pivots.length + 1}`,
        origin: vec3(node.origin),
        rotation: vec3(node.rotation),
      })
      walk(children)
    }
  }
  walk(list(doc.outliner))

  const textures: BlockbenchTexture[] = list(doc.textures).filter(isRec).map((tex, i) => ({
    name: text(tex.name) ?? `texture-${i + 1}`,
    width: num(tex.width),
    height: num(tex.height),
    uvWidth: num(tex.uv_width),
    uvHeight: num(tex.uv_height),
  }))

  const clipNames = list(doc.animations).filter(isRec).map((anim) => text(anim.name)).filter((n): n is string => Boolean(n))
  const res = isRec(doc.resolution) ? doc.resolution : null
  const width = num(res?.width), height = num(res?.height)

  return {
    formatVersion,
    modelFormat,
    name: text(doc.name) ?? text(meta.name) ?? null,
    resolution: width !== null && height !== null ? { width, height } : null,
    cubes: cubes.length,
    cubesWithUv,
    groups: pivots.length,
    pivots,
    textures,
    clipNames,
  }
}

type GlbDoc = {
  asset?: unknown
  meshes?: unknown
  nodes?: unknown
  skins?: unknown
  textures?: unknown
  materials?: unknown
  animations?: unknown
}

const GLB_MAGIC = 0x46546c67
const GLB_JSON = 0x4e4f534a

/** Read a binary glTF 2.0 container and report UV coverage, node pivots and animation clip names. */
export function inspectGlb(bytes: Uint8Array): GlbInspect {
  if (!(bytes instanceof Uint8Array)) throw new BlockbenchError('The GLB input is not a byte array.')
  if (bytes.byteLength < 12) throw new BlockbenchError('The file is not a binary glTF model (.glb).')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new BlockbenchError('The file is not a binary glTF model (.glb).')
  const version = view.getUint32(4, true)
  if (version !== 2) throw new BlockbenchError('Only binary glTF version 2 is accepted.')
  const byteLength = view.getUint32(8, true)
  if (byteLength !== bytes.byteLength) throw new BlockbenchError('The GLB declares a length its own bytes do not have.')

  let doc: GlbDoc | null = null
  for (let offset = 12; offset + 8 <= bytes.byteLength;) {
    const length = view.getUint32(offset, true)
    const kind = view.getUint32(offset + 4, true)
    const start = offset + 8
    if (length <= 0 || start + length > bytes.byteLength) throw new BlockbenchError('A GLB chunk runs past the end of the file.')
    if (kind === GLB_JSON && !doc) {
      const chunk = new TextDecoder('utf-8').decode(bytes.subarray(start, start + length)).replace(/\u0000+$/g, '')
      let parsed: unknown
      try { parsed = JSON.parse(chunk) } catch { throw new BlockbenchError('The GLB JSON chunk is not readable JSON.') }
      if (!isRec(parsed)) throw new BlockbenchError('The GLB JSON chunk is not a glTF document.')
      doc = parsed as GlbDoc
    }
    offset = start + length
  }
  if (!doc) throw new BlockbenchError('The GLB holds no JSON chunk.')

  let primitives = 0
  let primitivesWithUv = 0
  for (const mesh of list(doc.meshes)) {
    if (!isRec(mesh)) continue
    for (const primitive of list(mesh.primitives)) {
      if (!isRec(primitive)) continue
      primitives += 1
      const attrs = isRec(primitive.attributes) ? primitive.attributes : null
      if (attrs && typeof attrs.TEXCOORD_0 === 'number') primitivesWithUv += 1
    }
  }

  const nodeRecords = list(doc.nodes).filter(isRec)
  const names: string[] = []
  const pivots: GlbPivot[] = []
  let withTransform = 0
  nodeRecords.forEach((node, i) => {
    const name = text(node.name) ?? `node-${i}`
    names.push(name)
    const translation = vec3(node.translation)
    const rotation = numList(node.rotation)
    const scale = vec3(node.scale)
    const matrix = numList(node.matrix)
    const moved = Boolean(translation && translation.some((v) => v !== 0))
      || Boolean(rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0 || rotation[3] !== 1))
      || Boolean(scale && scale.some((v) => v !== 1))
      || Boolean(matrix)
    if (moved) {
      withTransform += 1
      pivots.push({ name, translation, rotation, scale, matrix })
    }
  })

  const joints = list(doc.skins).filter(isRec).reduce((total, skin) => total + list(skin.joints).length, 0)
  const clipNames = list(doc.animations).map((animation, i) => {
    const rec = isRec(animation) ? animation : null
    return text(rec?.name) ?? `clip-${i + 1}`
  })

  return {
    version,
    byteLength,
    generator: isRec(doc.asset) ? text(doc.asset.generator) : null,
    meshes: list(doc.meshes).length,
    primitives,
    primitivesWithUv,
    primitivesWithoutUv: primitives - primitivesWithUv,
    nodes: { count: nodeRecords.length, names, withTransform, pivots },
    skins: list(doc.skins).length,
    joints,
    textures: list(doc.textures).length,
    materials: list(doc.materials).length,
    clipNames,
  }
}

/**
 * Check one export pair. Errors: unreadable source or GLB, a clip the source defines that the GLB lacks, or a source
 * with cubes whose GLB exports no mesh. Warnings: primitives without UVs, a rig-only GLB with no cubes in the source,
 * clips the source does not list, and source groups or origins missing from the GLB nodes.
 */
export function checkBlockbenchExport(input: BlockbenchCheckInput): BlockbenchCheck {
  const findings: Finding[] = []
  let bbmodel: BbmodelSummary | null = null
  let glb: GlbInspect | null = null

  if (input.bbmodel !== undefined) {
    try { bbmodel = parseBbmodel(input.bbmodel) } catch (e) {
      findings.push({ severity: 'error', code: 'bbmodel-unreadable', message: e instanceof Error ? e.message : String(e) })
    }
  }
  try { glb = inspectGlb(input.glb) } catch (e) {
    findings.push({ severity: 'error', code: 'glb-unreadable', message: e instanceof Error ? e.message : String(e) })
  }
  if (!glb) return { ok: false, clean: false, findings, bbmodel, glb }

  if (glb.meshes === 0) {
    const sourceHasCubes = Boolean(bbmodel && bbmodel.cubes > 0)
    findings.push({
      severity: sourceHasCubes ? 'error' : 'warning',
      code: sourceHasCubes ? 'mesh-missing' : 'rig-only-export',
      message: sourceHasCubes
        ? 'The .bbmodel has cubes but the .glb carries no meshes.'
        : 'The .glb carries no meshes (rig-only export); it needs an external body mesh.',
      details: { cubes: bbmodel?.cubes ?? null, meshes: glb.meshes },
    })
  }
  if (glb.primitivesWithoutUv > 0) {
    findings.push({
      severity: 'warning', code: 'uv-missing',
      message: `${glb.primitivesWithoutUv} of ${glb.primitives} mesh primitive(s) have no TEXCOORD_0 UVs.`,
      details: { withUv: glb.primitivesWithUv, withoutUv: glb.primitivesWithoutUv, primitives: glb.primitives },
    })
  }
  if (bbmodel) {
    const sourceClips = new Set(bbmodel.clipNames)
    const glbClips = new Set(glb.clipNames)
    const missing = bbmodel.clipNames.filter((n) => !glbClips.has(n))
    if (missing.length > 0) {
      findings.push({
        severity: 'error', code: 'clip-missing',
        message: `The .bbmodel defines clips missing from the .glb: ${missing.join(', ')}.`,
        details: { missing, source: bbmodel.clipNames, glb: glb.clipNames },
      })
    }
    const extra = glb.clipNames.filter((n) => !sourceClips.has(n))
    if (extra.length > 0) {
      findings.push({
        severity: 'warning', code: 'clip-extra',
        message: `The .glb carries clips the .bbmodel does not list: ${extra.join(', ')}.`,
        details: { extra, source: bbmodel.clipNames, glb: glb.clipNames },
      })
    }
    if (bbmodel.pivots.length > 0) {
      const nodeNames = new Set(glb.nodes.names)
      const missingNodes = bbmodel.pivots.map((p) => p.name).filter((n) => !nodeNames.has(n))
      if (missingNodes.length > 0) {
        findings.push({
          severity: 'warning', code: 'pivot-node-missing',
          message: `${missingNodes.length} Blockbench group(s) have no node with the same name in the .glb: ${missingNodes.slice(0, 8).join(', ')}.`,
          details: { missing: missingNodes, groups: bbmodel.pivots.map((p) => p.name), nodes: glb.nodes.names },
        })
      }
      const offsetPivots = bbmodel.pivots.filter((p) => p.origin && p.origin.some((v) => Math.abs(v) > 1e-6))
      if (offsetPivots.length > 0 && glb.nodes.withTransform === 0) {
        findings.push({
          severity: 'warning', code: 'pivot-transform-missing',
          message: 'The .bbmodel places group pivots off the origin, but no .glb node carries a translation, rotation, scale or matrix.',
          details: { offsetPivots: offsetPivots.map((p) => p.name) },
        })
      }
    }
  }
  const ok = findings.every((f) => f.severity !== 'error')
  return { ok, clean: findings.length === 0, findings, bbmodel, glb }
}
