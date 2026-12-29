import { Matrix4, Quaternion, Vector3 } from 'three'
const v = () => new Vector3(),
  q = () => new Quaternion()
function accessor(bank, idx) {
  if (idx == null) return
  const { doc, bin } = bank
  const a = doc.accessors[idx],
    b = doc.bufferViews[a.bufferView]
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type]
  const cls = {
    5120: Int8Array,
    5121: Uint8Array,
    5122: Int16Array,
    5123: Uint16Array,
    5125: Uint32Array,
    5126: Float32Array
  }[a.componentType]
  if (a.sparse || !b || !size || !cls) return
  const stride = b.byteStride ? b.byteStride / cls.BYTES_PER_ELEMENT : size
  const data = new cls(
    bin.buffer,
    bin.byteOffset + (a.byteOffset || 0) + (b.byteOffset || 0),
    (a.count - 1) * stride + size
  )
  const scale = a.normalized ? 1 / { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1
  return { size, count: a.count, data, stride, at: (i, j) => data[i * stride + j] * scale }
}
export function skinSamples(bank, target) {
  const data = target.refs.map(() => []),
    seen = new Set()
  const d = bank.doc
  for (const n of d.nodes) {
    if (n.skin == null || n.mesh == null) continue
    const skin = d.skins[n.skin]
    const inv = accessor(bank, skin.inverseBindMatrices)
    if (!inv) continue
    const weights = skin.joints.map((x) => target.map.indexOf(x))
    const bind = skin.joints.map((id, i) =>
      new Matrix4().multiplyMatrices(
        target.chain[id].world,
        new Matrix4().fromArray(inv.data, i * inv.stride)
      )
    )
    if (!weights.some((j) => j > 0)) continue
    for (const { attributes: attr } of d.meshes[n.mesh].primitives) {
      const key = [n.skin, attr.POSITION, attr.JOINTS_0, attr.WEIGHTS_0].join('/')
      if (seen.has(key)) continue
      seen.add(key)
      const p = accessor(bank, attr.POSITION),
        j = accessor(bank, attr.JOINTS_0),
        w = accessor(bank, attr.WEIGHTS_0)
      if (!p || !j || !w) continue
      for (let i = 0; i < p.count; i++) {
        let rank = 0
        for (let h = 1; h < 4; h++) if (w.at(i, h) > w.at(i, rank)) rank = h
        const k = j.at(i, rank),
          b = weights[k]
        if (b < 0 || w.at(i, rank) < 0.57) continue
        const x = v()
          .fromArray(p.data, i * p.stride)
          .applyMatrix4(bind[k])
          .sub(target.refs[b].position)
        data[b].push(x)
      }
    }
  }
  return data
}
function quantile(a, f) {
  return a.sort((u, v) => u - v)[Math.floor((a.length - 1) * f)]
}

export function measure(bank, target) {
  const pts = skinSamples(bank, target)
  const refs = target.refs.map((x) => x.position)
  const width = refs[1].distanceTo(refs[10])
  const shafts = [null]
  for (let j = 1; j < 16; j++) {
    const tip = j % 3 === 0
    const dir = tip ? v().subVectors(refs[j], refs[j - 1]) : v().subVectors(refs[j + 1], refs[j])
    const len = dir.length()
    dir.normalize()
    const norm = pts[j].map((p) => v().crossVectors(p, dir).length())
    const r = pts[j].length > 5 ? quantile(norm, 0.968) : width * [0.156, 0.139, 0.13][(j - 1) % 3]
    const radius = Math.min(width * 0.222, Math.max(0.082 * width, r))
    const required = pts[j].map(
      (p, i) => p.dot(dir) - Math.sqrt(Math.max(0, (radius + 0.0006 * width) ** 2 - norm[i] ** 2))
    )
    const end = tip
      ? pts[j].length > 5
        ? Math.min(1.14 * len, quantile(required, 0.999))
        : len * 0.46
      : len * 0.866
    shafts.push({
      dir,
      step: dir.clone().multiplyScalar(len),
      len,
      radius,
      end: Math.max(width * 0.054, end)
    })
  }
  return { width, shafts, refs }
}
export function fitter(model) {
  const { width, shafts, refs } = model
  const unit = 1 / width
  const digits = []
  for (let i = 0; i < 5; i++) {
    const b = i * 3 + 1
    const samples = []
    for (let j = b; j < b + 3; j++) {
      const f = shafts[j],
        n = j === b + 2 ? 4 : 7
      for (let a = 0; a < n; a++) {
        const t = a / (n - 1)
        samples.push({
          j,
          offset: f.dir.clone().multiplyScalar(t * f.end),
          radius: f.radius * (1 - t * (j === b + 2 ? 0.002 : 0.028)) * unit,
          x: v(),
          local: v()
        })
      }
    }
    digits.push({
      b,
      base: v().subVectors(refs[b], refs[0]).multiplyScalar(unit),
      samples,
      turn: q(),
      corr: v(),
      gain: i === 4 ? 1.87 : i === 3 ? 1.3 : 0.96
    })
  }
  const pos = v(),
    rot = q(),
    temp = v(),
    u = v(),
    w = v(),
    delta = v(),
    axis = v()
  function prepare(records) {
    for (const digit of digits) {
      const { b } = digit
      pos.set(0, 0, 0)
      let j = b
      for (const pt of digit.samples) {
        if (pt.j !== j) {
          pos.add(temp.copy(shafts[j].step).applyQuaternion(records[j]))
          j = pt.j
        }
        pt.local.copy(pt.offset).applyQuaternion(records[j]).add(pos).multiplyScalar(unit)
      }
    }
  }
  function interference(a, b) {
    let gap = 0,
      first,
      last
    const guard = b.b === 13 ? 0.0106 : 0.0061
    for (const x of a.samples) {
      const buffer = (x.radius + 0.245) ** 2
      for (const y of b.samples) {
        const d = x.x.distanceToSquared(y.x)
        if (d > buffer) continue
        const h = Math.sqrt(d) - x.radius - y.radius - guard
        if (h < gap) {
          gap = h
          first = x
          last = y
        }
      }
    }
    if (gap >= -0.00001) return 0
    delta.subVectors(first.x, last.x).normalize()
    u.subVectors(first.x, a.base).cross(delta)
    w.subVectors(last.x, b.base).cross(delta)
    const correction = Math.min(
      0.48,
      (-gap * 0.935) / (0.0015 + a.gain * u.lengthSq() + b.gain * w.lengthSq())
    )
    a.corr.addScaledVector(u, a.gain * correction)
    b.corr.addScaledVector(w, -b.gain * correction)
    return -gap
  }
  function adjust(records, initial, iterations) {
    prepare(records)
    for (let k = 0; k < 5; k++) digits[k].turn.copy(initial?.[k] || rot.identity())
    for (let i = 0; i < iterations; i++) {
      for (const s of digits) {
        s.corr.set(0, 0, 0)
        for (const p of s.samples) p.x.copy(p.local).applyQuaternion(s.turn).add(s.base)
      }
      let worst = 0
      for (let j = 0; j < 4; j++)
        for (let l = j + 1; l < 5; l++) worst = Math.max(worst, interference(digits[j], digits[l]))
      if (worst < 0.0004) break
      for (const d of digits) {
        const angle = d.corr.length()
        if (angle < 1e-8) continue
        d.turn
          .premultiply(
            rot.setFromAxisAngle(axis.copy(d.corr).multiplyScalar(1 / angle), Math.min(0.113, angle))
          )
          .normalize()
      }
    }
    return digits.map((d) => d.turn.clone())
  }
  function run(frames) {
    const changes = frames.map((r) => adjust(r, null, 18))
    const weights = [1, 4, 6, 4, 1]
    return frames.map((r, i) => {
      const smooth = changes[i].map((p, j) => {
        if (!i || i === frames.length - 1) return p
        const k = new Quaternion(0, 0, 0, 0)
        for (let h = -2; h <= 2; h++) {
          const q0 = changes[Math.max(0, Math.min(frames.length - 1, i + h))][j],
            s = weights[h + 2]
          k.x += s * q0.x
          k.y += s * q0.y
          k.z += s * q0.z
          k.w += s * q0.w
        }
        return k.normalize()
      })
      const update = adjust(r, smooth, 11)
      for (let j = 1; j < 16; j++) r[j].premultiply(update[Math.floor((j - 1) / 3)])
      return r
    })
  }
  return run
}
