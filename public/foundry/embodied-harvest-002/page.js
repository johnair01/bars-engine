// Embodied Harvest 002 page (store record embodied-harvest-002-horizontal-progressive), forked from the 001 page, which stays as it was.
// The same harness, bay, rig and First Tree ledger, extended: a horizontal sweep; hits 1-5 stop at the trunk surface, rebound and
// shake the rooted tree; hit 6 alone breaks the trunk, follows through, fells it and dispenses six timber. Fixture numbers are NONCANON.
// Exposes window.__bay for the browser runner (tools/foundry/embodied_harvest_002_run.mjs).
import { startHarness } from '/foundry/harness/harness.js';
import * as L from '/foundry/first-tree/ledger.js';
import { makeEnv, BAY } from '../embodied-harvest/env.js';
import { makeRig, AXE, HKEYS, hEdge } from '../embodied-harvest/rig.js';
import * as C from '../embodied-harvest/contract.js';

export const FIX = Object.freeze({ treeYield: 6, requiredHits: 6 }) // independent fixture parameters, not balance
const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), KEY = 'embodied-harvest-v2', ACTOR = 'fixture-player', TREE = 'tree-1';
const fresh = () => L.newWorld({ intention: 'A hall where friends can rest after the long walk', ...FIX })
let ledger = (() => { try { const t = localStorage.getItem(KEY); if (t) return L.load(t) } catch {} return fresh() })();
const persist = () => { try { localStorage.setItem(KEY, L.save(ledger)) } catch {} };
const SLOW = Math.max(1, +Q.get('slow') || 1) // test aid only: ?slow=3 stretches the swing so a slow headless browser can press in the windup
const NONCE = Math.random().toString(36).slice(2, 8) // keys this page's contacts so a repeated contact event is refused by the ledger
const action = C.createAction(), receipts = [], T = BAY.tree;
let H, THREE, rig, treeG, tilt, stump, upper, notch, lotMesh, fall = null, shake = null, chips = [], carry = null, forced = null, stanceInfo = null, noSnap = false, last = null, keyN = 0, stop = null
let frozen = false, pending = 0, cutH = 1.0, hitDir = { x: 1, z: 0 }, notchDir = { x: 0, z: -1 }, audio = null
const effects = [] // every hit effect drawn, for the runner: { hit, kind }
const say = t => { receipts.push(t); $('log').innerHTML = receipts.slice(-7).map(x => '<div>' + x + '</div>').join('') };
const tree = () => ledger.trees[TREE]
const treeDown = () => !!tree().harvested;

// ---- the tree: a stump, an upper trunk that breaks off at the notch, a notch that deepens with each accepted hit -------------
function onBuild(g, THREE_) {
  THREE = THREE_; treeG = new THREE.Group(); treeG.position.set(T.x, 0, T.z); treeG.name = 'tree-1 (greybox)'
  tilt = new THREE.Group(); tilt.name = 'root-pivot (shake)'; treeG.add(tilt)
  const bark = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 1 }), leaf = new THREE.MeshStandardMaterial({ color: 0x4f7a43, roughness: 1, flatShading: true })
  stump = new THREE.Group(); stump.name = 'stump'; tilt.add(stump)
  upper = new THREE.Group(); upper.name = 'upper trunk (falls)'; tilt.add(upper)
  lotMesh = new THREE.Group(); lotMesh.name = 'timber lot (6)'; lotMesh.visible = false
  for (let i = 0; i < FIX.treeYield; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 10), bark); b.rotation.z = Math.PI / 2; const row = i < 3 ? 0 : i < 5 ? 1 : 2, k = i < 3 ? i : i < 5 ? i - 3 : 0, n = [3, 2, 1][row]; b.position.set(0, 0.12 + 0.21 * row, (k - (n - 1) / 2) * 0.25); b.castShadow = true; b.name = 'timber ' + (i + 1); lotMesh.add(b) }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.8, 32), new THREE.MeshBasicMaterial({ color: 0xe09a3e, transparent: true, opacity: 0.8, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; lotMesh.add(ring)
  g.add(treeG); g.add(lotMesh); lotMesh.position.set(LOT.x, 0, LOT.z)
  build.bark = bark; build.leaf = leaf
}
function build() { // called once the cut height is known (the contact edge height, measured from the rig)
  const bark = build.bark, leaf = build.leaf, r0 = T.radius, r1 = T.radius * 0.8, rAt = y => r0 + (r1 - r0) * (y / T.height)
  stump.clear(); upper.clear()
  const s = new THREE.Mesh(new THREE.CylinderGeometry(rAt(cutH), r0, cutH, 14), bark); s.position.y = cutH / 2; s.castShadow = true; stump.add(s)
  // the upper part pivots on the hinge: the far side of the cut, so it tips away along the fall lane (+z)
  upper.position.set(0, cutH, r0 * 0.9)
  const u = new THREE.Mesh(new THREE.CylinderGeometry(r1, rAt(cutH), T.height - cutH, 14), bark); u.position.set(0, (T.height - cutH) / 2, -r0 * 0.9); u.castShadow = true; upper.add(u)
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), leaf); crown.position.set(0, T.height - cutH + 0.5, -r0 * 0.9); crown.castShadow = true; upper.add(crown)
  // the notch: a dark wedge sunk into the face the edge strikes; it is scaled by the accepted hits, never by a miss
  notch = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 1 }))
  notch.name = 'notch'; const holder = new THREE.Group(); holder.name = 'notch-holder'; holder.position.y = cutH; holder.rotation.y = Math.atan2(notchDir.x, notchDir.z); holder.add(notch); tilt.add(holder)
  drawProgress()
}
function drawProgress() { // the persistent marks of the hits so far: notch depth and, once felled, the fallen upper
  const h = tree().hits || 0, need = tree().requiredHits || FIX.requiredHits, f = Math.min(1, h / need)
  notch.visible = h > 0; const depth = T.radius * (0.25 + 0.6 * f), height = 0.07 + 0.1 * f
  notch.scale.set(0.2 + 0.08 * f, height, depth); notch.position.set(0, 0, T.radius - depth / 2 + 0.012)
  if (treeDown() && !fall) layUpper(1)
  if (!treeDown()) layUpper(0)
}
const LOT = { x: 2.0, z: 5.5 }
const bodyInLane = (p) => p.x >= T.x - BAY.fallLane.halfWidth && p.x <= T.x + BAY.fallLane.halfWidth && p.z >= T.z - T.radius && p.z <= T.z + BAY.fallLane.length
function layUpper(g) { // g: 0 standing .. 1 down. Tips about the hinge, then settles to the ground (no bounce, no second impact)
  const a = (Math.PI / 2) * Math.min(1, g / 0.85); upper.rotation.x = a
  upper.position.y = cutH - (cutH - T.radius * 0.8) * Math.max(0, (g - 0.85) / 0.15)
}

const nearTree = p => Math.hypot(p.x - stanceInfo.S.x, p.z - stanceInfo.S.z) <= 0.5
const dist2 = (p, x, z) => Math.hypot(p.x - x, p.z - z)
function intent() { const k = H.input.keys, s = H.input.stick; return (k.size > 0 && [...k].some(x => 'wasdarrowuparrowdownarrowleftarrowright'.includes(x))) || (s && Math.hypot(s.x, s.y) > 0.3) }

// ---- one fixed step ---------------------------------------------------------------------------------------------------------
function afterStep(h, dt) {
  const A = h.walker.A, p = A.position
  if (!stanceInfo) return
  const sdt = frozen ? (pending > 0 ? Math.min(pending, 1 / 60) : 0) : dt / SLOW; if (frozen) pending = Math.max(0, pending - sdt)
  let phase, prog, outcome
  if (forced) { phase = forced.phase; prog = forced.p; outcome = forced.outcome; if (forced.pos) { p.x = forced.pos[0]; p.z = forced.pos[1]; h.walker.heading = A.rotation.y = forced.heading ?? 0 } }
  else {
    if (!treeDown() && !carry) for (const e of C.setStance(action, nearTree(p))) logEv(e); else if (action.phase === 'ready' && (treeDown() || carry)) for (const e of C.setStance(action, false)) logEv(e)
    if (action.phase === 'windup' && intent()) for (const e of C.moveIntent(action)) logEv(e)
    if (C.locked(action) && !noSnap) { const k = Math.min(1, dt * 7); p.x += (stanceInfo.S.x - p.x) * k; p.z += (stanceInfo.S.z - p.z) * k; const hd = h.walker.heading; h.walker.heading = hd + Math.atan2(Math.sin(0 - hd), Math.cos(0 - hd)) * Math.min(1, dt * 10); A.rotation.y = h.walker.heading }
    else if (action.phase === 'ready') { const hd = h.walker.heading; h.walker.heading = hd + Math.atan2(Math.sin(0 - hd), Math.cos(0 - hd)) * Math.min(1, dt * 6); A.rotation.y = h.walker.heading }
    phase = action.phase; prog = C.progress(action); outcome = action.outcome
  }
  const showing = forced ? 1 : (action.equipped || C.locked(action)) ? (action.phase === 'ready' ? Math.min(1, action.t / C.TIMES.equip) : 1) : 0
  const bn = ['Waist', 'Spine01', 'R_Upperarm', 'R_Forearm', 'R_Hand', 'L_Upperarm', 'L_Forearm', 'L_Hand'], saved = bn.map(n => h.fig.bones[n].quaternion.clone())
  const pose = (ph, pr, oc) => rig.apply(ph === 'idle' ? 'ready' : ph, pr, new THREE.Vector3(p.x, p.y, p.z), h.walker.heading, showing, oc)
  let m = pose(phase, prog, outcome)
  if (!forced) {
    // contact is judged on the exact contact key, not on the last drawn frame, so the gap is the gap at the instant of impact
    const ev = C.tick(action, sdt, () => { rig.apply('strike', 1, new THREE.Vector3(p.x, p.y, p.z), h.walker.heading, 1); return measureContact() }, accept)
    for (const e of ev) logEv(e)
    if (ev.length) m = pose(action.phase, C.progress(action), action.outcome) // redraw from the new phase, so no frame shows the head past the trunk
  }
  if (m) { last = m; if (showing < 1) bn.forEach((n, i) => h.fig.bones[n].quaternion.slerpQuaternions(saved[i], h.fig.bones[n].quaternion.clone(), showing)); h.fig.figure.updateMatrixWorld(true) }
  // the rooted shake: a damped tilt about the base, in the direction the edge pushed
  if (shake) { shake.t += sdt; const a = C.shakeAngle(shake.t); tilt.rotation.set(a * hitDir.z, 0, -a * hitDir.x); if (shake.t > C.SHAKE.dur) { shake = null; tilt.rotation.set(0, 0, 0) } }
  if (fall) { fall.t += sdt; const u = Math.min(1, Math.max(0, fall.t - fall.delay) / fall.dur), g = u * u; layUpper(g); if (u >= 1) { fall = null; layUpper(1); showLot(true); effects.push({ hit: tree().hits, kind: 'lot-released', quantity: ledger.lots.at(-1)?.quantity }); say('The tree is down. Six timber wait at the end of the lane.') } }
  for (const c of chips) { c.t += sdt; c.v.y -= 9.8 * sdt; c.m.position.addScaledVector(c.v, sdt); if (c.m.position.y < 0.03) { c.m.position.y = 0.03; c.v.set(0, 0, 0) } c.m.visible = c.t < 1.2 }
  if (stop) stop.update?.()
  refresh()
}
function logEv(e) { if (['equip', 'unequip', 'press-ignored', 'move-ignored', 'contact'].includes(e.type)) return; say(`swing ${e.swing || '-'}: ${e.type}${e.hit ? ' ' + e.hit + '/' + tree().requiredHits : ''}${e.gap != null ? ` (gap ${(e.gap * 1000).toFixed(0)} mm, height ${e.height.toFixed(2)} m)` : ''}${e.why ? ' — ' + e.why : ''}`) }

function measureContact() {
  const E = rig.edgeWorld(), dx = E.x - T.x, dz = E.z - T.z, gap = Math.hypot(dx, dz) - T.radius
  return { gap, height: E.y, edge: [E.x, E.y, E.z] }
}
// the one place a contact becomes a hit: the ledger accepts it (or refuses it), and only an accepted hit draws feedback
function accept(hit) {
  const inLane = bodyInLane(H.walker.A.position)
  const r = L.strike(ledger, ACTOR, TREE, `swing-${NONCE}-${action.swingId}`)
  if (!r.ok || r.duplicate) { window.__bay.contactLog.push({ swing: hit.swing, refused: r.why || 'duplicate' }); return { ok: false, why: r.why || 'duplicate contact' } }
  ledger = r.state; persist()
  shake = { t: 0 }; effects.push({ hit: r.hit, kind: 'shake' }); spawnChips(r.hit); thock(r.final); drawProgress(); effects.push({ hit: r.hit, kind: 'notch' })
  if (r.final) { fall = { t: 0, delay: 0.05, dur: 1.6 }; effects.push({ hit: r.hit, kind: 'break' }); say(`Hit ${r.hit}: the trunk breaks. Lot ${r.lot.id}: ${r.lot.quantity} timber once it is down. Player in the fall lane: ${inLane ? 'YES (fault)' : 'no'}.`) }
  else say(`Hit ${r.hit} of ${tree().requiredHits}: the axe stops at the bark and springs back; the tree shakes.`)
  window.__bay.contactLog.push({ swing: hit.swing, hit: r.hit, final: r.final, gap: hit.gap, height: hit.height, bodyInLane: inLane, lot: r.lot?.id || null })
  return { ok: true, final: r.final, hit: r.hit }
}
function spawnChips(n) { // a few restrained chips from the contact point, deterministic per hit
  const E = rig.edgeWorld(), mat = new THREE.MeshStandardMaterial({ color: 0xcaa574, roughness: 1 })
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 0.025), mat); m.position.copy(E); H.scene.add(m); const a = (i - 1.5) * 0.5 + n * 0.37
    chips.push({ m, t: 0, v: new THREE.Vector3(-hitDir.x * 1.2 + Math.sin(a) * 0.8, 1.4 + 0.3 * (i % 2), -hitDir.z * 1.2 + Math.cos(a) * 0.8) }) }
  while (chips.length > 24) { const c = chips.shift(); H.scene.remove(c.m) }
}
function thock(final) { try { audio = audio || new AudioContext(); const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(final ? 90 : 170, t); o.frequency.exponentialRampToValueAtTime(final ? 40 : 80, t + 0.12); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + (final ? 0.45 : 0.14)); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.5) } catch {} }
function showLot(on) { const lot = ledger.lots.find(l => l.remaining > 0); lotMesh.visible = !!lot && on && !carry }

// ---- the contextual button --------------------------------------------------------------------------------------------------
function actState() {
  const p = H.walker.A.position, P = ledger.project
  if (carry) { if (dist2(p, BAY.station.x, BAY.station.z) <= BAY.station.r) return { label: 'Deposit timber', run: depositNow }; return { label: `Carrying ${carry.remaining} timber — walk to the plan`, off: true } }
  const lot = ledger.lots.find(l => l.remaining > 0)
  if (lot && !fall && dist2(p, LOT.x, LOT.z) <= 1.5) return { label: `Collect ${lot.remaining} timber`, run: collectNow }
  if (!treeDown() && !fall) {
    if (!tree().cultivated) return { label: 'Tend the tree (fixture)', run: tendNow }
    if (nearTree(p)) return action.phase === 'ready' ? { label: 'Swing', run: swingNow } : { label: 'Swing', off: true }
    return { label: 'Walk to the mark', off: true }
  }
  if (!P.complete && P.deposited >= P.bill.timber && dist2(p, BAY.station.x, BAY.station.z) <= BAY.station.r) return { label: 'Raise the hall', run: completeNow }
  return { label: P.complete ? 'The hall stands' : 'House ' + P.deposited + '/' + P.bill.timber, off: true }
}
function tendNow() { const r = L.cultivate(ledger, ACTOR, TREE, { moveId: 'move-show-up', eaId: 'ea-fixture', barId: 'bar-fixture' }, 'tend-' + NONCE + '-' + ++keyN); if (r.ok) { ledger = r.state; persist(); say('Fixture: an aligned action is certified (noncanon). It earns the axe work on this one tree: six strikes.') } else say(r.why) }
function swingNow() { for (const e of C.press(action)) logEv(e) }
function collectNow() { const lot = ledger.lots.find(l => l.remaining > 0); carry = lot; lotMesh.visible = false; say('Collected ' + lot.remaining + ' timber.') }
function depositNow() { const need = ledger.project.bill.timber - ledger.project.deposited, q = Math.min(carry.remaining, need), r = L.deposit(ledger, ACTOR, carry.id, q, 'dep-' + NONCE + '-' + ++keyN); if (r.ok) { ledger = r.state; persist(); carry = null; say(`Deposited ${q} timber. House ${ledger.project.deposited}/${ledger.project.bill.timber}. Audit: ${L.audit(ledger).length === 0 ? 'sound' : 'BROKEN'}.`) } else say(r.why) }
function completeNow() { const r = L.complete(ledger, ACTOR, 'complete-' + NONCE); if (r.ok) { ledger = r.state; persist(); hall.visible = true; say('The hall is raised from six timber, every piece traced to tree-1.') } else say(r.why) }
function refresh() {
  const a = actState(), b = $('act'); b.textContent = a.label; b.disabled = !!a.off; b.onclick = a.run || null
  const t = tree(); $('tree').textContent = t.harvested ? `Tree felled · ${t.hits}/${t.requiredHits} hits` : `Tree · ${t.hits || 0}/${t.requiredHits} hits`
  $('where').textContent = `${action.phase} · swings ${action.swingId} · misses ${action.misses} · cancels ${action.cancels} · house ${ledger.project.deposited}/${ledger.project.bill.timber}`
}
addEventListener('keydown', e => { if (e.key === 'e' || e.key === 'Enter') $('act').click() })

// ---- start --------------------------------------------------------------------------------------------------------------------
const env = makeEnv({ afterStep, lockMove: () => (forced ? true : C.locked(action)), onBuild, treeDown })
H = await startHarness({ env, mount: $('stage'), ui: { base: $('stickBase'), knob: $('stickKnob'), jump: $('jump'), camMode: $('camMode'), hud: null }, character: Q.get('char') || 'tripo-warrior' })
THREE = H.THREE; rig = makeRig(THREE, H.fig, H.walker.A, { swing: 'horizontal' })
// the stance from the measured contact key: the trunk centre sits one radius beyond the edge, along the way the edge faces
const R0 = rig.contactReach(), cF = R0.forward + R0.edgeDir[0] * T.radius, cR = R0.right + R0.edgeDir[1] * T.radius
const S = { x: T.x + cR, z: T.z - cF } // heading 0: forward is +z, the character's right is -x
hitDir = { x: -R0.edgeDir[1], z: R0.edgeDir[0] }; notchDir = { x: -hitDir.x, z: -hitDir.z }; cutH = R0.height
stanceInfo = { S, reach: R0, distance: Math.hypot(T.x - S.x, T.z - S.z), hitDir, cutH }
build()
const mark = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 36), new THREE.MeshBasicMaterial({ color: 0x2f6f6a, transparent: true, opacity: 0.9, depthWrite: false })); mark.rotation.x = -Math.PI / 2; mark.position.set(S.x, 0.025, S.z); mark.name = 'stance mark'; H.scene.add(mark)
const hall = new THREE.Group(); hall.name = 'hall frame (fixture)'; { const wood = new THREE.MeshStandardMaterial({ color: 0x9b7650, roughness: 1 }); for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), wood); post.position.set(x, 0.8, z); post.castShadow = true; hall.add(post) } const beam = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.14, 1.7), wood); beam.position.y = 1.65; hall.add(beam) }
hall.position.set(BAY.station.x, 0, BAY.station.z); hall.visible = !!ledger.project.complete; H.scene.add(hall)
if (treeDown()) showLot(true)
const c = H.provenance.character; $('who').textContent = `${c.label} · sha256 ${c.sha256.slice(0, 10)}… · axe: primitive candidate`
refresh()

window.__bay = { H, rig, action, BAY, AXE, HKEYS, FIX, stanceInfo, contactLog: [], effects, receipts, get ledger() { return ledger }, treeDown, keys: C, L,
  press: swingNow, tend: tendNow, collect: collectNow, deposit: depositNow, complete: completeNow, act: actState,
  hold(phase, p, pos, heading, outcome) { forced = phase ? { phase, p, pos, heading, outcome } : null }, noSnap(v) { noSnap = v }, get lastPose() { return last }, measureContact,
  freeze(v) { frozen = !!v; pending = 0 }, advance(sec) { pending += sec }, get pending() { return pending },
  shakeNow() { return { x: tilt.rotation.x, z: tilt.rotation.z } }, upperAngle() { return upper.rotation.x }, notchScale() { return notch.visible ? notch.scale.z : 0 }, lotVisible() { return lotMesh.visible }, lotCount() { return lotMesh.children.filter(m => m.name.startsWith('timber')).length },
  resetWorld() { ledger = fresh(); persist(); carry = null; fall = null; shake = null; tilt.rotation.set(0, 0, 0); lotMesh.visible = false; hall.visible = false; Object.assign(action, C.createAction()); drawProgress(); effects.length = 0; this.contactLog.length = 0 },
  where() { const p = H.walker.A.position; return { x: p.x, z: p.z, heading: H.walker.heading } },
  camera(name) { // registered camera stops (metres)
    if (!name) { H.state.shotCam = null; stop = null; return }
    const cam = new THREE.PerspectiveCamera(name === 'map' ? 45 : name === 'impact' ? 40 : 50, innerWidth / innerHeight, 0.05, 200), tgt = new THREE.Vector3(), pos = new THREE.Vector3()
    const hand = n => rig.wp(H.fig.bones[n])
    const set = () => { if (name === 'map') { pos.set(0.0, 21, 1.2); tgt.set(0, 0, 2.6) } else if (name === 'top') { pos.set(S.x - 0.3, 4.6, S.z + 0.55); tgt.set(S.x - 0.3, 0.9, S.z + 0.6) } else if (name === 'side') { pos.set(S.x + 3.6, 1.35, S.z + 0.6); tgt.set(S.x, 1.05, S.z + 0.6) }
      else if (name === 'three-quarter') { pos.set(S.x - 2.4, 1.8, S.z - 1.6); tgt.set(S.x, 1.0, S.z + 0.7) } else if (name === 'back') { pos.set(S.x, 1.8, S.z - 3.0); tgt.set(S.x, 1.0, S.z + 1) }
      else if (name === 'impact') { pos.set(T.x - 2.6, cutH + 1.1, T.z - 2.0); tgt.set(T.x - 0.2, cutH - 0.05, T.z - 0.6) }
      else if (name === 'grip-right') { const h = hand('R_Hand'); pos.set(h.x + 0.5, h.y + 0.1, h.z + 0.55); tgt.copy(h) } else if (name === 'grip-left') { const h = hand('L_Hand'); pos.set(h.x - 0.55, h.y + 0.12, h.z + 0.5); tgt.copy(h) }
      else if (name === 'fall') { pos.set(5.5, 3.2, 0.2); tgt.set(0, 1.2, 5.2) }
      cam.position.copy(pos); cam.lookAt(tgt); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix() }
    set(); H.state.shotCam = cam; stop = { name, update: set }
  } }
document.body.dataset.bay = '1'
