// Embodied Harvest 001: the candidate axe, its two grips and the swing pose, driven on the harness's own character.
// No parallel rig: the figure is the Foundry Tripo warrior the harness loads; idle/walk/jog still play underneath and this file
// bends the right arm, left arm and torso on top of them each fixed step (harness hook env.afterStep).
// The axe is a PRIMITIVE CANDIDATE (no approved axe exists in the record). It is a child of the right hand bone, so it is attached
// for real; the pose is authored as hand position + handle direction + edge direction in the stance frame (f forward, r = the character's right, which is world -x at heading 0, u up).

export const AXE = Object.freeze({ handle: 0.95, butt: 0.05, head0: 0.72, head1: 0.92, bladeReach: 0.18, supportAt: 0.2, handleRadius: 0.022 }) // metres, axe local y = toward the head

// key poses in the stance frame. P = right-hand grip point, d = handle direction (butt -> head), e = edge direction (the leading side).
const KEYS = {
  ready:   { P: [0.22, 0.20, 0.95], d: [0.30, -0.35, 0.88], e: [0.90, 0.0, -0.30], twist: 0 },
  windup:  { P: [0.05, 0.25, 1.30], d: [-0.35, 0.25, 0.90], e: [0.90, 0.05, 0.25], twist: -0.5 },
  contact: { P: [0.18, 0.05, 1.05], d: [0.78, -0.34, 0.44], e: [0.45, 0.0, -0.89], twist: 0.35 },
}
// Embodied Harvest 002: the horizontal sweep. A key is the right-hand grip point P, the handle's yaw `yaw` (degrees, 0 = straight
// ahead, + = toward the character's right) and pitch, and the torso twist. The edge always faces the way the head travels in a
// right-to-left sweep, square to the handle and level: e = (sin yaw, -cos yaw, 0). So the strike is a real arc in a level plane.
export const HKEYS = Object.freeze({
  ready:   { P: [0.18, -0.12, 1.15], yaw: 55, pitch: -15, twist: 0 },
  windup:  { P: [0.18, 0.16, 1.05], yaw: 108, pitch: 6, twist: -0.75 },
  contact: { P: [0.18, -0.14, 0.95], yaw: 24, pitch: -2, twist: 0.12 },
  follow:  { P: [0.06, -0.02, 1.05], yaw: -55, pitch: -10, twist: 0.7 },  // only after the sixth (breaking) contact
  miss:    { P: [0.12, -0.2, 0.95], yaw: 5, pitch: -6, twist: 0.38 },   // a sweep through empty air that slows on its own
  rebound: { back: 0.045, yaw: 15, twist: -0.12 },                       // the push back off the trunk: hands toward the body, head back along its arc
  // via poses, so the left hand can stay on the handle through the long arcs (searched on the rig's measured reach)
  followVia:  { P: [0.12, 0.06, 1.15], yaw: -15, pitch: 0, twist: 0.4 },
  breakVia:   { P: [0.06, -0.02, 1.15], yaw: -10, pitch: -10, twist: 0.35 },
  missVia:    { P: [0.12, -0.2, 1.15], yaw: 45, pitch: 0, twist: 0.2 },
})
const D2R = Math.PI / 180
const hk = k => { const y = k.yaw * D2R, p = k.pitch * D2R; return { P: k.P, d: [Math.cos(y) * Math.cos(p), Math.sin(y) * Math.cos(p), Math.sin(p)], e: [Math.sin(y), -Math.cos(y), 0], twist: k.twist } }
const hlerp = (a, b, t) => ({ P: a.P.map((x, i) => x + (b.P[i] - x) * t), yaw: a.yaw + (b.yaw - a.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t, twist: a.twist + (b.twist - a.twist) * t })
const via = (a, m, b, t) => (t < 0.5 ? hlerp(a, m, t * 2) : hlerp(m, b, t * 2 - 1))
/** The rebound pose at 0..1 of the way out: hands pulled toward the body, head back along its arc, the torso giving a little. Never past the contact yaw. */
export function reboundKey(u) { const K = HKEYS.contact, R = HKEYS.rebound, g = Math.sin(Math.PI / 2 * Math.min(1, Math.max(0, u))); return { P: [K.P[0] - R.back * g, K.P[1] + 0.01 * g, K.P[2]], yaw: K.yaw + R.yaw * g, pitch: K.pitch, twist: K.twist + R.twist * g } }
/** The horizontal key at phase/progress; `outcome` picks where recover starts. Exported so a test can sweep it without THREE. */
export function hKeyAt(phase, p, outcome) {
  const q = p * p * (3 - 2 * p), H = HKEYS
  if (phase === 'windup') return hlerp(H.ready, H.windup, q)
  if (phase === 'strike') return hlerp(H.windup, H.contact, Math.pow(p, 1.6))
  if (phase === 'impact') { const c = Math.sin(Math.PI * p) * 0.012; return { ...H.contact, P: [H.contact.P[0] - c, H.contact.P[1], H.contact.P[2]] } } // arms take the jolt; the edge does not advance
  if (phase === 'rebound') return reboundKey(p)
  if (phase === 'follow') return via(H.contact, H.followVia, H.follow, 1 - Math.pow(1 - p, 2))
  if (phase === 'miss') return hlerp(H.contact, H.miss, 1 - Math.pow(1 - p, 2))
  if (phase === 'recover') {
    if (outcome === 'break') return via(H.follow, H.breakVia, H.ready, q)
    if (outcome === 'miss') return via(H.miss, H.missVia, H.ready, q)
    const from = outcome === 'cancel' ? H.windup : outcome ? reboundKey(1) : H.contact; return hlerp(from, H.ready, q)
  }
  return H.ready
}
/** Where the edge midpoint sits, and the way the edge faces, for a horizontal key, in the stance frame (f, r, u). */
export function hEdge(k) { const K = hk(k), em = (AXE.head0 + AXE.head1) / 2; return { P: [0, 1, 2].map(i => K.P[i] + K.d[i] * em + K.e[i] * AXE.bladeReach), e: K.e } }

const lerp = (a, b, t) => a + (b - a) * t
const ease = t => t * t * (3 - 2 * t)
const norm = v => { const L = Math.hypot(...v); return v.map(x => x / L) }

export function makeRig(THREE, fig, holder, opts = {}) {
  const horizontal = opts.swing === 'horizontal'
  const V = (a) => new THREE.Vector3(...a), bones = fig.bones
  const rest = {}
  for (const k of ['R_Upperarm', 'R_Forearm', 'R_Hand', 'L_Upperarm', 'L_Forearm', 'L_Hand', 'Waist', 'Spine01']) rest[k] = bones[k]
  const wq = b => b.getWorldQuaternion(new THREE.Quaternion()), wp = b => b.getWorldPosition(new THREE.Vector3())
  const setW = (b, q) => { const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()); b.quaternion.copy(pq.invert().multiply(q)); b.updateMatrixWorld(true) }
  const basis = (y, z) => { const Y = y.clone().normalize(), X = new THREE.Vector3().crossVectors(Y, z).normalize(), Z = new THREE.Vector3().crossVectors(X, Y); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)) }

  // the hand's own axes, read from the rig: w = knuckle line (index -> pinky), v = fingers direction, in the hand's local frame
  fig.figure.updateMatrixWorld(true)
  function handAxes(side) {
    // from the finger bones' own local positions (their parent is the hand). v = fingers direction (wrist -> middle knuckle);
    // w = the knuckle line, thumb side minus pinky side made square to v; n = the palm normal, v x w (its sign is settled by the curl test)
    const pos = n => { const b = bones[side + n]; if (b.parent !== bones[side + '_Hand']) throw new Error(side + n + ' is not a child of the hand'); return b.position.clone() }
    const v = pos('_Mid1').normalize(), t = pos('_Thumb1').sub(pos('_Pinky1')); t.addScaledVector(v, -t.dot(v)); const w = t.normalize()
    return { w, v, squareness: Math.abs(w.dot(v)), mid1: pos('_Mid1'), thumb1: pos('_Thumb1'), pinky1: pos('_Pinky1'), index1: pos('_Index1') }
  }
  const HA = { R: handAxes('R'), L: handAxes('L') }
  // fist: the handle runs along the knuckle line, the blade side points along the fingers
  const fistQ = side => basis(HA[side].w, HA[side].v) // maps the axe frame (y = handle, z = edge) onto the hand frame
  // the axe: a child of the right hand with the fist's offset, so it stays attached whatever the pose
  const axe = new THREE.Group(); axe.name = 'candidate-axe (PRIMITIVE, provisional)'; axe.userData.provisional = true
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.8 }), steel = new THREE.MeshStandardMaterial({ color: 0xb9c0c6, roughness: 0.35, metalness: 0.6 }), edge = new THREE.MeshStandardMaterial({ color: 0xeef3f6, roughness: 0.2, metalness: 0.8 })
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(AXE.handleRadius, AXE.handleRadius * 1.05, AXE.handle, 12), wood); shaft.position.y = (AXE.handle - AXE.butt * 2) / 2 + 0.0 - AXE.butt + AXE.butt; shaft.position.y = AXE.handle / 2 - AXE.butt
  const hl = AXE.head1 - AXE.head0, head = new THREE.Mesh(new THREE.BoxGeometry(0.06, hl, AXE.bladeReach * 0.8), steel); head.position.set(0, (AXE.head0 + AXE.head1) / 2, AXE.bladeReach * 0.4)
  const bevel = new THREE.Mesh(new THREE.BoxGeometry(0.014, hl * 1.08, 0.05), edge); bevel.position.set(0, (AXE.head0 + AXE.head1) / 2, AXE.bladeReach - 0.02)
  for (const m of [shaft, head, bevel]) { m.castShadow = true; axe.add(m) }
  // the two grip anchors and the cutting-edge midpoint, as real child objects so they can be measured in world space
  const gripP = new THREE.Object3D(); gripP.name = 'grip-primary'; gripP.position.set(0, 0, 0)
  const gripS = new THREE.Object3D(); gripS.name = 'grip-support'; gripS.position.set(0, AXE.supportAt, 0)
  const edgeMid = new THREE.Object3D(); edgeMid.name = 'edge-mid'; edgeMid.position.set(0, (AXE.head0 + AXE.head1) / 2, AXE.bladeReach)
  axe.add(gripP, gripS, edgeMid)
  // the axe's frame in the hand: axe-local y (handle) = hand w (the knuckle line), axe-local z (edge) = hand v (the fingers)
  const rHand = bones.R_Hand; rHand.add(axe); axe.quaternion.copy(fistQ('R')); axe.visible = false
  const hs = rHand.getWorldScale(new THREE.Vector3()); axe.scale.setScalar(1 / hs.x) // the hand bone carries the holder's scale; the axe is authored in metres
  axe.updateMatrixWorld(true)

  // ---- the palm and the fingers --------------------------------------------------------------------------------------------
  // The handle passes through a palm point: partway to the middle knuckle, pushed to the palm side. The palm side is not assumed: it is the way a
  // finger tip moves when the finger is curled about the knuckle line. Curl angles are then searched until each tip rests on the handle.
  const FING = ['Index', 'Mid', 'Ring', 'Pinky'], chain = (side, f) => [1, 2, 3].map(i => bones[`${side}_${f}${i}`])
  const hsW = bones.R_Hand.getWorldScale(new THREE.Vector3()).x
  const curlAbout = (side, f, ang, axisW, wts = [0.55, 0.95, 0.7]) => chain(side, f).forEach((b, i) => { setW(b, new THREE.Quaternion().setFromAxisAngle(axisW, ang * wts[i]).multiply(wq(b))) })
  const palm = {}, curlA = { R: {}, L: {} }, tipExtra = 0.012, pad = 0.01
  const lineDist = (P, A, D) => P.clone().sub(A).cross(D).length() / D.length()
  for (const side of ['R', 'L']) {
    const hand = bones[side + '_Hand'], H = HA[side], saved = Object.values(bones).filter(b => /(Index|Mid|Ring|Pinky|Thumb)\d$/.test(b.name) && b.name.startsWith(side)).map(b => [b, b.quaternion.clone()])
    const restore = () => { saved.forEach(([b, q]) => b.quaternion.copy(q)); fig.figure.updateMatrixWorld(true) }
    fig.figure.updateMatrixWorld(true)
    const axisW = H.w.clone().transformDirection(hand.matrixWorld).normalize()
    const m3 = bones[side + '_Mid3'], p0 = wp(m3); curlAbout(side, 'Mid', 1.0, axisW); fig.figure.updateMatrixWorld(true)
    const disp = wp(m3).sub(p0), vW = H.v.clone().transformDirection(hand.matrixWorld); disp.addScaledVector(vW, -disp.dot(vW)); restore()
    const nLocal = disp.clone().normalize().transformDirection(new THREE.Matrix4().copy(hand.matrixWorld).invert()).normalize() // palm normal, hand-local direction
    H.n = nLocal
    const pc = H.mid1.clone().multiplyScalar(0.55).addScaledVector(nLocal, 0.034 / hsW) // palm point, hand-local units
    const o = new THREE.Object3D(); o.name = 'palm-' + side; o.position.copy(pc); hand.add(o); palm[side] = o
  }
  axe.position.copy(palm.R.position); axe.updateMatrixWorld(true) // the handle's primary anchor IS the right palm point
  function calibrateCurl(side, axisPoint, axisDir) {
    const hand = bones[side + '_Hand'], H = HA[side], axisW = H.w.clone().transformDirection(hand.matrixWorld).normalize(), out = {}
    const saved = Object.values(bones).filter(b => /(Index|Mid|Ring|Pinky|Thumb)\d$/.test(b.name) && b.name.startsWith(side)).map(b => [b, b.quaternion.clone()])
    const restore = () => { saved.forEach(([b, q]) => b.quaternion.copy(q)); fig.figure.updateMatrixWorld(true) }
    for (const f of FING) {
      let best = { a: 0, err: 9 }
      for (let a = 0; a <= 2.3; a += 0.05) { restore(); curlAbout(side, f, a, axisW); fig.figure.updateMatrixWorld(true); const t = wp(bones[`${side}_${f}3`]); const e = Math.abs(lineDist(t, axisPoint, axisDir) - (AXE.handleRadius + pad)); if (e < best.err) best = { a, err: e } }
      out[f] = best; restore()
    }
    return out
  }
  // calibrate at rest against the handle line as it lies in the hand (right) and as the left palm will see it (the same line, through the left palm)
  { const A = axe.getWorldPosition(new THREE.Vector3()), D = new THREE.Vector3(0, 1, 0).applyQuaternion(axe.getWorldQuaternion(new THREE.Quaternion())); curlA.R = calibrateCurl('R', A, D)
    // left: a copy of the same geometry on the left hand, so build a stand-in line: through the left palm point, along the left knuckle line
    const hl = bones.L_Hand, Pl = palm.L.getWorldPosition(new THREE.Vector3()), Dl = HA.L.w.clone().transformDirection(hl.matrixWorld).normalize(); curlA.L = calibrateCurl('L', Pl, Dl) }
  const applyCurl = side => { const hand = bones[side + '_Hand'], axisW = HA[side].w.clone().transformDirection(hand.matrixWorld).normalize(); for (const f of FING) curlAbout(side, f, curlA[side][f].a, axisW); fig.figure.updateMatrixWorld(true) }
  const fingerSnap = Object.values(bones).filter(b => /(Index|Mid|Ring|Pinky)\d$/.test(b.name)).map(b => [b, b.quaternion.clone()]) // rest, reapplied before each curl
  function tipGaps(side, axisPoint, axisDir) { const o = {}; for (const f of FING) o[f] = +(lineDist(wp(bones[`${side}_${f}3`]), axisPoint, axisDir) - AXE.handleRadius).toFixed(4); return o }

  // two-bone-ish reach by CCD: rotate each bone on the chain so the tip lands on the target (world space)
  function reach(chain, tip, target, iters = 14) {
    for (let k = 0; k < iters; k++) for (const b of chain) {
      const bp = wp(b), cur = wp(tip).sub(bp), want = target.clone().sub(bp); if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) continue
      setW(b, new THREE.Quaternion().setFromUnitVectors(cur.normalize(), want.normalize()).multiply(wq(b)))
    }
    return wp(tip).distanceTo(target)
  }
  const twistW = (b, ang) => setW(b, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang).multiply(wq(b)))

  // the pose in world space for a given stance frame (origin o, heading h)
  function frameOf(o, h) { const f = new THREE.Vector3(Math.sin(h), 0, Math.cos(h)), r = new THREE.Vector3(-Math.cos(h), 0, Math.sin(h)), u = new THREE.Vector3(0, 1, 0); return { o, f, r, u, w: a => o.clone().addScaledVector(f, a[0]).addScaledVector(r, a[1]).addScaledVector(u, a[2]), dir: a => f.clone().multiplyScalar(a[0]).addScaledVector(r, a[1]).addScaledVector(u, a[2]).normalize() } }
  function blend(a, b, t) { return { P: a.P.map((x, i) => lerp(x, b.P[i], t)), d: norm(a.d.map((x, i) => lerp(x, b.d[i], t))), e: norm(a.e.map((x, i) => lerp(x, b.e[i], t))), twist: lerp(a.twist, b.twist, t) } }
  /** The key at this phase and progress. equip lifts the axe from the side to ready. */
  function keyAt(phase, p) {
    const q = ease(p)
    if (phase === 'windup') return blend(KEYS.ready, KEYS.windup, q)
    if (phase === 'strike') return blend(KEYS.windup, KEYS.contact, Math.pow(p, 1.6)) // accelerates into the blow
    if (phase === 'recover') return blend(KEYS.contact, KEYS.ready, q)
    return KEYS.ready
  }
  const IDLEQ = {}
  /**
   * Apply the pose on top of the animated idle. Called after the mixer each fixed step.
   * @returns the measured numbers of this instant (grip errors, edge point), for the receipts.
   */
  function apply(phase, p, o, heading, amount = 1, outcome = null) {
    fingerSnap.forEach(([b, q]) => b.quaternion.copy(q)) // the idle clip does not drive fingers, so they are put back to rest before any curl
    if (amount <= 0) { axe.visible = false; fig.figure.updateMatrixWorld(true); return null }
    axe.visible = true
    const F = frameOf(o, heading), K = horizontal ? hk(hKeyAt(phase, p, outcome)) : keyAt(phase, p)
    fig.figure.updateMatrixWorld(true)
    twistW(bones.Waist, K.twist * 0.55 * amount); twistW(bones.Spine01, K.twist * 0.45 * amount)
    fig.figure.updateMatrixWorld(true)
    const P = F.w(K.P), d = F.dir(K.d), e = F.dir(K.e), Qaxe = basis(d, e)
    // right: the palm point to the grip point, the hand turned so the handle is d and the edge is e; repeated because turning the hand moves the palm point
    const Qr = Qaxe.clone().multiply(basis(HA.R.w, HA.R.v).invert()), Ql = Qaxe.clone().multiply(basis(HA.L.w.clone().multiplyScalar(-1), HA.L.v).invert())
    let rErr = 0
    for (let k = 0; k < 3; k++) { rErr = reach([bones.R_Forearm, bones.R_Upperarm], gripP, P); setW(bones.R_Hand, Qr); axe.updateMatrixWorld(true) }
    const S = gripS.getWorldPosition(new THREE.Vector3()); let lErr = 0
    for (let k = 0; k < (horizontal ? 6 : 3); k++) { lErr = reach([bones.L_Forearm, bones.L_Upperarm], palm.L, S, horizontal ? 40 : 14); setW(bones.L_Hand, Ql); axe.updateMatrixWorld(true) }
    const wholeAmount = amount
    if (wholeAmount > 0) for (const side of ['R', 'L']) { const hand = bones[side + '_Hand'], axisW = HA[side].w.clone().transformDirection(hand.matrixWorld).normalize(); for (const f of FING) curlAbout(side, f, curlA[side][f].a * wholeAmount, axisW) }
    fig.figure.updateMatrixWorld(true); axe.updateMatrixWorld(true)
    const pR = palm.R.getWorldPosition(new THREE.Vector3()), pL = palm.L.getWorldPosition(new THREE.Vector3())
    return { rGripErr: pR.distanceTo(gripP.getWorldPosition(new THREE.Vector3())), lGripErr: pL.distanceTo(gripS.getWorldPosition(new THREE.Vector3())), rReachErr: rErr, lReachErr: lErr }
  }
  /** Each finger tip's distance to the handle surface (metres; 0 is touching the wood), for both hands, at the current pose. */
  function fingerGaps() {
    const A = gripP.getWorldPosition(new THREE.Vector3()), D = new THREE.Vector3(0, 1, 0).applyQuaternion(axe.getWorldQuaternion(new THREE.Quaternion()))
    return { R: tipGaps('R', A, D), L: tipGaps('L', A, D), curlRad: { R: Object.fromEntries(FING.map(f => [f, +curlA.R[f].a.toFixed(2)])), L: Object.fromEntries(FING.map(f => [f, +curlA.L[f].a.toFixed(2)])) } }
  }
  const edgeWorld = () => edgeMid.getWorldPosition(new THREE.Vector3())
  const gripWorld = () => ({ primary: gripP.getWorldPosition(new THREE.Vector3()), support: gripS.getWorldPosition(new THREE.Vector3()) })
  /** The edge midpoint at the contact key for a stance at the origin facing +z (f = z, r = x): forward, sideways and height above the hand frame origin. Analytic, from KEYS. */
  function contactReach(feet = 0) {
    if (horizontal) { const E = hEdge(HKEYS.contact); return { forward: E.P[0], right: E.P[1], height: E.P[2] + feet, edgeDir: [E.e[0], E.e[1]] } }
    const K0 = KEYS.contact, em = (AXE.head0 + AXE.head1) / 2, d = norm(K0.d), dot = d[0] * K0.e[0] + d[1] * K0.e[1] + d[2] * K0.e[2]
    const K = { P: K0.P, d, e: norm(K0.e.map((x, i) => x - d[i] * dot)) } // basis() squares the edge direction against the handle, so the placement does too
    const f = K.P[0] + K.d[0] * em + K.e[0] * AXE.bladeReach, r = K.P[1] + K.d[1] * em + K.e[1] * AXE.bladeReach, u = K.P[2] + K.d[2] * em + K.e[2] * AXE.bladeReach
    return { forward: f, right: r, height: u + feet }
  }
  return { horizontal, axe, apply, fingerGaps, palm, edgeWorld, gripWorld, contactReach, KEYS, handAxes: HA, bones, wp }
}
