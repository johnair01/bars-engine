import 'server-only'

/** A binary glTF model's own structure, read from its JSON chunk. The Foundry keeps the bytes exactly as they arrived
 * and names what the file says about itself, so a specimen's claims (joints, triangles, clips) can be checked against
 * the model the store holds instead of against a chat's summary of it. */
export type GlbSummary = {
  version: number
  byteLength: number
  generator: string | null
  meshes: number
  skinnedMeshes: number
  joints: number
  triangles: number
  materials: number
  animations: string[]
}

const MAGIC = 0x46546c67 // 'glTF', read little-endian
const JSON_CHUNK = 0x4e4f534a // 'JSON'

export class FoundryModelError extends Error {}

export function isGlb(bytes: Buffer): boolean {
  return bytes.length >= 12 && bytes.readUInt32LE(0) === MAGIC
}

type Accessor = { count?: number }
type Primitive = { attributes?: Record<string, number>; indices?: number }
type Mesh = { primitives?: Primitive[] }
type Skin = { joints?: number[] }
type Animation = { name?: string }
type Document = {
  asset?: { generator?: string }
  accessors?: Accessor[]
  meshes?: Mesh[]
  skins?: Skin[]
  animations?: Animation[]
  materials?: unknown[]
}

/** Validates the whole container before anything is stored: the header's magic, version and declared length, then every
 * chunk boundary, then the JSON chunk. A file that fails any of these is not a model this store will preserve. */
export function readGlbSummary(bytes: Buffer): GlbSummary {
  if (!isGlb(bytes)) throw new FoundryModelError('The file is not a binary glTF model (.glb).')
  const version = bytes.readUInt32LE(4)
  if (version !== 2) throw new FoundryModelError('Only binary glTF version 2 is accepted.')
  const byteLength = bytes.readUInt32LE(8)
  if (byteLength !== bytes.length) throw new FoundryModelError('The GLB declares a length its own bytes do not have.')

  let document: Document | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(offset)
    const kind = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (length <= 0 || start + length > bytes.length) throw new FoundryModelError('A GLB chunk runs past the end of the file.')
    if (kind === JSON_CHUNK && !document) {
      const text = bytes.subarray(start, start + length).toString('utf8').replace(/\u0000+$/g, '')
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        throw new FoundryModelError('The GLB JSON chunk is not readable JSON.')
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new FoundryModelError('The GLB JSON chunk is not a glTF document.')
      }
      document = parsed as Document
    }
    offset = start + length
  }
  if (!document) throw new FoundryModelError('The GLB holds no JSON chunk.')

  const list = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : [])
  const accessors = list<Accessor>(document.accessors)
  const count = (index: number | undefined) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= accessors.length) return 0
    const value = accessors[index]?.count
    return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0
  }
  const meshes = list<Mesh>(document.meshes)
  let skinnedMeshes = 0
  let triangles = 0
  for (const mesh of meshes) {
    const primitives = list<Primitive>(mesh?.primitives)
    if (primitives.some(primitive => typeof primitive?.attributes?.JOINTS_0 === 'number')) skinnedMeshes += 1
    for (const primitive of primitives) {
      const vertices = typeof primitive?.indices === 'number' ? count(primitive.indices) : count(primitive?.attributes?.POSITION)
      triangles += Math.floor(vertices / 3)
    }
  }
  const joints = list<Skin>(document.skins).reduce((total, skin) => total + (skin?.joints?.length ?? 0), 0)
  const animations = list<Animation>(document.animations).map((animation, index) =>
    typeof animation?.name === 'string' && animation.name.trim() ? animation.name.trim() : `clip-${index + 1}`)

  return {
    version,
    byteLength,
    generator: typeof document.asset?.generator === 'string' ? document.asset.generator : null,
    meshes: meshes.length,
    skinnedMeshes,
    joints,
    triangles,
    materials: Array.isArray(document.materials) ? document.materials.length : 0,
    animations,
  }
}
