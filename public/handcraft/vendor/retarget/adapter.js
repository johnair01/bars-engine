import { Matrix4, Quaternion, Vector3 } from 'three'
import { fitter, measure } from './fit.js'
import { motions } from './glb.js'
const vector = (...args) => new Vector3(...args)
const quat = () => new Quaternion()
const compose = (...q) => q.reduce((a, b) => a.multiply(b), quat()).normalize()
const inv = (q) => q.clone().invert()
const sub = (a, b) => a.clone().sub(b)
const digits = ['index', 'middle', 'ring', 'pinky', 'thumb']
const canonical = (side) =>
  ['hand', ...digits.flatMap((d) => [1, 2, 3].map((n) => d + '_0' + n))].map((k) => k + '_' + side)
export function matrices({ doc }) {
  const parent = Array(doc.nodes.length).fill(-1)
  doc.nodes.forEach((o, i) => {
    for (const j of o.children || []) {
      if (parent[j] !== -1) throw Error('Each joint must have one parent.')
      parent[j] = i
    }
  })
  const chain = [],
    seen = new Set()
  function get(j) {
    if (j < 0) return { position: vector(), rotation: quat(), world: new Matrix4() }
    if (chain[j]) return chain[j]
    if (seen.has(j)) throw Error('The skeleton is cyclic.')
    seen.add(j)
    const n = doc.nodes[j],
      p = parent[j]
    const local = n.matrix
      ? new Matrix4().fromArray(n.matrix)
      : new Matrix4().compose(
          vector(...(n.translation || [0, 0, 0])),
          quat().fromArray(n.rotation || [0, 0, 0, 1]),
          vector(...(n.scale || [1, 1, 1]))
        )
    const world = get(p).world.clone().multiply(local)
    const position = vector(),
      scale = vector(),
      rotation = quat()
    world.decompose(position, rotation, scale)
    return (chain[j] = {
      node: j,
      name: n.name ?? '',
      parent: p,
      world,
      position,
      rotation: rotation.normalize(),
      scale
    })
  }
  return doc.nodes.map((n, j) => get(j))
}
function basis(forward, radial) {
  const x = forward.clone().normalize()
  const z = vector().crossVectors(x, radial).normalize()
  if (x.lengthSq() < 0.98 || z.lengthSq() < 0.98) throw Error('Two or more reference joints are coincident.')
  const y = vector().crossVectors(z, x)
  return quat()
    .setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
    .normalize()
}
const clean = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')
function variants(i, s) {
  const side = s === 'l' ? 'left' : 'right'
  if (i === 0)
    return ['hand' + s, s + 'hand', side + 'hand', side + 'wrist', 'wrist' + s, 'wrist' + side, 'hand' + side]
  const finger = digits[Math.floor((i - 1) / 3)],
    k = (i - 1) % 3
  const names = { pinky: ['pinky', 'little', 'pinkie'], index: ['index', 'pointer'] }[finger] || [finger]
  const codes = [
    ['1', '01', 'proximal'],
    ['2', '02', 'intermediate'],
    ['3', '03', 'distal']
  ][k]
  return names.flatMap((f) =>
    codes.flatMap((d) => [
      f + d + s,
      s + f + d,
      side + 'hand' + f + d,
      side + f + d,
      f + d + side,
      side + 'finger' + f + d,
      'finger' + f + d + s,
      f + s + d
    ])
  )
}
export function resolve(bank, side, overrides = {}) {
  if (side !== 'l' && side !== 'r') throw Error('Choose left or right.')
  const { doc } = bank
  const bones = new Set((doc.skins || []).flatMap((s) => s.joints))
  const all = doc.nodes.map((n, id) => ({ id, raw: n.name || '', name: clean(n.name || '') }))
  const hints = overrides[side] ?? overrides
  const keys = canonical(side),
    map = []
  for (const [i, k] of keys.entries()) {
    const target = hints[k]
    const opts = variants(i, side)
    let possible = all.filter((n) => !bones.size || bones.has(n.id))
    if (target != null) possible = all.filter((n) => n.id === target || n.raw === target)
    else {
      const score = (n) =>
        n.raw === k
          ? 1000
          : opts.reduce(
              (v, x) => Math.max(v, n.name === x ? 500 + x.length : n.name.endsWith(x) ? x.length : 0),
              0
            )
      const scores = possible.map(score),
        best = Math.max(0, ...scores)
      possible = best ? possible.filter((n, j) => scores[j] === best) : []
    }
    if (possible.length !== 1)
      throw Error(
        (possible.length ? 'Ambiguous' : 'Unmapped') + ' joint ' + k + '. Supply an explicit bone map.'
      )
    const node = possible[0].id
    if (map.includes(node)) throw Error('One bone cannot be used twice.')
    map.push(node)
  }
  const chain = matrices(bank)
  for (let i = 0; i < map.length; i++) {
    const { node, parent, scale } = chain[map[i]]
    if (
      Math.min(scale.x, scale.y, scale.z) <= 0 ||
      Math.max(scale.x, scale.y, scale.z) / Math.min(scale.x, scale.y, scale.z) > 1.0002
    )
      throw Error('Apply any reflected or non-uniform joint scale before retargeting.')
    if (doc.nodes[node].matrix)
      throw Error('Use separate translation, rotation and scale transforms on animated joints.')
    if (i === 0) continue
    const expected = map[(i - 1) % 3 === 0 ? 0 : i - 1]
    let p = parent
    while (p !== -1 && !map.includes(p)) p = chain[p].parent
    if (p !== expected) throw Error('Unexpected hierarchy at ' + keys[i] + '. Check the map and joint order.')
  }
  return {
    map,
    chain,
    refs: map.map((j) => chain[j]),
    names: Object.fromEntries(keys.map((k, i) => [k, chain[map[i]].name]))
  }
}
function axes(ref) {
  const p = (i) => ref[i].position
  const f = sub(p(4).clone().lerp(p(7), 0.5), p(0)),
    radial = sub(p(1), p(10))
  const palm = basis(f, radial)
  const y = vector(0, 1, 0).applyQuaternion(palm)
  return ref.map((bone, i) => {
    if (!i) return palm
    const forward = i % 3 ? sub(p(i + 1), p(i)) : sub(p(i), p(i - 1))
    return basis(forward, y)
  })
}

export function adapter(bank, destination, side, { map = {}, keepRest = false, fit = true } = {}) {
  const src = resolve(bank, side)
  const target = resolve(destination, side, map)
  const f = axes(src.refs),
    g = axes(target.refs)
  const align = compose(g[0], inv(f[0]))
  const index = motions(bank)

  const same = target.refs.every(
    (b, i) =>
      b.position.distanceTo(src.refs[i].position) < 1e-7 && b.rotation.angleTo(src.refs[i].rotation) < 1e-6
  )
  const fitting = fit && !same ? fitter(measure(destination, target)) : null
  const fix = f.map((q, i) =>
    keepRest
      ? compose(inv(src.refs[i].rotation), inv(align))
      : compose(inv(src.refs[i].rotation), q, inv(g[i]))
  )
  const inverseParent = target.refs.map((b) =>
    b.parent === -1 ? quat() : inv(target.chain[b.parent].rotation)
  )
  function track(name, includeWrist = false) {
    const input = index.get(name)
    if (!input || input.keys.length !== 15) throw Error('Expected a complete set of 15 finger curves.')
    const timing = input.keys[0].times
    const match = src.refs.slice(1).map((b) => input.keys.find((k) => k.node === b.node))
    if (match.some((v) => !v)) throw Error('A hand channel is missing from the source.')
    const outputs = target.refs.map((b) => ({
      node: b.node,
      times: timing,
      values: new Float32Array(4 * timing.length)
    }))
    const extraWrist = includeWrist ? index.get(name + '_wrist')?.keys[0] : null
    if (includeWrist && !extraWrist) throw Error('No separate wrist channel for this performance.')
    const write = (i, t, q) => {
      const z = outputs[i].values,
        j = t * 4
      if (t > 0 && q.dot(quat().fromArray(z, j - 4)) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      q.toArray(z, j)
    }
    let frames = []
    for (let t = 0; t < timing.length; t++) {
      const srcWorld = [src.refs[0].rotation],
        delta = [quat()]
      for (let i = 1; i < 16; i++) {
        const par = (i - 1) % 3 === 0 ? 0 : i - 1
        srcWorld[i] = compose(srcWorld[par], quat().fromArray(match[i - 1].values, t * 4))
        delta[i] = compose(align, srcWorld[i], fix[i])
      }
      frames.push(delta)
    }
    if (fitting) frames = fitting(frames)
    for (let t = 0; t < timing.length; t++) {
      const delta = frames[t]
      for (let i = 1; i < 16; i++) {
        const par = (i - 1) % 3 === 0 ? 0 : i - 1

        write(i, t, compose(inverseParent[i], inv(delta[par]), delta[i], target.refs[i].rotation))
      }
      if (extraWrist) {
        const d = quat().fromArray(extraWrist.values, t * 4)
        const parent = src.chain[src.refs[0].parent]?.rotation || quat()
        const deltaW = compose(align, parent, d, inv(src.refs[0].rotation), inv(align))
        write(0, t, compose(inverseParent[0], deltaW, target.refs[0].rotation))
      }
    }
    const keys = includeWrist ? outputs : outputs.slice(1)
    const extra = { ...input.extra, mask: includeWrist ? 'full' : 'fingers', boneMap: target.names }
    if (input.extra?.parts) {
      extra.wrist = includeWrist
      extra.mask = keys.map((k) => target.chain[k.node].name)
    }
    return { name: includeWrist ? name + '_with_wrist' : name, extra, keys }
  }
  return { track, target, align, names: target.names }
}
