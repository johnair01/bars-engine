import 'server-only'

/** A binary glTF model's own structure, read from its chunks. The Foundry keeps the bytes exactly as they arrived
 * and names what the file says about itself, so a specimen's claims (joints, triangles, clips) can be checked against
 * the model the store holds instead of against a chat's summary of it. The geometry reader goes further than the
 * summary: it resolves each accessor into the BIN chunk and returns the vertices and triangle indices themselves, so a
 * container that merely declares a mesh is not mistaken for a model anything can be manufactured from. */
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

export type GlbPrimitive = {
  /** 4 for TRIANGLES; the glTF mode of the primitive (4 when omitted, as the specification says). */
  mode: number
  positions: Array<[number, number, number]>
  indices: number[]
  triangles: number
}

export type GlbGeometry = {
  version: number
  byteLength: number
  primitives: GlbPrimitive[]
  vertices: number
  triangles: number
}

const MAGIC = 0x46546c67 // 'glTF', read little-endian
const JSON_CHUNK = 0x4e4f534a // 'JSON'
const BIN_CHUNK = 0x004e4942 // 'BIN\0'

export class FoundryModelError extends Error {}

export function isGlb(bytes: Buffer): boolean {
  return bytes.length >= 12 && bytes.readUInt32LE(0) === MAGIC
}

type Accessor = {
  bufferView?: number
  byteOffset?: number
  componentType?: number
  count?: number
  type?: string
}
type BufferView = { buffer?: number; byteOffset?: number; byteLength?: number; byteStride?: number }
type Primitive = { attributes?: Record<string, number>; indices?: number; mode?: number }
type Mesh = { primitives?: Primitive[] }
type Skin = { joints?: number[] }
type Animation = { name?: string }
type Document = {
  asset?: { generator?: string }
  accessors?: Accessor[]
  bufferViews?: BufferView[]
  buffers?: unknown[]
  meshes?: Mesh[]
  skins?: Skin[]
  animations?: Animation[]
  materials?: unknown[]
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : [])

/** The header and both chunks, once. Every boundary is checked before anything is read out of a chunk. */
function readChunks(bytes: Buffer): { version: number; byteLength: number; doc: Document; bin: Buffer } {
  if (!isGlb(bytes)) throw new FoundryModelError('The file is not a binary glTF model (.glb).')
  const version = bytes.readUInt32LE(4)
  if (version !== 2) throw new FoundryModelError('Only binary glTF version 2 is accepted.')
  const byteLength = bytes.readUInt32LE(8)
  if (byteLength !== bytes.length) throw new FoundryModelError('The GLB declares a length its own bytes do not have.')

  let doc: Document | null = null
  let bin: Buffer | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(offset)
    const kind = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (length <= 0 || start + length > bytes.length) throw new FoundryModelError('A GLB chunk runs past the end of the file.')
    if (kind === JSON_CHUNK && !doc) {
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
      doc = parsed as Document
    }
    if (kind === BIN_CHUNK && !bin) bin = bytes.subarray(start, start + length)
    offset = start + length
  }
  if (!doc) throw new FoundryModelError('The GLB holds no JSON chunk.')
  return { version, byteLength, doc, bin: bin ?? Buffer.alloc(0) }
}

/** Validates the whole container before anything is stored: the header's magic, version and declared length, then every
 * chunk boundary, then the JSON chunk. A file that fails any of these is not a model this store will preserve. */
export function readGlbSummary(bytes: Buffer): GlbSummary {
  const { version, byteLength, doc } = readChunks(bytes)
  const accessors = list<Accessor>(doc.accessors)
  const count = (index: number | undefined) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= accessors.length) return 0
    const value = accessors[index]?.count
    return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0
  }
  const meshes = list<Mesh>(doc.meshes)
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
  const joints = list<Skin>(doc.skins).reduce((total, skin) => total + (skin?.joints?.length ?? 0), 0)
  const animations = list<Animation>(doc.animations).map((animation, index) =>
    typeof animation?.name === 'string' && animation.name.trim() ? animation.name.trim() : `clip-${index + 1}`)

  return {
    version,
    byteLength,
    generator: typeof doc.asset?.generator === 'string' ? doc.asset.generator : null,
    meshes: meshes.length,
    skinnedMeshes,
    joints,
    triangles,
    materials: Array.isArray(doc.materials) ? doc.materials.length : 0,
    animations,
  }
}

const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const readComponent = (bin: Buffer, offset: number, componentType: number): number => {
  switch (componentType) {
    case 5120: return bin.readInt8(offset)
    case 5121: return bin.readUInt8(offset)
    case 5122: return bin.readInt16LE(offset)
    case 5123: return bin.readUInt16LE(offset)
    case 5125: return bin.readUInt32LE(offset)
    case 5126: return bin.readFloatLE(offset)
    default: throw new FoundryModelError(`Unsupported accessor component type ${componentType}.`)
  }
}

/**
 * Resolves every mesh primitive into real geometry: the POSITION vec3 values read from the BIN chunk, its indices, and
 * the triangle count that follows from them. A declared accessor that runs past its buffer view, an index outside the
 * vertex list, or a mesh with no POSITION accessor is refused. This is the check that separates a usable model from a
 * container that merely names one.
 */
export function readGlbGeometry(bytes: Buffer): GlbGeometry {
  const { version, byteLength, doc, bin } = readChunks(bytes)
  const accessors = list<Accessor>(doc.accessors)
  const views = list<BufferView>(doc.bufferViews)

  const readVec3 = (accessorIndex: number): Array<[number, number, number]> => {
    const accessor = accessors[accessorIndex]
    if (!accessor) throw new FoundryModelError('A primitive names an accessor the file does not hold.')
    if (accessor.componentType !== 5126 || accessor.type !== 'VEC3') {
      throw new FoundryModelError('A POSITION accessor must be FLOAT VEC3.')
    }
    const view = typeof accessor.bufferView === 'number' ? views[accessor.bufferView] : undefined
    if (!view) throw new FoundryModelError('A POSITION accessor names no buffer view.')
    const count = accessor.count
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
      throw new FoundryModelError('A POSITION accessor declares no vertices.')
    }
    const elementBytes = 12
    const stride = typeof view.byteStride === 'number' && view.byteStride > 0 ? view.byteStride : elementBytes
    if (stride < elementBytes) throw new FoundryModelError('A buffer view stride is smaller than one vec3.')
    const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    const viewEnd = (view.byteOffset ?? 0) + (view.byteLength ?? 0)
    const end = base + stride * (count - 1) + elementBytes
    if (base < 0 || end > bin.length || end > viewEnd || end > byteLength) {
      throw new FoundryModelError('A POSITION accessor reads past the bytes the file holds.')
    }
    const out: Array<[number, number, number]> = []
    for (let i = 0; i < count; i++) {
      const at = base + i * stride
      out.push([readComponent(bin, at, 5126), readComponent(bin, at + 4, 5126), readComponent(bin, at + 8, 5126)])
    }
    return out
  }

  const readIndices = (accessorIndex: number, vertices: number): number[] => {
    const accessor = accessors[accessorIndex]
    if (!accessor) throw new FoundryModelError('A primitive names an index accessor the file does not hold.')
    if (accessor.type !== 'SCALAR' || ![5121, 5123, 5125].includes(accessor.componentType ?? -1)) {
      throw new FoundryModelError('An index accessor must be an unsigned integer SCALAR.')
    }
    const view = typeof accessor.bufferView === 'number' ? views[accessor.bufferView] : undefined
    if (!view) throw new FoundryModelError('An index accessor names no buffer view.')
    const count = accessor.count
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
      throw new FoundryModelError('An index accessor declares no indices.')
    }
    const componentType = accessor.componentType!
    const size = COMPONENT_BYTES[componentType]
    const stride = typeof view.byteStride === 'number' && view.byteStride > 0 ? view.byteStride : size
    if (stride < size) throw new FoundryModelError('A buffer view stride is smaller than one index.')
    const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    const viewEnd = (view.byteOffset ?? 0) + (view.byteLength ?? 0)
    const end = base + stride * (count - 1) + size
    if (base < 0 || end > bin.length || end > viewEnd || end > byteLength) {
      throw new FoundryModelError('An index accessor reads past the bytes the file holds.')
    }
    const out: number[] = []
    for (let i = 0; i < count; i++) {
      const index = readComponent(bin, base + i * stride, componentType)
      if (index < 0 || index >= vertices) throw new FoundryModelError('A triangle index points outside its vertex list.')
      out.push(index)
    }
    return out
  }

  const primitives: GlbPrimitive[] = []
  let totalVertices = 0
  let totalTriangles = 0
  for (const mesh of list<Mesh>(doc.meshes)) {
    for (const primitive of list<Primitive>(mesh?.primitives)) {
      const positionIndex = primitive?.attributes?.POSITION
      if (typeof positionIndex !== 'number') throw new FoundryModelError('A primitive carries no POSITION attribute.')
      const positions = readVec3(positionIndex)
      const mode = typeof primitive.mode === 'number' ? primitive.mode : 4
      const indices = typeof primitive.indices === 'number'
        ? readIndices(primitive.indices, positions.length)
        : positions.map((_, i) => i)
      if (mode !== 4) throw new FoundryModelError('Only TRIANGLES primitives (mode 4) are accepted.')
      if (indices.length % 3 !== 0) throw new FoundryModelError('A TRIANGLES primitive holds a partial triangle.')
      const triangles = Math.floor(indices.length / 3)
      totalVertices += positions.length
      totalTriangles += triangles
      primitives.push({ mode, positions, indices, triangles })
    }
  }
  if (!primitives.length) throw new FoundryModelError('The model carries no mesh primitives.')
  return { version, byteLength, primitives, vertices: totalVertices, triangles: totalTriangles }
}
