const dec = new TextDecoder(),
  enc = new TextEncoder()
export function unpack(bytes) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const h = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const i = (off) => h.getUint32(off, true)
  if (raw.length < 28 || i(0) !== 0x46546c67 || i(4) !== 2 || i(8) !== raw.length || i(16) !== 0x4e4f534a)
    throw Error('Use a binary glTF 2.0 file with a .glb extension.')
  const n = i(12),
    doc = JSON.parse(dec.decode(raw.subarray(20, 20 + n)))
  if (
    28 + n > raw.length ||
    i(n + 24) !== 0x004e4942 ||
    doc.buffers?.length !== 1 ||
    doc.buffers[0].uri != null ||
    doc.images?.some((o) => o.uri != null)
  )
    throw Error('Embed every image and buffer in the GLB before importing.')
  if ((doc.extensionsRequired || []).some((k) => /compression|basisu/.test(k)))
    throw Error('Export an uncompressed GLB for retargeting.')
  return { doc, bin: raw.subarray(n + 28) }
}
export function readTrack({ doc, bin }, index) {
  const a = doc.accessors[index],
    v = doc.bufferViews[a.bufferView]
  const width = { SCALAR: 1, VEC4: 4 }[a.type]
  if (a.componentType !== 5126 || !width || a.sparse || (v.byteStride && v.byteStride !== width * 4))
    throw Error('Expected tightly packed float data in the reference library.')
  return new Float32Array(
    bin.buffer,
    bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0),
    a.count * width
  )
}
export function motions(bank) {
  const map = new Map()
  for (const clip of bank.doc.animations || []) {
    const keys = clip.channels.map((c) => {
      const s = clip.samplers[c.sampler]
      if (c.target.path !== 'rotation') throw Error('Only local rotation curves are supported.')
      return { node: c.target.node, values: readTrack(bank, s.output), times: readTrack(bank, s.input) }
    })
    map.set(clip.name, { name: clip.name, keys, extra: clip.extras })
  }
  return map
}
export function pack({ doc, bin }, clips) {
  const out = structuredClone(doc)
  const parts = []
  let length = 0

  const used = new Set(),
    views = new Set()
  const retain = (holder, key) => {
    const id = holder[key]
    if (Number.isInteger(id)) used.add(id)
  }
  const refs = []
  function link(holder, key) {
    if (!holder || holder[key] == null) return
    retain(holder, key)
    refs.push([holder, key])
  }
  function links(entry) {
    if (entry) for (const k of Object.keys(entry)) link(entry, k)
  }
  for (const mesh of out.meshes || [])
    for (const primitive of mesh.primitives) {
      link(primitive, 'indices')
      links(primitive.attributes)
      for (const morph of primitive.targets || []) links(morph)
    }
  for (const skin of out.skins || []) link(skin, 'inverseBindMatrices')
  for (const node of out.nodes || []) links(node.extensions?.EXT_mesh_gpu_instancing?.attributes)
  const accIds = [...used].sort((a, b) => a - b)
  out.accessors = accIds.map((i) => out.accessors[i])
  for (const [o, key] of refs) o[key] = accIds.indexOf(o[key])
  const viewRefs = []
  function keepView(o) {
    if (o && o.bufferView != null) {
      views.add(o.bufferView)
      viewRefs.push(o)
    }
  }
  for (const a of out.accessors) {
    keepView(a)
    keepView(a.sparse?.indices)
    keepView(a.sparse?.values)
  }
  for (const image of out.images || []) keepView(image)
  const viewIds = [...views].sort((a, b) => a - b)
  out.bufferViews = viewIds.map((i) => out.bufferViews[i])
  for (const o of viewRefs) o.bufferView = viewIds.indexOf(o.bufferView)
  for (const v of out.bufferViews) {
    const offset = v.byteOffset || 0
    parts.push(bin.subarray(offset, offset + v.byteLength))
    v.byteOffset = length
    const padding = -v.byteLength & 3
    length += v.byteLength + padding
    if (padding) parts.push(new Uint8Array(padding))
  }
  const acc = (values, kind) => {
    const view = out.bufferViews.length
    out.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: values.byteLength })
    parts.push(new Uint8Array(values.buffer, values.byteOffset, values.byteLength))
    length += values.byteLength
    const info = {
      bufferView: view,
      componentType: 5126,
      type: kind,
      count: values.length / (kind === 'SCALAR' ? 1 : 4)
    }
    if (kind === 'SCALAR') Object.assign(info, { min: [values[0]], max: [values.at(-1)] })
    out.accessors.push(info)
    return out.accessors.length - 1
  }
  out.animations = clips.map(({ name, keys, extra }) => {
    const times = keys[0].times,
      time = acc(times, 'SCALAR')
    const samplers = keys.map((k) => {
      if (k.values.length !== 4 * times.length || !k.times.every((x, i) => x === times[i]))
        throw Error('Mismatched track timing')
      return { input: time, output: acc(k.values, 'VEC4'), interpolation: 'LINEAR' }
    })
    return {
      name,
      extras: extra,
      samplers,
      channels: keys.map((k, i) => ({ sampler: i, target: { node: k.node, path: 'rotation' } }))
    }
  })
  if (!clips.length) delete out.animations
  return encode(out, parts)
}
export function encode(out, parts) {
  const length = parts.reduce((n, p) => n + p.byteLength, 0)
  out.buffers[0].byteLength = length
  const j = enc.encode(JSON.stringify(out)),
    n = (j.byteLength + 3) & ~3
  const data = new Uint8Array(28 + n + length),
    head = new DataView(data.buffer)
  const word = (off, v) => head.setUint32(off, v, true)
  word(0, 0x46546c67)
  word(4, 2)
  word(8, data.length)
  word(12, n)
  word(16, 0x4e4f534a)
  data.set(j, 20)
  data.fill(32, j.length + 20, n + 20)
  word(n + 20, length)
  word(n + 24, 0x004e4942)
  let offset = n + 28
  for (const p of parts) {
    data.set(p, offset)
    offset += p.length
  }
  return data
}
