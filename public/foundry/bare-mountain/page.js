// Bare Mountain Proving Grounds: the greybox page (Environment Foundry Experiment 001, stage 2).
// The ground, walls and camera stops come from map.json through nav.js; the walker is the Tripo warrior from the Foundry
// harness (core.js) with the shared library's Idle, Walk and Jog; gravity, the jump and the follow camera are Heaven's
// move.js, imported and never edited. The horizontal step is this page's own, because Heaven's walk.js reads the live sect.
//
// URL: ?grey=1 shows the greybox without the dressing (dress.js); ?marks=1 keeps the anchor rings in the dressed scene; ?cam=CAM-03 opens on a camera stop; ?walk=1 starts walking; ?clean=1 hides the controls (pictures).
// window.__bm drives it from outside: cam(id), teleport(x, z), walkRoute(legs) and fps(ms) (the Playwright walk uses them).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { manifest, CHAR_BASE, loadGLB, stand, bakeShared } from '../core.js';
import { MOVE, vertical, motion, cameraRig } from '/sect/heaven/move.js';
import { world, grid, waypoints } from './nav.js';
import { buildGreybox } from './greybox.js';
import { dress } from './dress.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
if (Q.get('clean')) document.body.classList.add('clean');
const map = await (await fetch('/foundry/bare-mountain/map.json')).json();
const W = world(map), M = W.M;
const SHOW_LABELS = Q.get('grey') === '1' || !!Q.get('marks'); // zone names are a map aid: the dressed scene hides them (?marks=1 shows them)
const SPEED = { walk: M.walk_mps, run: M.run_mps, stair: M.stair_mps, stairRun: MOVE.stairRun };

// ---- scene, light, the greybox ------------------------------------------------------------------------------------
const R = new THREE.WebGLRenderer({ antialias: true }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(innerWidth, innerHeight);
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.outputColorSpace = THREE.SRGBColorSpace; $('stage').appendChild(R.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xc9d4d8); scene.fog = new THREE.Fog(0xc9d4d8, 90, 220);
const hemi = new THREE.HemisphereLight(0xeef2f4, 0x8a7a62, 1.6), amb = new THREE.AmbientLight(0xffffff, 0.5); scene.add(hemi, amb);
const sun = new THREE.DirectionalLight(0xfff3df, 2.2); sun.position.set(-30, 60, 25); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 40, bottom: -40, near: 1, far: 160 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; scene.add(sun);
const { root: grey, labels } = buildGreybox(map, W.groundAt); scene.add(grey);
if (Q.get('grey') !== '1') dress(map, W.groundAt, grey, scene, { hemi, ambient: amb, sun, renderer: R }); // the dressed scene is the default; ?grey=1 shows the bare map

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

// Mobile playtest 001 (his iPhone: "jumping doesn't work", "running across the arena is obstructed"). Heaven's touchStick and a click on the
// Jump button failed on a phone in two ways the scripted walk never touches. (1) A click does not arrive while another finger is held
// down, and the player's other finger is always on the stick, so the Jump button did nothing whenever the figure was moving. (2) The
// stick kept its pointer id after a blur or a cancelled touch the page never heard the end of, and ignored every later touch, so the
// figure stopped answering. Here the Jump button acts on pointerdown, and a new touch on the stick always takes it over.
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
  jumpBtn.addEventListener('click', e => { if (e.detail === 0) inp.jump = true; }); // a keyboard or switch press has no pointer; a touch or mouse click was already counted on pointerdown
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

// the Character Lineup: every Foundry character stands idle on its own plinth, facing the plinth anchor's way
async function makeLineup() {
  const chars = (await manifest()).characters, plinths = map.anchors.filter(a => a.kind === 'display');
  const out = [];
  for (let i = 0; i < Math.min(chars.length, plinths.length); i++) {
    const man = chars[i], a = plinths[i], { gltf } = await loadGLB(CHAR_BASE + man.file), fig = stand(gltf, M.figure_height_m, man.yaw || 0);
    let clip = gltf.animations.find(c => /^idle/i.test(c.name));
    if (!clip && man.adapter) clip = (await bakeShared(fig, man.adapter, ['Idle_Loop'])).clips[0];
    const mixer = new THREE.AnimationMixer(fig.figure); if (clip) mixer.clipAction(clip).play();
    fig.holder.position.set(a.x, W.groundAt(a.x, a.z), a.z); fig.holder.rotation.y = Math.PI - a.facing_deg * Math.PI / 180; scene.add(fig.holder);
    out.push({ key: man.key, mixer });
  }
  return out;
}
let lineup = [];

// round 5: practitioners in pale stone on the arena's practice and partner marks (dressed scene only). The figure is the Tripo
// warrior, the clay route's output, held at a different moment of its front kick on each mark so the stances differ.
async function makeStatues() {
  const man = (await manifest()).characters.find(c => c.key === 'tripo-warrior'), { gltf } = await loadGLB(CHAR_BASE + man.file);
  const clip = gltf.animations[0], stone = new THREE.MeshStandardMaterial({ color: 0xe6ddd6, roughness: 0.6, flatShading: true });
  const marks = map.anchors.filter(a => (a.kind === 'practice' || a.kind === 'partner') && a.id !== 'A-arena-centre');
  marks.forEach((a, i) => {
    const fig = stand(gltf, M.figure_height_m, man.yaw || 0); fig.meshes.forEach(m => { m.material = stone; });
    if (clip) { const mx = new THREE.AnimationMixer(fig.figure), act = mx.clipAction(clip); act.play(); mx.setTime(clip.duration * (0.15 + 0.7 * ((i * 0.37) % 1))); }
    const face = a.kind === 'partner' ? a.facing_deg : Math.atan2(-a.x, -(a.z + 2)) * 180 / Math.PI; // partners face each other; forms face the arena centre
    fig.holder.position.set(a.x, W.groundAt(a.x, a.z), a.z); fig.holder.rotation.y = a.kind === 'partner' ? Math.PI - face * Math.PI / 180 : face * Math.PI / 180; scene.add(fig.holder);
  });
}

// one step of the walker: dir is a world direction {x, z} (length 0 to 1), from the keys, the stick or the autopilot
function step(dt, dir, running) {
  const w = walker, P = w.A.position, m = motion(w.A), s = W.surface(P.x, P.z).s, onStair = !m.air && s && s.role === 'stair';
  const mag = Math.min(1, Math.hypot(dir.x, dir.z)), cap = onStair ? (running ? SPEED.stairRun : SPEED.stair) : (running ? SPEED.run : SPEED.walk);
  const want = mag < 0.05 ? 0 : cap * (running ? 1 : Math.max(mag, 0.6));
  w.speed += (want - w.speed) * Math.min(1, dt * (want > w.speed ? MOVE.accel : MOVE.decel));
  if (mag >= 0.05) {
    const ux = dir.x / mag, uz = dir.z / mag, k = w.speed * dt;
    if (W.slide(P, ux, uz, k) !== 'free') w.blocked += dt;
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

// ---- the loop -----------------------------------------------------------------------------------------------------
const clock = new THREE.Clock(); let frames = 0, owed = 0;
R.setAnimationLoop(() => {
  const rawDt = clock.getDelta(), dt = Math.min(rawDt, 1 / 20); frames++;
  if (walker && state.mode === 'walk') {
    // the walk advances in fixed 1/60 s steps of real time (up to a quarter second a frame), so a phone drawing 12 frames a second still
    // covers 3.4 m in a second of running; the old per-frame clamp at 1/20 s slowed the figure to a third of its speed there
    owed = Math.min(owed + rawDt, 0.25); const { dir, running } = playerDir();
    while (owed >= 1 / 60) { step(1 / 60, dir, running); owed -= 1 / 60 }
    rig.update({ position: walker.A.position, rotation: { y: walker.heading + Math.PI }, userData: walker.A.userData }, dt, walker.speed);
    const P = walker.A.position; $('where').textContent = `${zoneAt(P.x, P.z, P.y)} · ${P.y.toFixed(1)} m`;
  } else { if (walker) walker.mixer.update(dt); if (active === cam) orbit.update(); }
  for (const f of lineup) f.mixer.update(dt);
  for (const l of labels) l.visible = SHOW_LABELS && (active === plan || l.position.distanceTo(cam.position) > 12); // a label close to the lens hides
  R.render(scene, active);
});
const fps = ms => new Promise(res => { const f0 = frames, t0 = performance.now(); setTimeout(() => res(+((frames - f0) * 1000 / (performance.now() - t0)).toFixed(1)), ms); });

window.__bm = { map, W, scene, cam, orbit, state, input, setCam, setMode, walkRoute, legTo, fps, step,
  get walker() { return walker; }, get rig() { return rig; }, teleport: (x, z, heading) => { const P = walker.A.position; P.set(x, W.groundAt(x, z), z); motion(walker.A).air = false; if (heading != null) walker.heading = walker.A.rotation.y = heading; },
  renderer: R };

setCam(Q.get('cam') || 'CAM-01');
$('where').textContent = 'Loading the Tripo warrior…';
makeWalker().then(async () => {
  lineup = await makeLineup().catch(e => { state.errors.push('lineup: ' + e); return []; });
  if (Q.get('grey') !== '1') await makeStatues().catch(e => state.errors.push('statues: ' + e));
  if (Q.get('walk')) setMode('walk'); else setCam(state.camId);
  document.body.dataset.ready = '1';
}).catch(e => { state.errors.push(String(e)); $('where').textContent = 'Could not load the walker: ' + e.message; document.body.dataset.ready = 'error'; });
