// Embodied Harvest 001 page: the Foundry harness + the bay + the action contract + the First Tree fixture ledger.
// Exposes window.__bay for the browser runner (tools/foundry/embodied_harvest_*.mjs). Fixture numbers are NONCANON.
import { startHarness } from '/foundry/harness/harness.js';
import * as L from '/foundry/first-tree/ledger.js';
import { makeEnv, BAY } from './env.js';
import { makeRig, AXE } from './rig.js';
import * as C from './contract.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), KEY = 'embodied-harvest-v1', ACTOR = 'fixture-player';
let ledger = (() => { try { const t = localStorage.getItem(KEY); if (t) return L.load(t) } catch {} return L.newWorld({ intention: 'A hall where friends can rest after the long walk' }) })();
const persist = () => { try { localStorage.setItem(KEY, L.save(ledger)) } catch {} };
const SLOW = Math.max(1, +Q.get('slow') || 1) // test aid only: ?slow=3 stretches the swing three times so a slow headless browser can press in the windup
const action = C.createAction(), receipts = [], T = BAY.tree;
let H, THREE, rig, treeG, trunk, lotMesh, fall = null, carry = null, forced = null, stanceInfo = null, noSnap = false, last = null, keyN = 0, stop = null;
const say = t => { receipts.push(t); $('log').innerHTML = receipts.slice(-7).map(x => '<div>' + x + '</div>').join('') };
const treeDown = () => !!ledger.trees['tree-1'].harvested;

function onBuild(g, THREE_) {
  THREE = THREE_; treeG = new THREE.Group(); treeG.position.set(T.x, 0, T.z); treeG.name = 'tree-1 (greybox)'
  const bark = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 1 }), leaf = new THREE.MeshStandardMaterial({ color: 0x4f7a43, roughness: 1, flatShading: true })
  trunk = new THREE.Group(); trunk.name = 'trunk-pivot'
  const t = new THREE.Mesh(new THREE.CylinderGeometry(T.radius * 0.8, T.radius, T.height, 14), bark); t.position.y = T.height / 2; t.castShadow = true; trunk.add(t)
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), leaf); crown.position.y = T.height + 0.5; crown.castShadow = true; trunk.add(crown)
  treeG.add(trunk); g.add(treeG)
  lotMesh = new THREE.Group(); lotMesh.name = 'timber lot'; lotMesh.visible = false
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 10), bark); b.rotation.z = Math.PI / 2; b.position.set(0, 0.12 + 0.2 * Math.floor(i / 2), (i % 2) * 0.26 - 0.13); b.castShadow = true; lotMesh.add(b) }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.8, 32), new THREE.MeshBasicMaterial({ color: 0xe09a3e, transparent: true, opacity: 0.8, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; lotMesh.add(ring)
  g.add(lotMesh); LOT.set(2.0, 0, 5.5); lotMesh.position.set(2.0, 0, 5.5)
}
const LOT = { x: 0, z: 0, set(x, _y, z) { this.x = x; this.z = z } }
const bodyInLane = (p) => p.x >= T.x - BAY.fallLane.halfWidth && p.x <= T.x + BAY.fallLane.halfWidth && p.z >= T.z - T.radius && p.z <= T.z + BAY.fallLane.length
function layTree(t) { // t: 0 standing .. 1 down
  const a = (Math.PI / 2) * t; trunk.rotation.x = a; trunk.position.y = T.radius * 0.0 + Math.sin(a) * 0.0 + t * T.radius; trunk.position.z = 0
}

const nearTree = p => Math.hypot(p.x - stanceInfo.S.x, p.z - stanceInfo.S.z) <= 0.5
const dist2 = (p, x, z) => Math.hypot(p.x - x, p.z - z)
function intent() { const k = H.input.keys, s = H.input.stick; return (k.size > 0 && [...k].some(x => 'wasdarrowuparrowdownarrowleftarrowright'.includes(x))) || (s && Math.hypot(s.x, s.y) > 0.3) }

// ---- one fixed step: action, snap, pose ------------------------------------------------------------------------------
function afterStep(h, dt) {
  const A = h.walker.A, p = A.position
  if (!stanceInfo) return
  let phase, prog
  if (forced) { phase = forced.phase; prog = forced.p; if (forced.pos) { p.x = forced.pos[0]; p.z = forced.pos[1]; h.walker.heading = A.rotation.y = forced.heading ?? 0 } }
  else {
    if (!treeDown() && !carry) for (const e of C.setStance(action, nearTree(p))) logEv(e); else if (action.phase === 'ready' && (treeDown() || carry)) for (const e of C.setStance(action, false)) logEv(e)
    if (action.phase === 'windup' && intent()) for (const e of C.moveIntent(action)) logEv(e)
    // snap to the stance during a committed swing (windup may still be cancelled): turn to the tree and settle on the mark
    if (C.locked(action) && !noSnap) { const k = Math.min(1, dt * 7); p.x += (stanceInfo.S.x - p.x) * k; p.z += (stanceInfo.S.z - p.z) * k; const hd = h.walker.heading; h.walker.heading = hd + Math.atan2(Math.sin(0 - hd), Math.cos(0 - hd)) * Math.min(1, dt * 10); A.rotation.y = h.walker.heading }
    else if (action.phase === 'ready') { const hd = h.walker.heading; h.walker.heading = hd + Math.atan2(Math.sin(0 - hd), Math.cos(0 - hd)) * Math.min(1, dt * 6); A.rotation.y = h.walker.heading }
    phase = action.phase; prog = C.progress(action)
  }
  // pose, blended in from the animated idle by `amount`
  const showing = forced ? 1 : (action.equipped || C.locked(action)) ? (action.phase === 'ready' ? Math.min(1, action.t / C.TIMES.equip) : 1) : 0
  const bn = ['Waist', 'Spine01', 'R_Upperarm', 'R_Forearm', 'R_Hand', 'L_Upperarm', 'L_Forearm', 'L_Hand'], saved = bn.map(n => h.fig.bones[n].quaternion.clone())
  const m = rig.apply(phase === 'idle' ? 'ready' : phase, prog, new THREE.Vector3(p.x, p.y, p.z), h.walker.heading, showing)
  if (m) { last = m; if (showing < 1) bn.forEach((n, i) => h.fig.bones[n].quaternion.slerpQuaternions(saved[i], h.fig.bones[n].quaternion.clone(), showing)); h.fig.figure.updateMatrixWorld(true) }
  if (!forced) {
    const ev = C.tick(action, dt / SLOW, () => measureContact())
    for (const e of ev) { logEv(e); if (e.type === 'contact') onContact(e) }
  }
  if (fall) { fall.t += dt; const u = Math.min(1, fall.t / fall.dur), g = u * u; layTree(g); if (u >= 1) { fall = null; layTree(1); showLot(true); say('Tree down. Lot ' + ledger.lots.at(-1)?.id + ' waits at the end of the lane.') } }
  if (stop) stop.update?.()
  refresh()
}
function logEv(e) { if (['equip', 'unequip', 'press-ignored', 'move-ignored'].includes(e.type)) return; say(`swing ${e.swing || '-'}: ${e.type}${e.gap != null ? ` (gap ${(e.gap * 1000).toFixed(0)} mm, height ${e.height.toFixed(2)} m)` : ''}`) }

// ---- contact: the measured gap between the tool edge and the trunk surface -----------------------------------------------
function measureContact() {
  const E = rig.edgeWorld(), dx = E.x - T.x, dz = E.z - T.z, gap = Math.hypot(dx, dz) - T.radius
  return { gap, height: E.y, edge: [E.x, E.y, E.z] }
}
function onContact(e) {
  const inLane = bodyInLane(H.walker.A.position)
  const r = L.harvest(ledger, ACTOR, 'tree-1', 'swing-' + action.swingId + '-' + ++keyN)
  if (!r.ok) { say('The ledger refused: ' + r.why); return }
  ledger = r.state; persist(); fall = { t: 0, dur: 1.7 }
  say(`Contact once. Lot ${r.lot.id}: ${r.lot.quantity} timber. Player in fall lane: ${inLane ? 'YES (fault)' : 'no'}.`)
  window.__bay.contactLog.push({ swing: action.swingId, gap: e.gap, height: e.height, bodyInLane: inLane, lot: r.lot.id })
}
function showLot(on) { const lot = ledger.lots.find(l => l.remaining > 0); lotMesh.visible = !!lot && on && !carry; if (lot) lotMesh.position.set(LOT.x, 0, LOT.z) }

// ---- the contextual button ------------------------------------------------------------------------------------------------
function actState() {
  const p = H.walker.A.position
  if (carry) { if (dist2(p, BAY.station.x, BAY.station.z) <= BAY.station.r) return { label: 'Deposit timber', run: depositNow }; return { label: `Carrying ${carry.remaining} timber — walk to the plan`, off: true } }
  const lot = ledger.lots.find(l => l.remaining > 0)
  if (lot && !fall && dist2(p, LOT.x, LOT.z) <= 1.5) return { label: 'Collect timber', run: collectNow }
  if (!ledger.trees['tree-1'].harvested && !fall) {
    if (!ledger.trees['tree-1'].cultivated) return { label: 'Tend the tree (fixture)', run: tendNow }
    if (nearTree(p)) return action.phase === 'ready' ? { label: 'Swing', run: swingNow } : { label: 'Swing', off: true }
    return { label: 'Walk to the mark', off: true }
  }
  return { label: 'House ' + ledger.project.deposited + '/' + ledger.project.bill.timber, off: true }
}
function tendNow() { const r = L.cultivate(ledger, ACTOR, 'tree-1', { moveId: 'move-show-up', eaId: 'ea-fixture', barId: 'bar-fixture' }, 'tend-' + ++keyN); if (r.ok) { ledger = r.state; persist(); say('Fixture: an aligned action is certified (noncanon). One swing earned.') } else say(r.why) }
function swingNow() { for (const e of C.press(action)) logEv(e) }
function collectNow() { const lot = ledger.lots.find(l => l.remaining > 0); carry = lot; lotMesh.visible = false; say('Collected ' + lot.remaining + ' timber.') }
function depositNow() { const need = ledger.project.bill.timber - ledger.project.deposited, q = Math.min(carry.remaining, need), r = L.deposit(ledger, ACTOR, carry.id, q, 'dep-' + ++keyN); if (r.ok) { ledger = r.state; persist(); carry = null; say(`Deposited ${q} timber. Audit: ${L.audit(ledger).length === 0 ? 'sound' : 'BROKEN'}.`) } else say(r.why) }
function refresh() {
  const a = actState(), b = $('act'); b.textContent = a.label; b.disabled = !!a.off; b.onclick = a.run || null
  $('where').textContent = `${action.phase} · swings ${action.swingId} · hits ${action.contacts} · misses ${action.misses} · cancels ${action.cancels}`
}
addEventListener('keydown', e => { if (e.key === 'e' || e.key === 'Enter') $('act').click() })

// ---- start ---------------------------------------------------------------------------------------------------------------
const env = makeEnv({ afterStep, lockMove: () => (forced ? true : C.locked(action)), onBuild, treeDown })
H = await startHarness({ env, mount: $('stage'), ui: { base: $('stickBase'), knob: $('stickKnob'), jump: $('jump'), camMode: $('camMode'), hud: null }, character: Q.get('char') || 'tripo-warrior' })
THREE = H.THREE; rig = makeRig(THREE, H.fig, H.walker.A)
// place the stance from the measured contact pose: the mark that puts the edge on the trunk surface
const R0 = rig.contactReach(), S = { x: T.x + R0.right, z: T.z - C.stanceDistance({ edgeForward: R0.forward, trunkRadius: T.radius }) }
stanceInfo = { S, reach: R0, distance: Math.hypot(T.x - S.x, T.z - S.z) }
const mark = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 36), new THREE.MeshBasicMaterial({ color: 0x2f6f6a, transparent: true, opacity: 0.9, depthWrite: false })); mark.rotation.x = -Math.PI / 2; mark.position.set(S.x, 0.025, S.z); mark.name = 'stance mark'; H.scene.add(mark)
if (treeDown()) { layTree(1); showLot(true) } else layTree(0)
const c = H.provenance.character; $('who').textContent = `${c.label} · sha256 ${c.sha256.slice(0, 10)}… · axe: primitive candidate`
refresh()

window.__bay = { H, rig, action, BAY, AXE, stanceInfo, contactLog: [], receipts, get ledger() { return ledger }, treeDown, keys: C,
  press: swingNow, tend: tendNow, collect: collectNow, deposit: depositNow, act: actState,
  hold(phase, p, pos, heading) { forced = phase ? { phase, p, pos, heading } : null }, noSnap(v) { noSnap = v }, get lastPose() { return last }, measureContact,
  resetWorld() { ledger = L.newWorld({ intention: 'A hall where friends can rest after the long walk' }); persist(); carry = null; fall = null; layTree(0); lotMesh.visible = false; Object.assign(action, C.createAction()) },
  where() { const p = H.walker.A.position; return { x: p.x, z: p.z, heading: H.walker.heading } },
  reload() { ledger = L.load(localStorage.getItem(KEY)); return ledger },
  camera(name) { // registered camera stops (metres): the page draws from them and never from a free guess
    if (!name) { H.state.shotCam = null; stop = null; return }
    const cam = new THREE.PerspectiveCamera(name === 'map' ? 45 : 50, innerWidth / innerHeight, 0.05, 200), tgt = new THREE.Vector3(), pos = new THREE.Vector3()
    const hand = n => rig.wp(H.fig.bones[n])
    const set = () => { if (name === 'map') { pos.set(0.0, 21, 1.2); tgt.set(0, 0, 2.6) } else if (name === 'side') { pos.set(S.x + 3.4, 1.35, S.z + 0.15); tgt.set(S.x, 1.15, S.z + 0.15) } else if (name === 'three-quarter') { pos.set(S.x + 2.2, 1.7, S.z - 2.0); tgt.set(S.x, 1.1, S.z + 0.5) }
      else if (name === 'back') { pos.set(S.x, 1.7, S.z - 3.2); tgt.set(S.x, 1.1, S.z + 1) } else if (name === 'grip-right') { const h = hand('R_Hand'); pos.set(h.x + 0.5, h.y + 0.1, h.z + 0.55); tgt.copy(h) } else if (name === 'grip-left') { const h = hand('L_Hand'); pos.set(h.x - 0.55, h.y + 0.12, h.z + 0.5); tgt.copy(h) }
      else if (name === 'contact') { const E = rig.edgeWorld(); pos.set(E.x + 1.1, E.y + 0.25, E.z - 0.55); tgt.copy(E) } else if (name === 'fall') { pos.set(5.5, 3.2, 0.2); tgt.set(0, 1.2, 5.2) }
      cam.position.copy(pos); cam.lookAt(tgt); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix() }
    set(); H.state.shotCam = cam; stop = { name, update: set }
  } }
document.body.dataset.bay = '1'
