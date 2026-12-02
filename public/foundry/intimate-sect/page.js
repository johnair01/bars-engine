// Intimate Sect courtyards: the greybox page (the fresh-agent test of the Environment Art Bible v1.0).
// A copy of bare-mountain/page.js with the scenery pass, the character row and the statues taken out: this round stops at a
// walked greybox (Map Before Scene, step 4). nav.js and greybox.js are Bare Mountain's, imported and never edited.
//
// URL: ?cam=CAM-03 opens on a camera stop; ?walk=1 starts walking; ?clean=1 hides the controls (pictures); ?marks=0 hides zone names.
// window.__bm drives it from outside, under the same name as Bare Mountain so the Foundry tools work on either place.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { manifest, CHAR_BASE, loadGLB, stand, bakeShared } from '../core.js';
import { MOVE, vertical, motion, cameraRig } from '/sect/heaven/move.js';
import { world, grid, waypoints } from '../bare-mountain/nav.js';
import { buildGreybox } from '../bare-mountain/greybox.js';
import { dress, veinStone, seatBlock, teacup } from './dress.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
if (Q.get('clean')) document.body.classList.add('clean');
const map = await (await fetch('/foundry/intimate-sect/map.json')).json();
const W = world(map), M = W.M;
const GREY = Q.get('grey') === '1'; // the dressed scene is the default (Bible v1.1 dressing round 1); ?grey=1 shows the bare map
const SHOW_LABELS = (GREY && Q.get('marks') !== '0' && !Q.get('clean')) || Q.get('marks') === '1'; // zone names are a map aid; look pictures carry none
const SPEED = { walk: M.walk_mps, run: M.run_mps, stair: M.stair_mps, stairRun: MOVE.stairRun };

// ---- scene, light, the greybox ------------------------------------------------------------------------------------
const R = new THREE.WebGLRenderer({ antialias: true }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(innerWidth, innerHeight);
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.outputColorSpace = THREE.SRGBColorSpace; $('stage').appendChild(R.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xc9d4d8); scene.fog = new THREE.Fog(0xc9d4d8, 90, 220);
const hemi = new THREE.HemisphereLight(0xeef2f4, 0x8a7a62, 1.6), amb = new THREE.AmbientLight(0xffffff, 0.5); scene.add(hemi, amb);
const sun = new THREE.DirectionalLight(0xfff3df, 2.2); sun.position.set(-30, 60, 25); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 160 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; scene.add(sun);
// a solid with draw false is collision only (Bible v1.1: the fall guard over the kerb); the walker still reads it through W
const { root: grey, labels } = buildGreybox({ ...map, solids: map.solids.filter(s => s.draw !== false) }, W.groundAt); scene.add(grey);
if (!GREY) dress(map, W.groundAt, grey, scene, { hemi, ambient: amb, sun, renderer: R });

const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
const plan = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 300); let active = cam;
const orbit = new OrbitControls(cam, R.domElement); orbit.enableDamping = true;
function fitPlan() {
  const B = map.bounds, a = innerWidth / innerHeight, w = (B.x1 - B.x0) / 2 + 2, h = (B.z1 - B.z0) / 2 + 2, s = Math.max(w / a, h);
  Object.assign(plan, { left: -s * a, right: s * a, top: s, bottom: -s }); plan.position.set(0, 120, 0); plan.up.set(0, 0, -1); plan.lookAt(0, 0, 0); plan.updateProjectionMatrix();
}
addEventListener('resize', () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); fitPlan(); });
fitPlan();

// ---- camera stops from map.cameras ----------------------------------------------------------------------------------
const state = { mode: 'view', camId: null, errors: [] };
function setCam(id) {
  const c = map.cameras.find(k => k.id === id); if (!c) return;
  state.camId = id; if (state.mode === 'walk') setMode('view');
  if (c.ortho) { active = plan; orbit.enabled = false; }
  else { active = cam; orbit.enabled = true; orbit.minDistance = 0.5; orbit.maxDistance = 300; cam.fov = c.fov; cam.updateProjectionMatrix(); cam.position.fromArray(c.position); orbit.target.fromArray(c.target); cam.lookAt(orbit.target); orbit.update(); }
  [...$('cams').children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cam === id)));
  $('where').textContent = `${c.id}: ${c.purpose}`;
}
for (const c of map.cameras) { const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.dataset.cam = c.id; b.textContent = c.ortho ? 'Plan' : c.id.replace('CAM-0', 'Cam '); b.onclick = () => setCam(c.id); $('cams').appendChild(b); }

// ---- the walker ---------------------------------------------------------------------------------------------------
const input = { keys: new Set(), stick: null, jump: false }; touchControls(input, $('stickBase'), $('stickKnob'), $('jump'));
addEventListener('keydown', e => { const k = e.key.toLowerCase(); input.keys.add(k); if (k === ' ') { input.jump = true; e.preventDefault(); } if (k.startsWith('arrow')) e.preventDefault(); });
addEventListener('keyup', e => input.keys.delete(e.key.toLowerCase()));

// Bare Mountain's phone fix (bars-engine #1128), carried here: the Jump button acts on pointerdown, so it works while a finger holds the
// stick, and a new touch on the stick always takes it over.
function touchControls(inp, base, knob, jumpBtn) {
  const R = 46; let id = null, cx = 0, cy = 0;
  const release = () => { id = null; inp.stick = null; knob.style.transform = ''; };
  const set = e => { let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy); if (L > R) { dx *= R / L; dy *= R / L; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`; const k = Math.min(1, Math.hypot(dx, dy) / R), dead = k < 0.18 ? 0 : k;
    inp.stick = dead ? { x: dx / R, y: -dy / R } : { x: 0, y: 0 }; };
  base.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); id = e.pointerId; try { base.setPointerCapture(id); } catch (_) { /* a synthetic pointer has no capture */ }
    const b = base.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; set(e); });
  base.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) base.addEventListener(t, e => { if (e.pointerId === id) release(); });
  const forget = () => { release(); inp.keys.clear(); }; addEventListener('blur', forget); document.addEventListener('visibilitychange', () => { if (document.hidden) forget(); });
  jumpBtn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); inp.jump = true; });
  jumpBtn.addEventListener('click', e => { if (e.detail === 0) inp.jump = true; });
  for (const el of [base, jumpBtn, $('mode')]) el.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault());
}
let walker = null, rig = null;
const WALKER = Q.get('char') || 'tripo-warrior';
async function makeWalker() {
  const man = (await manifest()).characters.find(c => c.key === WALKER), { gltf } = await loadGLB(CHAR_BASE + man.file);
  const fig = stand(gltf, M.figure_height_m, man.yaw || 0), clips = Object.fromEntries(gltf.animations.map(a => [a.name, a]));
  if (man.adapter) (await bakeShared(fig, man.adapter, ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'])).clips.forEach(c => clips[c.name] = c);
  const mixer = new THREE.AnimationMixer(fig.figure), act = {};
  for (const [k, n] of [['idle', 'Idle_Loop'], ['walk', 'Walk_Loop'], ['run', 'Jog_Fwd_Loop']]) if (clips[n]) { act[k] = mixer.clipAction(clips[n]); act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  const sp = map.anchors.find(a => a.kind === 'spawn');
  walker = { key: WALKER, label: man.label, A: fig.holder, mixer, act, w: { idle: 1, walk: 0, run: 0 }, heading: Math.PI - sp.facing_deg * Math.PI / 180, speed: 0, falls: [], blocked: 0 };
  walker.A.position.set(sp.x, W.groundAt(sp.x, sp.z), sp.z); walker.A.rotation.y = walker.heading; scene.add(walker.A);
  rig = cameraRig(cam, orbit, { boxes: [W.camBoxes], groundAt: W.groundAt }); rig.free = true;
}

// one step of the walker: dir is a world direction {x, z} (length 0 to 1), from the keys, the stick or the autopilot
function step(dt, dir, running) {
  const w = walker, P = w.A.position, m = motion(w.A), s = W.surface(P.x, P.z).s, onStair = !m.air && s && s.role === 'stair';
  const mag = Math.min(1, Math.hypot(dir.x, dir.z)), cap = onStair ? (running ? SPEED.stairRun : SPEED.stair) : (running ? SPEED.run : SPEED.walk);
  const want = mag < 0.05 ? 0 : cap * (running ? 1 : Math.max(mag, 0.6));
  w.speed += (want - w.speed) * Math.min(1, dt * (want > w.speed ? MOVE.accel : MOVE.decel));
  if (mag >= 0.05) {
    const ux = dir.x / mag, uz = dir.z / mag, k = w.speed * dt;
    const ok = (x, z) => W.fits(x, z, P.y) && W.groundAt(x, z) - P.y <= W.UP;
    const nx = P.x + ux * k, nz = P.z + uz * k;
    if (ok(nx, nz)) { P.x = nx; P.z = nz; } else if (ok(nx, P.z)) { P.x = nx; w.blocked += dt; } else if (ok(P.x, nz)) { P.z = nz; w.blocked += dt; } else w.blocked += dt;
    const h = Math.atan2(ux, uz); let d = h - w.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); w.heading += d * Math.min(1, dt * 12);
  }
  const wasAir = m.air, jumped = input.jump;
  vertical(w.A, input, dt, W.groundAt(P.x, P.z));
  if (!wasAir && m.air && !jumped) w.falling = { from: P.y, at: [P.x, P.z] };
  if (wasAir && !m.air && w.falling) { const drop = w.falling.from - P.y; if (drop > W.DOWN) w.falls.push({ drop: +drop.toFixed(2), at: w.falling.at.map(v => +v.toFixed(2)) }); w.falling = null; }
  w.A.rotation.y = w.heading;
  const moving = w.speed > 0.15, run = moving && running && !onStair, tw = { idle: moving ? 0 : 1, walk: moving && !run ? 1 : 0, run: run ? 1 : 0 };
  for (const k in tw) if (w.act[k]) { w.w[k] += (tw[k] - w.w[k]) * Math.min(1, dt * 8); w.act[k].setEffectiveWeight(w.w[k]); }
  if (w.act.walk) w.act.walk.timeScale = Math.max(0.3, w.speed / SPEED.walk); if (w.act.run) w.act.run.timeScale = Math.max(0.3, w.speed / SPEED.run);
  w.mixer.update(dt);
  return { onStair, air: m.air };
}

// the player's direction this frame: keys or stick, turned by the camera's bearing
function playerDir() {
  let sx = (input.keys.has('d') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('a') || input.keys.has('arrowleft') ? 1 : 0);
  let sy = (input.keys.has('w') || input.keys.has('arrowup') ? 1 : 0) - (input.keys.has('s') || input.keys.has('arrowdown') ? 1 : 0);
  if (input.stick) { sx += input.stick.x; sy += input.stick.y; }
  const L = Math.hypot(sx, sy); if (L > 1) { sx /= L; sy /= L; }
  const a = Math.atan2(cam.position.x - orbit.target.x, cam.position.z - orbit.target.z), fx = -Math.sin(a), fz = -Math.cos(a);
  return { dir: { x: fx * sy - fz * sx, z: fz * sy + fx * sx }, running: input.keys.has('shift') || Math.hypot(sx, sy) > 0.85 };
}
const zoneAt = (x, z, y) => { const lv = Object.fromEntries(map.levels.map(l => [l.id, l.y])); let best = null;
  for (const q of map.zones) { const [x0, z0, x1, z1] = q.bounds; if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && Math.abs((lv[q.level] ?? 0) - y) < 3.5 && (!best || q.level > best.level)) best = q; } return best ? best.name : 'Between zones'; };

function setMode(m) {
  state.mode = m; document.body.dataset.mode = m; $('mode').textContent = m === 'walk' ? 'Look' : 'Walk';
  if (m === 'walk') { active = cam; orbit.enabled = true; cam.fov = 55; cam.updateProjectionMatrix(); orbit.minDistance = 1.2; orbit.maxDistance = 14; rig.free = false; rig.yaw = walker.heading + Math.PI; rig.pitch = 0.32; rig.pivotY = null; rig.arm = rig.dist; }
  else if (rig) rig.free = true;
}
$('mode').onclick = () => { if (!walker) return; setMode(state.mode === 'walk' ? 'view' : 'walk'); if (state.mode === 'view') setCam(state.camId || 'CAM-01'); };

// ---- the autopilot: walks the walker along waypoints with the same step the player uses, and records what happened ----
const drive = { legs: null };
async function walkRoute(legs, { dt = 1 / 60, running = false, chunk = 600, giveUp = 8 } = {}) {
  const P = walker.A.position, out = []; const sp = legs[0].points[0]; P.set(sp.x, W.groundAt(sp.x, sp.z), sp.z); motion(walker.A).air = false;
  for (const leg of legs) {
    const rec = { from: leg.from, to: leg.to, seconds: 0, metres: 0, stairSeconds: 0, airSeconds: 0, stuck: [], maxDev: 0, falls0: walker.falls.length };
    let i = 1, still = 0, last = P.clone(), n = 0;
    while (i < leg.points.length) {
      const t = leg.points[i], dx = t.x - P.x, dz = t.z - P.z, d = Math.hypot(dx, dz);
      if (d < (i === leg.points.length - 1 ? 0.25 : 0.45)) { i++; continue; }
      const r = step(dt, { x: dx / d, z: dz / d }, running); rec.seconds += dt; if (r.onStair) rec.stairSeconds += dt; if (r.air) rec.airSeconds += dt;
      const mv = Math.hypot(P.x - last.x, P.z - last.z); rec.metres += mv; last.copy(P);
      still = mv < 0.002 ? still + dt : 0;
      if (still > giveUp) { rec.stuck.push({ at: [+P.x.toFixed(2), +P.z.toFixed(2), +P.y.toFixed(2)], toward: t }); P.set(t.x, W.groundAt(t.x, t.z), t.z); still = 0; i++; }
      if (++n % chunk === 0) await new Promise(r => setTimeout(r, 0));
    }
    const a = map.anchors.find(q => q.id === leg.to), miss = a ? Math.hypot(P.x - a.x, P.z - a.z) : null;
    Object.assign(rec, { seconds: +rec.seconds.toFixed(2), metres: +rec.metres.toFixed(2), stairSeconds: +rec.stairSeconds.toFixed(2), airSeconds: +rec.airSeconds.toFixed(2),
      arrived: a ? miss <= a.radius_m : null, missBy_m: miss == null ? null : +miss.toFixed(2), endY: +P.y.toFixed(3), falls: walker.falls.slice(rec.falls0) }); delete rec.falls0; delete rec.maxDev;
    out.push(rec);
  }
  step(dt, { x: 0, z: 0 }, false);
  return out;
}
// a path from here to an anchor through nav.js's grid (the same search validate.mjs ran), for legs route.json does not hold
let G = null;
function legTo(fromId, toId, { avoidStairs = false } = {}) {
  G = G || grid(W); const a = map.anchors.find(q => q.id === fromId), b = map.anchors.find(q => q.id === toId);
  const s = G.search(G.at(a.x, a.z), avoidStairs), path = G.pathTo(s.prev, G.at(b.x, b.z));
  return { from: fromId, to: toId, points: path.length > 1 ? waypoints(G, path) : [], metres: +s.dist[G.at(b.x, b.z)].toFixed(2) };
}

// stone figures veined with gold (Bible v1.1, the sect's look). Round 3 reads 1E.1D's people: most of them SIT, in groups (three at
// the foreground tea table, a meditator in the shrine arch, people at the pavilion's rail), and two spar on the ring.
// They are decor, as at Bare Mountain (page.js makeStatues): no solid, so the walk and the camera stops are unchanged. A seated
// figure brings its own seat block (dress.js seatBlock), decor as the figure is.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _pq = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
function aim(bone, child, dir) { // turn a bone so its bone-to-child line points along a world direction, whatever the rig's local axes
  if (!bone || !child) return; bone.updateWorldMatrix(true, true); bone.getWorldPosition(_a); child.getWorldPosition(_b);
  const q = new THREE.Quaternion().setFromUnitVectors(_b.sub(_a).normalize(), dir.clone().normalize()); bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.premultiply(_pq.clone().invert().multiply(q).multiply(_pq)); bone.updateWorldMatrix(false, true);
}
function pose(fig, how) { // how: 'chair' (on a seat block, hands toward the table), 'lotus' (cross-legged, hands on the knees), 'stand' (arms down from the A-pose) or 'rail' (forearms out on a rail)
  const B = fig.bones, ry = fig.holder.rotation.y, F = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)), Lf = new THREE.Vector3().crossVectors(UP, F), D = UP.clone().negate();
  const v = (...t) => t.reduce((s, [k, w]) => s.addScaledVector(k, w), new THREE.Vector3());
  // round 7b (the Player daemon: 1E.1D's drinkers lean in to the table): a seated drinker's spine leans a little toward the table
  if (how === 'hold' || how === 'sip') aim(B.Spine01, B.NeckTwist01 || B.Head, v([UP, 1], [F, 0.32]));
  for (const [s, side] of [['L', 1], ['R', -1]]) {
    if (how === 'chair' || how === 'hold' || how === 'sip') { aim(B[s + '_Thigh'], B[s + '_Calf'], v([F, 1], [Lf, side * 0.08], [D, 0.12])); aim(B[s + '_Calf'], B[s + '_Foot'], v([D, 1], [F, 0.18]));
      if (how === 'sip' && s === 'R') { aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 1], [F, 0.6], [Lf, side * 0.1])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([UP, 1], [F, 0.12], [Lf, -side * 0.75])); } // the cup raised to the lips (round 7b: the Player daemon saw it held at the chest)
      else aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 0.85], [F, 0.45], [Lf, side * 0.12])), aim(B[s + '_Forearm'], B[s + '_Hand'], v([F, 1], [UP, 0.3], [Lf, -side * 0.3])); }
    else if (how === 'stand' || how === 'rail' || how === 'talk' || how === 'standsip') { aim(B[s + '_Thigh'], B[s + '_Calf'], v([D, 1], [Lf, side * 0.06])); aim(B[s + '_Calf'], B[s + '_Foot'], v([D, 1]));
      if (how === 'talk' && s === 'R') { aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 0.55], [F, 0.75], [Lf, side * 0.35])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([UP, 0.75], [F, 0.8], [Lf, side * 0.25])); } // an open hand raised as she speaks, big enough to read from the courts
      else if (how === 'standsip' && s === 'R') { aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 1], [F, 0.35], [Lf, side * 0.15])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([UP, 0.7], [F, 0.7], [Lf, -side * 0.5])); } // a cup held at the chest
      else if (how !== 'rail') { aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 1], [Lf, side * 0.12], [F, 0.08])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([D, 0.6], [F, 0.7], [Lf, -side * 0.25])); }
      else { aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 0.75], [F, 0.6], [Lf, side * 0.15])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([F, 1], [Lf, -side * 0.35])); } }
    else { aim(B[s + '_Thigh'], B[s + '_Calf'], v([F, 0.7], [Lf, side * 0.7], [D, 0.12])); aim(B[s + '_Calf'], B[s + '_Foot'], v([Lf, -side * 1], [F, 0.3]));
      aim(B[s + '_Upperarm'], B[s + '_Forearm'], v([D, 1], [F, 0.25], [Lf, side * 0.2])); aim(B[s + '_Forearm'], B[s + '_Hand'], v([F, 0.8], [Lf, side * 0.45], [D, 0.35])); }
  }
}
function sparArcs(a, b) { // thin gold ribbons swept around the sparring pair, the motion trails 1E.1D paints round its kicks (decor, no solid)
  if (!a || !b) return; const mat = new THREE.MeshBasicMaterial({ color: 0xf3c873, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  for (const [o, r, y, arc, rx, ry, rz] of [[a, 1.1, 1.15, 2.2, 1.2, 0.4, 0.2], [a, 0.8, 0.7, 1.6, 1.5, -0.6, 0.5], [b, 1.0, 1.3, 1.9, 1.1, 2.6, -0.3], [b, 0.7, 0.9, 1.4, 1.7, 3.4, 0.4]]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.065, 5, 40, arc), mat); m.position.set(o.x, W.groundAt(o.x, o.z) + y, o.z); m.rotation.set(rx, ry, rz); scene.add(m);
  }
}
async function makeStatues() {
  // Round 6 (his A on efx-sect-dressed-look-4, "Clothed living people next"): the sect's people are living and clothed, as 1E.1D
  // paints them: cream and rose-maroon tunics with gold trim, sashes, dark and pale hair, warm skin. Three Tripo cultivators
  // (his 11-30 ruling: Tripo makes characters), rigged by Tripo on the warrior's skeleton, so pose() bends them as it bent the
  // stone figures. Only the sparring pair keep the warriors, for the warrior's kick clip. Decor, no solid: the walk is unchanged.
  const all = (await manifest()).characters, kinds = {}, PEOPLE = ['sect-man-a', 'sect-woman-b', 'sect-woman-c'];
  await Promise.all(['tripo-warrior', 'tripo-female', ...PEOPLE].map(async key => { const man = all.find(c => c.key === key); if (!man) return; const { gltf } = await loadGLB(CHAR_BASE + man.file); kinds[key] = { man, gltf, clip: gltf.animations.find(c => /^idle/i.test(c.name)) || gltf.animations[0] }; })); // fetched side by side
  const A = id => map.anchors.find(a => a.id === id), H = { 'tripo-female': 0.95, 'sect-man-a': 1.0, 'sect-woman-b': 0.95, 'sect-woman-c': 0.94 };
  const who = i => PEOPLE[i % PEOPLE.length];
  const STAND = ['stand', 'rail', 'talk', 'standsip'], SEAT = ['chair', 'hold', 'sip'];
  const _h = new THREE.Vector3(), _m = new THREE.Vector3(), _e = new THREE.Vector3();
  const palm = (fig, s) => { fig.bones[s + '_Hand'].getWorldPosition(_h); (fig.bones[s + '_Mid1'] || fig.bones[s + '_Hand']).getWorldPosition(_m); return _h.clone().lerp(_m, 0.7); };
  const cup = (fig, at) => { const c = teacup(1.15); c.position.copy(at); c.position.y -= 0.03; scene.add(c); return c; }; // decor in world space: a posed figure never moves again
  // round 7 (the Player daemon on look-5: hands never touch the rail): a forearm laid on the rail's top, the figure slid along its
  // facing until the wrists rest over the rail's line. rail = { y: the top, axis: 'x' or 'z', v: the rail line's coordinate on that axis, n: the facing }
  const lean = (fig, rail) => {
    const B = fig.bones, F = rail.n; fig.holder.updateMatrixWorld(true);
    for (const s of ['L', 'R']) { B[s + '_Forearm'].getWorldPosition(_e); B[s + '_Hand'].getWorldPosition(_h); const L = _e.distanceTo(_h), dy = Math.max(-L * 0.95, Math.min(L * 0.3, rail.y + 0.05 - _e.y));
      const side = s === 'L' ? 1 : -1, Lf = new THREE.Vector3().crossVectors(UP, F); aim(B[s + '_Forearm'], B[s + '_Hand'], F.clone().multiplyScalar(Math.sqrt(L * L - dy * dy)).addScaledVector(Lf, side * 0.08).add(new THREE.Vector3(0, dy, 0))); }
    fig.holder.updateMatrixWorld(true); const w = palm(fig, 'L').add(palm(fig, 'R')).multiplyScalar(0.5), ahead = (rail.v - w[rail.axis]) / (F[rail.axis] || 1);
    fig.holder.position.addScaledVector(F, ahead + 0.02); fig.holder.updateMatrixWorld(true);
  };
  const place = (key, x, z, deg, how, i, h = 0.42, at = null, y = null, yaw = null, rail = null) => {
    const K = kinds[key] || kinds['tripo-warrior'], fig = stand(K.gltf, M.figure_height_m * (H[key] || 1), yaw ?? (K.man.yaw || 0));
    if (K.clip && !how) { const mx = new THREE.AnimationMixer(fig.figure), act = mx.clipAction(K.clip); act.play(); mx.setTime(K.clip.duration * (at ?? (0.15 + 0.7 * ((i * 0.37) % 1)))); }
    // a seated figure starts from the rest pose (the warrior's clip frames lean back and kick), then pose() bends it
    const gy = y ?? W.groundAt(x, z), ry = Math.PI - deg * Math.PI / 180; fig.holder.rotation.y = ry; fig.holder.position.set(x, gy, z); scene.add(fig.holder);
    (state.placed = state.placed || []).push({ key, deg, how: how || 'clip', fig });
    if (!how) return fig;
    pose(fig, how); fig.holder.updateMatrixWorld(true);
    if (STAND.includes(how)) { const f = new THREE.Vector3(); (fig.bones.L_Foot || fig.bones.Hip).getWorldPosition(f); fig.holder.position.y += gy + 0.07 - f.y; fig.holder.updateMatrixWorld(true); // straightened legs reach lower than the A-pose's
      if (how === 'rail' && rail) lean(fig, { ...rail, n: new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)) });
      if (how === 'standsip') cup(fig, palm(fig, 'R'));
      return fig; }
    const hip = new THREE.Vector3(); (fig.bones.L_Thigh || fig.bones.Hip).getWorldPosition(hip);
    const seated = SEAT.includes(how), seatTop = gy + (seated ? h : 0.1), F = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    fig.holder.position.y += seatTop + 0.07 - hip.y; fig.holder.position.x += x - hip.x - F.x * 0.12; fig.holder.position.z += z - hip.z - F.z * 0.12;
    if (seated) scene.add(seatBlock(x - F.x * 0.05, gy, z - F.z * 0.05, ry, h));
    fig.holder.updateMatrixWorld(true);
    if (how === 'sip') cup(fig, palm(fig, 'R')); else if (how === 'hold') cup(fig, palm(fig, 'L').add(palm(fig, 'R')).multiplyScalar(0.5)); // 1E.1D's drinkers hold their cups
    return fig;
  };
  let i = 0;
  // the sparring pair on the ring, standing in the warriors' kick clip
  // the sparring pair: two of the sect's people play the warriors' clips (Tripo names the bones alike, so a clip binds by name)
  // each clip turns the Hip in its own file's frame, so the turn that faces the figure forward is measured per clip (eyes against neck)
  for (const [id, key, from, yaw] of [['A-spar-a', 'sect-man-a', 'tripo-warrior', 180], ['A-spar-b', 'sect-woman-c', 'tripo-female', 270]]) { const a = A(id); if (!a) continue;
    const clip = kinds[from] && kinds[from].clip; if (kinds[key]) kinds[key].clip = clip;
    place(key, a.x, a.z, a.facing_deg, clip ? null : 'stand', i++, 0.42, id === 'A-spar-a' ? 0.668 : null, null, clip ? yaw : null); if (kinds[key]) kinds[key].clip = null; } // the female warrior's file holds no clip, so his partner stands square to him // the man caught mid-kick
  sparArcs(A('A-spar-a'), A('A-spar-b'));
  { const a = A('A-study-1'); if (a) place('sect-woman-b', a.x, a.z - 0.15, a.facing_deg, 'chair', i++); } // the reader seated at the study table
  // the tea tables: the map's seat on the east side, and two more around each table (north and west), turned to each other
  let t0 = 0;
  for (const t of map.solids.filter(s => /^tea-table/.test(s.id))) {
    const cx = (t.x0 + t.x1) / 2, cz = (t.z0 + t.z1) / 2, r = (t.x1 - t.x0) / 2 + 0.45; // round 7: drawn in 0.15 m, knees under the top, as 1E.1D's drinkers sit close
    // the first table sits in the arrival view; its east seat stood in the middle of that view, over the ring, so its third
    // person sits south-east instead, at the frame's edge with her back half turned, as 1E.1D's foreground woman sits
    // round 7 (his A on look-5, "dress on"): 1E.1D packs its tables, so the other two take a fourth seat on the south side; the
    // first keeps its south side open (its west seat turns to north-west, into V-1D's left edge as 1E.1D's pale-haired woman sits), where the camera among the tea drinkers (CAM-10, his note) sits as the newcomer would
    const seats = t0 === 0 ? [[r * 0.72, r * 0.72, 315, 'hold'], [0, -r, 180, 'sip'], [-r * 0.72, -r * 0.72, 135, 'hold']] : [[r, 0, 270, 'sip'], [0, -r, 180, 'hold'], [-r, 0, 90, 'sip'], [0, r, 0, 'hold']];
    seats.forEach(([dx, dz, deg, how], k) => place(who(t0 + k + (t0 === 0 ? 1 : 0)), cx + dx, cz + dz, deg, how, i++)); t0++;
  }
  // round 7b (the Player daemon: the middle floor reads empty beside 1E.1D): two stand at the top of the west steps, watching the ring
  { const a = A('A-tea-watch'); if (a) { place('sect-woman-c', a.x - 0.2, a.z - 0.45, 100, 'stand', i++); place('sect-man-a', a.x + 0.1, a.z + 0.45, 80, 'standsip', i++); } }
  // the shrine: one meditating in the arch before the altar, two seated to the sides
  for (const [id, key] of [['A-shrine-1', 'sect-woman-c'], ['A-shrine-2', 'sect-man-a'], ['A-shrine-3', 'sect-woman-b']]) { const a = A(id); if (a) place(key, a.x, a.z, a.facing_deg, 'lotus', i++); }
  const pv = map.solids.filter(s => s.id.startsWith('pav-post')), pcx = pv.length ? (Math.min(...pv.map(s => s.x0)) + Math.max(...pv.map(s => s.x1))) / 2 : 3.4;
  // the pavilion: 1E.1D's people sit at its front rail looking down on the ring; two sit at the south rail, one stands at its east end
  const rail = map.solids.find(s => s.id === 'pav-post-3'), rz = rail ? rail.z0 - 0.75 : -5.9;
  // the pavilion's guard hides anyone seated behind it from the courts, so its four people stand at the front rail, as
  // 1E.1D's people lean over it, two and two turned to each other
  const fr = { y: 3.71, axis: 'z', v: -4.66 }; // the front rail's top, measured (round 7): the timber rail over the arcade kerb
  [[-2.3, 'sect-woman-c', 172], [-1.0, 'sect-man-a', 188], [0.9, 'sect-woman-b', 175], [2.2, 'sect-man-a', 185]].forEach(([dx, key, deg]) => place(key, pcx + dx, rz + 0.2, deg, 'rail', i++, 0.42, null, null, null, fr));
  // the balconies (map 1.4.0; his look-4 named them empty): two talk on the shrine balcony, one leans on the east hall's rail
  const top = id => { const s = map.solids.find(q => q.id === id); return s ? s.y1 : null; };
  const sb = top('U-shrine-bal'), hb = top('U-hall-bal'), gb = top('U-gallery-bal');
  if (sb != null) { place('sect-woman-b', -9.3, -8.95, 125, 'talk', i++, 0.42, null, sb); place('sect-man-a', -8.4, -8.85, 235, 'standsip', i++, 0.42, null, sb); }
  if (hb != null) place('sect-woman-c', 9.25, -10.4, 270, 'rail', i++, 0.42, null, hb, null, { y: hb + 1.0, axis: 'x', v: 8.87 });
  if (gb != null) place('sect-man-a', -5.8, -4.85, 180, 'rail', i++, 0.42, null, gb, null, { y: gb + 1.0, axis: 'z', v: -4.47 });
  state.people = i;
}

// ---- the loop -----------------------------------------------------------------------------------------------------
const clock = new THREE.Clock(); let frames = 0, owed = 0;
R.setAnimationLoop(() => {
  const rawDt = clock.getDelta(), dt = Math.min(rawDt, 1 / 20); frames++;
  if (walker && state.mode === 'walk') {
    // fixed 1/60 s steps of real time (#1128), so a slow phone does not slow the figure
    owed = Math.min(owed + rawDt, 0.25); const { dir, running } = playerDir();
    while (owed >= 1 / 60) { step(1 / 60, dir, running); owed -= 1 / 60; }
    rig.update({ position: walker.A.position, rotation: { y: walker.heading + Math.PI }, userData: walker.A.userData }, dt, walker.speed);
    const P = walker.A.position; $('where').textContent = `${zoneAt(P.x, P.z, P.y)} · ${P.y.toFixed(1)} m`;
  } else { if (walker) walker.mixer.update(dt); if (active === cam) orbit.update(); }
  for (const l of labels) l.visible = SHOW_LABELS && (active === plan || l.position.distanceTo(cam.position) > 12); // a label close to the lens hides
  R.render(scene, active);
});
const fps = ms => new Promise(res => { const f0 = frames, t0 = performance.now(); setTimeout(() => res(+((frames - f0) * 1000 / (performance.now() - t0)).toFixed(1)), ms); });

window.__bm = { map, W, scene, cam, orbit, state, input, setCam, setMode, walkRoute, legTo, fps, step,
  get walker() { return walker; }, get rig() { return rig; }, motion, teleport: (x, z, heading) => { const P = walker.A.position; P.set(x, W.groundAt(x, z), z); motion(walker.A).air = false; if (heading != null) walker.heading = walker.A.rotation.y = heading; },
  renderer: R };

setCam(Q.get('cam') || 'CAM-01');
$('where').textContent = 'Loading the sect…';
makeWalker().then(async () => {
  if (!GREY) await makeStatues().catch(e => state.errors.push('statues: ' + e));
  if (Q.get('walk')) setMode('walk'); else setCam(state.camId);
  document.body.dataset.ready = '1';
}).catch(e => { state.errors.push(String(e)); $('where').textContent = 'Could not load the walker: ' + e.message; document.body.dataset.ready = 'error'; });
