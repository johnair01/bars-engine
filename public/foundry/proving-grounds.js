// Foundry Proving Grounds page (Experiment 003): the shared character test harness standing in the generated grounds.
// Layers, kept apart: core.js (loading, measuring, shared animation adapter), grounds.js (environment), this file
// (harness controls, walker, metrics). Moving a layer to another environment means calling the same core.js functions.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { manifest, CHAR_BASE, loadGLB, measure, stand, bakeShared } from './core.js';
import { buildGrounds } from './grounds.js';
import { touchStick, forgetKeysOnBlur } from '/sect/heaven/move.js';

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
// ground speeds the Walk and Jog clips imply (stance-foot speed, baseline run 2026-11-30, both candidates), so feet do not skate
const WALK = 0.95, RUN = 2.0;
const HEIGHT = 1.7, SHARED = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Punch_Jab', 'Sword_Attack', 'Sword_Idle', 'Crouch_Idle_Loop', 'Dance_Loop'];

const R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(innerWidth, innerHeight); R.outputColorSpace = THREE.SRGBColorSpace;
R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
$('stage').appendChild(R.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#cfdbe0'); scene.fog = new THREE.Fog('#dfe6e6', 50, 140);
const cam = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 300);
const G = buildGrounds(scene);
const orbit = new OrbitControls(cam, R.domElement); orbit.enableDamping = true; orbit.dampingFactor = 0.08; orbit.minDistance = 0.8; orbit.maxDistance = 30; orbit.maxPolarAngle = Math.PI * 0.495;
addEventListener('resize', () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });

const state = { mode: 'inspect', focus: 'tripo-female', walkerKey: 'sect-woman-b', /* the walker is the standard body first (CLAUDE.md, 2026-12-13) */ render: 'textured', skeleton: false, clip: 'Idle_Loop', playing: true, speed: 1, loaded: false, errors: [] };
const C = {}; // key -> { man, gltf, info, clips, show:{holder,fig,mixer,action,helper}, baked }
const report = { page: 'Foundry Proving Grounds, Experiment 003', userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, characters: {}, fps: null, renderer: null };

// ---- loading ----------------------------------------------------------------------------------------------------
async function loadAll() {
  const man = (await manifest()).characters;
  await Promise.all(man.map(async (m, i) => {
    try {
      const r = await loadGLB(CHAR_BASE + m.file), info = measure(r.gltf);
      const c = C[m.key] = { man: m, gltf: r.gltf, info, clips: Object.fromEntries(r.gltf.animations.map(a => [a.name, a])), native: r.gltf.animations.map(a => a.name), baked: null };
      report.characters[m.key] = { label: m.label, file: m.file, sha256: m.sha256, glbBytes: r.bytes, fetchMs: Math.round(r.fetchMs), parseMs: Math.round(r.parseMs), ...info, nativeClips: c.native.length };
      c.show = place(c, G.plinths[i]);
      if (m.adapter && c.show.fig.meshes.some(x => x.isSkinnedMesh)) {
        const t0 = performance.now(), live = await bakeShared(stand(r.gltf, HEIGHT, m.yaw), m.adapter, SHARED); // baked on a copy at the origin; a clip binds by bone name, so it plays on every copy
        live.clips.forEach(k => c.clips[k.name] = k); c.baked = live.report; report.characters[m.key].sharedClips = live.report; report.characters[m.key].bakeMs = Math.round(performance.now() - t0);
        c.shared = live.clips.map(k => k.name);
      }
    } catch (e) { state.errors.push(m.key + ': ' + e.message); console.error(e); }
  }));
  state.loaded = true; fillClips(); play(state.clip); applyRender(); frame(state.focus, 'front'); $('where').textContent = 'Ready: inspect, then walk';
}

function place(c, p) {
  const fig = stand(c.gltf, HEIGHT, c.man.yaw); fig.holder.position.set(p.x, 0.08, p.z); scene.add(fig.holder);
  fig.meshes.forEach(m => { m.userData.orig = m.material; });
  return { fig, holder: fig.holder, mixer: new THREE.AnimationMixer(fig.figure), action: null, helper: null };
}

// ---- appearance, skeleton ---------------------------------------------------------------------------------------
const clay = new THREE.MeshStandardMaterial({ color: '#b8ad96', roughness: 0.95 });
function applyRender() {
  for (const k in C) {
    const s = C[k].show; if (!s) continue;
    s.fig.meshes.forEach(m => {
      const o = m.userData.orig;
      if (state.render === 'clay') m.material = clay;
      else if (state.render === 'wire') { m.material = (Array.isArray(o) ? o[0] : o).clone(); m.material.wireframe = true; m.material.map = null; m.material.color.set('#2b2118'); }
      else m.material = o;
    });
    if (state.skeleton && !s.helper && s.fig.meshes.some(m => m.isSkinnedMesh)) { s.helper = new THREE.SkeletonHelper(s.fig.figure); s.helper.material.depthTest = false; s.helper.material.linewidth = 2; s.helper.renderOrder = 9; s.helper.frustumCulled = false; s.helper.material.color.set('#a3322a'); scene.add(s.helper); }
    if (s.helper) s.helper.visible = state.skeleton;
  }
  for (const id of ['rTex', 'rClay', 'rWire']) $(id).setAttribute('aria-pressed', String({ rTex: 'textured', rClay: 'clay', rWire: 'wire' }[id] === state.render));
  $('rSkel').setAttribute('aria-pressed', String(state.skeleton));
}

// ---- animation: native and shared, scrub, pause, slow ------------------------------------------------------------
function allClipNames() { const s = new Set(); for (const k in C) Object.keys(C[k].clips).forEach(n => s.add(n)); return [...s].sort(); }
function fillClips() { const sel = $('clip'); sel.innerHTML = ''; allClipNames().forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); }); sel.value = state.clip; }
function play(name) {
  state.clip = name;
  for (const k in C) {
    const s = C[k].show; if (!s) continue; const clip = C[k].clips[name]; if (s.action) { s.action.stop(); s.action = null; }
    if (clip) { s.action = s.mixer.clipAction(clip); s.action.play(); s.mixer.setTime(0); }
  }
  $('clip').value = name; sync();
}
function sync() { const s = scrubInfo(); $('scrub').max = s.d || 1; }
function scrubInfo() { const c = C[state.focus] && C[state.focus].clips[state.clip]; return { d: c ? c.duration : 0, t: C[state.focus] && C[state.focus].show.action ? C[state.focus].show.action.time : 0 }; }
function setSpeed(v) { state.speed = v; $('speedV').textContent = v.toFixed(2) + '×'; }
function setPlaying(p) { state.playing = p; $('pp').textContent = p ? 'Pause' : 'Play'; }
function scrubTo(t) { setPlaying(false); for (const k in C) { const s = C[k].show; if (s && s.action) { s.action.time = t; s.mixer.update(0); } } }

// ---- camera views -------------------------------------------------------------------------------------------------
function frame(key, view) {
  const p = key === 'all' ? G.plinths[1] : G.plinths[Object.keys(C).sort((a, b) => manifestOrder(a) - manifestOrder(b)).indexOf(key)] || G.plinths[1];
  const wide = key === 'all', d = wide ? 9 : 4.4, ty = wide ? 0.95 : 0.95, tx = p.x, tz = p.z;
  const dir = { front: [0, 0, 1], rear: [0, 0, -1], side: [1, 0, 0], top: [0, 1, 0.001], three: [0.65, 0.2, 0.75] }[view || 'front'];
  for (const k in C) if (C[k].show) { const v = key === 'all' || k === key; C[k].show.holder.visible = v; if (C[k].show.helper) C[k].show.helper.visible = v && state.skeleton; } // a single character is shown alone, so no view is blocked by its neighbour
  orbit.target.set(tx, ty, tz); cam.position.set(tx + dir[0] * d, ty + 0.15 + dir[1] * d, tz + dir[2] * d); cam.lookAt(orbit.target); orbit.update();
}
const order = []; manifest().then(m => m.characters.forEach(c => order.push(c.key))); const manifestOrder = k => order.indexOf(k);

// ---- the walker: the same loaded character, driven by the stick or keys, over the grounds' floor ----------------------
let walker = null;
const input = { keys: new Set(), stick: null }; forgetKeysOnBlur(input); touchStick(input, $('stickBase'), $('stickKnob'));
addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; input.keys.add(e.key.toLowerCase()); if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault(); });
addEventListener('keyup', e => input.keys.delete(e.key.toLowerCase()));
async function makeWalker(key) {
  const c = C[key]; if (!c) return;
  if (walker) { scene.remove(walker.holder); }
  const fig = stand(c.gltf, HEIGHT, c.man.yaw), clips = c.clips;
  const mixer = new THREE.AnimationMixer(fig.figure), find = (...res) => { for (const re of res) { const n = Object.keys(clips).find(x => re.test(x)); if (n) return clips[n]; } return null; };
  const A = { idle: find(/^Idle_Loop$/, /^idle/i), walk: find(/^Walk_Loop$/, /^walk/i), run: find(/^Jog_Fwd_Loop$/, /^jog/i, /^run/i), strike: find(/^front_kick/i, /^Punch_Jab$/, /^Sword_Attack$/) };
  const act = {}; for (const k in A) if (A[k]) { act[k] = mixer.clipAction(A[k]); act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  if (act.strike) { act.strike.setLoop(THREE.LoopOnce, 1); act.strike.clampWhenFinished = true; act.strike.stop(); }
  fig.meshes.forEach(m => { m.userData.orig = m.material; });
  walker = { key, holder: fig.holder, fig, mixer, act, w: { idle: 1, walk: 0, run: 0 }, pos: new THREE.Vector3(G.spawn.x, 0, G.spawn.z), heading: 0, speed: 0, y: 0, strikeT: 0, rigid: !fig.meshes.some(m => m.isSkinnedMesh) };
  walker.holder.visible = state.mode === 'walk'; scene.add(walker.holder); $('who').textContent = c.man.label;
}
function walkStep(dt) {
  const w = walker; if (!w) return;
  let sx = (input.keys.has('d') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('a') || input.keys.has('arrowleft') ? 1 : 0), sy = (input.keys.has('w') || input.keys.has('arrowup') ? 1 : 0) - (input.keys.has('s') || input.keys.has('arrowdown') ? 1 : 0);
  const keyed = (sx || sy) ? 0.6 : 0; // a key walks; Shift runs; the stick runs when pushed hard
  if (input.stick) { sx += input.stick.x; sy += input.stick.y; }
  const L = Math.hypot(sx, sy), mag = (input.stick && (input.stick.x || input.stick.y)) ? Math.min(1, L) : keyed; if (L > 1) { sx /= L; sy /= L; }
  const a = Math.atan2(cam.position.x - orbit.target.x, cam.position.z - orbit.target.z), fx = -Math.sin(a), fz = -Math.cos(a);
  const mx = fx * sy + -fz * sx, mz = fz * sy + fx * sx, running = mag > 0.75 || input.keys.has('shift');
  const want = mag < 0.05 || w.strikeT > 0 ? 0 : (running ? RUN : WALK); w.speed += (want - w.speed) * Math.min(1, dt * 10);
  if (want > 0) {
    const nx = w.pos.x + mx * w.speed * dt, nz = w.pos.z + mz * w.speed * dt, ok = (x, z) => Math.abs(x) < G.bounds.x && Math.abs(z) < G.bounds.z && G.groundAt(x, z) - w.y <= 0.36;
    if (ok(nx, nz)) { w.pos.x = nx; w.pos.z = nz; } else if (ok(nx, w.pos.z)) w.pos.x = nx; else if (ok(w.pos.x, nz)) w.pos.z = nz;
    const h = Math.atan2(mx, mz); let d = h - w.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); w.heading += d * Math.min(1, dt * 12);
  }
  const g = G.groundAt(w.pos.x, w.pos.z); w.y = g > w.y ? g : Math.max(g, w.y - 7 * dt);
  w.holder.position.set(w.pos.x, w.y, w.pos.z); w.holder.rotation.y = w.heading;
  const moving = w.speed > 0.15, tw = { idle: moving ? 0 : 1, walk: moving && !running ? 1 : 0, run: moving && running ? 1 : 0 };
  if (!w.act.run) { tw.walk = moving ? 1 : 0; }
  for (const k in tw) if (w.act[k]) { w.w[k] += (tw[k] - w.w[k]) * Math.min(1, dt * 8); w.act[k].setEffectiveWeight(w.strikeT > 0 ? 0 : w.w[k]); }
  if (w.act.walk) w.act.walk.timeScale = w.speed / WALK; if (w.act.run) w.act.run.timeScale = w.speed / RUN;
  if (w.strikeT > 0) { w.strikeT -= dt; if (w.strikeT <= 0) { w.act.strike.stop(); w.act.idle && w.act.idle.setEffectiveWeight(1); w.w.idle = 1; } }
  w.mixer.update(dt);
  if (state.mode === 'walk') { const t = new THREE.Vector3(w.pos.x, w.y + 1.1, w.pos.z), dl = t.clone().sub(orbit.target); orbit.target.add(dl); cam.position.add(dl); }
  $('where').textContent = areaName(w.pos.x, w.pos.z) + (w.rigid ? ' · rigid mesh, no skeleton: it glides' : '');
}
function areaName(x, z) { let best = ['Open ground', 6]; for (const k in G.areas) { const a = G.areas[k], d = Math.hypot(x - a.x, z - a.z); if (d < best[1] + (k === 'lane' ? 6 : 0)) best = [a.name, d]; } return best[0]; }
function strike() {
  const w = walker; if (!w || !w.act.strike) { $('where').textContent = 'No strike clip on this character'; return; }
  w.strikeT = w.act.strike.getClip().duration; w.act.strike.reset().play(); w.act.strike.setEffectiveWeight(1);
}

// ---- modes and buttons --------------------------------------------------------------------------------------------
function setMode(m) {
  state.mode = m; document.body.dataset.mode = m; $('mode').textContent = m === 'walk' ? 'Inspect' : 'Walk'; if (walker) walker.holder.visible = m === 'walk';
  orbit.enablePan = m === 'inspect';
  if (m === 'walk') { orbit.target.set(walker.pos.x, walker.y + 1.1, walker.pos.z); cam.position.set(walker.pos.x, walker.y + 2.4, walker.pos.z + 5.2); orbit.minDistance = 2; orbit.maxDistance = 12; orbit.update(); $('where').textContent = 'Walking'; }
  else { orbit.minDistance = 0.8; orbit.maxDistance = 30; frame(state.focus, 'front'); }
}
async function cycleChar() { const keys = Object.keys(C); const i = keys.indexOf(state.walkerKey); state.walkerKey = keys[(i + 1) % keys.length]; await makeWalker(state.walkerKey); }
$('mode').onclick = async () => { if (!walker) await makeWalker(state.walkerKey); setMode(state.mode === 'walk' ? 'inspect' : 'walk'); };
$('next').onclick = async () => { await cycleChar(); if (state.mode === 'inspect') { state.focus = state.walkerKey; frame(state.focus, 'front'); setFocusButtons(); } };
$('strike').onclick = strike;
$('rTex').onclick = () => { state.render = 'textured'; applyRender(); }; $('rClay').onclick = () => { state.render = 'clay'; applyRender(); }; $('rWire').onclick = () => { state.render = 'wire'; applyRender(); };
$('rSkel').onclick = () => { state.skeleton = !state.skeleton; applyRender(); };
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { if (state.mode !== 'inspect') setMode('inspect'); frame(state.focus, b.dataset.view); };
$('clip').onchange = e => play(e.target.value); $('pp').onclick = () => setPlaying(!state.playing);
$('speed').oninput = e => setSpeed(+e.target.value); $('scrub').oninput = e => scrubTo(+e.target.value);
function setFocusButtons() { const box = $('focusRow'); box.innerHTML = ''; ['all', ...Object.keys(C).sort((a, b) => manifestOrder(a) - manifestOrder(b))].forEach(k => { const b = document.createElement('button'); b.type = 'button'; b.textContent = k === 'all' ? 'All three' : C[k].man.label; b.setAttribute('aria-pressed', String(k === state.focus)); b.onclick = () => { state.focus = k; if (state.mode !== 'inspect') setMode('inspect'); frame(k, 'front'); setFocusButtons(); sync(); }; box.appendChild(b); }); }
$('copy').onclick = async () => { const t = JSON.stringify(finalReport(), null, 2); try { await navigator.clipboard.writeText(t); $('copy').textContent = 'Copied'; } catch { $('rep').hidden = false; } };

// ---- metrics ------------------------------------------------------------------------------------------------------
let frames = 0, acc = 0, worst = 0; const dts = [];
function finalReport() { report.fps = { frames, avgMs: +(acc / Math.max(1, frames) * 1000).toFixed(1), p95Ms: +(dts.slice().sort((a, b) => a - b)[Math.floor(dts.length * 0.95)] * 1000 || 0).toFixed(1) }; report.renderer = { calls: R.info.render.calls, triangles: R.info.render.triangles, geometries: R.info.memory.geometries, textures: R.info.memory.textures, pixelRatio: R.getPixelRatio(), viewport: [innerWidth, innerHeight] }; report.errors = state.errors; return report; }
function metricsText() { const r = finalReport(); return JSON.stringify(r, null, 1); }
setInterval(() => { if (!$('tech').open) return; $('rep').textContent = metricsText(); }, 1500);


// ---- baseline measurements: deformation and foot grounding, recorded before any repair -------------------------------------
// Deformation: edge length against the bind pose, for every skinned mesh, over a clip (CPU skinning via getVertexPosition).
// Foot grounding: the lowest toe and foot height, and for the walks the ground speed the stance foot implies (an in-place
// clip planted correctly travels at exactly that speed; the walker moves at 1.4 and 3.4 m/s, so the ratio is the slide).
const sideOf = n => (/(^|[_.])l($|[_.])|left/i.test(n) ? 'L' : /(^|[_.])r($|[_.])|right/i.test(n) ? 'R' : null);
function analyze(key, name, n = 16) {
  const c = C[key], s = c && c.show, clip = c && c.clips[name]; if (!clip || !s) return null;
  const skinned = s.fig.meshes.filter(m => m.isSkinnedMesh), tm = new THREE.AnimationMixer(s.fig.figure), act = tm.clipAction(clip); act.play();
  const out = { clip: name, seconds: +clip.duration.toFixed(2) }, a = new THREE.Vector3(), b = new THREE.Vector3();
  const feet = { L: null, R: null }, toes = { L: null, R: null };
  Object.values(s.fig.bones).forEach(bn => { const sd = sideOf(bn.name); if (!sd) return; if (/foot/i.test(bn.name) && !/toe/i.test(bn.name)) feet[sd] = feet[sd] || bn; if (/toe|ball/i.test(bn.name)) toes[sd] = toes[sd] || bn; });
  const edges = skinned.map(m => { const ix = m.geometry.index, e = []; if (!ix) return e; const stride = Math.max(1, Math.floor(ix.count / 3 / 9000)); for (let t = 0; t < ix.count / 3; t += stride) { const i0 = ix.getX(t * 3), i1 = ix.getX(t * 3 + 1); e.push(i0, i1); } return e; });
  const rest = skinned.map((m, k) => { m.skeleton.pose(); s.fig.figure.updateMatrixWorld(true); const r = []; for (let i = 0; i < edges[k].length; i += 2) { m.getVertexPosition(edges[k][i], a); m.getVertexPosition(edges[k][i + 1], b); r.push(a.distanceTo(b)); } return r; });
  let stretched = 0, squashed = 0, total = 0, maxR = 0, lowToe = Infinity, lowFoot = Infinity; const stance = [];
  for (let f = 0; f < n; f++) {
    tm.setTime(clip.duration * f / n); s.fig.figure.updateMatrixWorld(true);
    skinned.forEach((m, k) => { for (let i = 0, j = 0; i < edges[k].length; i += 2, j++) { if (rest[k][j] < 1e-5) continue; m.getVertexPosition(edges[k][i], a); m.getVertexPosition(edges[k][i + 1], b); const r = a.distanceTo(b) / rest[k][j]; total++; if (r > 1.25) stretched++; if (r < 0.75) squashed++; if (r > maxR) maxR = r; } });
    const wp = bn => bn.getWorldPosition(new THREE.Vector3()); const fl = feet.L && wp(feet.L), fr = feet.R && wp(feet.R);
    ['L', 'R'].forEach(sd => { if (toes[sd]) lowToe = Math.min(lowToe, wp(toes[sd]).y); if (feet[sd]) lowFoot = Math.min(lowFoot, wp(feet[sd]).y); });
    if (fl && fr) stance.push(fl.y < fr.y ? fl : fr);
  }
  const h = s.holder.position.y; // plinth height: grounding is measured against it
  out.lowestToe_m = +(lowToe - h).toFixed(3); out.lowestFoot_m = +(lowFoot - h).toFixed(3);
  if (skinned.length) Object.assign(out, { edgesSampled: total, stretchedOver25pct: +(100 * stretched / total).toFixed(2), squashedUnder75pct: +(100 * squashed / total).toFixed(2), worstEdgeStretch: +maxR.toFixed(2) });
  if (/walk|jog|sprint/i.test(name) && stance.length > 3) { const v = []; for (let i = 1; i < stance.length; i++) v.push(-(stance[i].z - stance[i - 1].z) / (clip.duration / n)); const v2 = v.filter((x, i) => stance[i + 1] === stance[i] || true).sort((p, q) => p - q); out.impliedGroundSpeed_mps = +v2[Math.floor(v2.length / 2)].toFixed(2); }
  tm.stopAllAction(); skinned.forEach(m => m.skeleton.pose()); return out;
}
function runBaseline() {
  const names = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Punch_Jab', 'Sword_Attack', 'Crouch_Idle_Loop', 'Dance_Loop'];
  for (const k in C) { report.characters[k].tests = names.map(n => analyze(k, n)).filter(Boolean); }
  return report.characters;
}

// ---- loop ---------------------------------------------------------------------------------------------------------
const clock = new THREE.Clock();
R.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1); frames++; acc += dt; dts.push(dt); if (dts.length > 600) dts.shift();
  for (const k in C) { const s = C[k].show; if (s) { s.mixer.timeScale = state.playing ? state.speed : 0; s.mixer.update(dt); } }
  if (state.mode === 'inspect') { const i = scrubInfo(); if (i.d && state.playing) $('scrub').value = i.t % i.d; }
  if (state.mode === 'walk') walkStep(dt);
  orbit.update(); R.render(scene, cam);
});

// ---- hooks for the page tests and for anyone driving the harness from outside ---------------------------------------
window.__foundry = { analyze, runBaseline, state, C, G, scene, cam, orbit, input, report: finalReport, play, setMode, frame, applyRender, setPlaying, scrubTo, strike, makeWalker, get walker() { return walker; }, setFocus: k => { state.focus = k; frame(k, 'front'); setFocusButtons(); sync(); } };
setSpeed(1); setPlaying(true);
loadAll().then(async () => {
  setFocusButtons();
  const q = Object.fromEntries(Q);
  if (q.char) { state.walkerKey = q.char; state.focus = q.char; setFocusButtons(); frame(q.char, q.view || 'front'); }
  if (q.render) { state.render = q.render; applyRender(); } if (q.skeleton) { state.skeleton = true; applyRender(); }
  if (q.anim) play(q.anim); if (q.speed) { setSpeed(+q.speed); $('speed').value = q.speed; }
  if (q.t) scrubTo(+q.t); if (q.pause) setPlaying(false);
  if (q.mode === 'walk') { await makeWalker(state.walkerKey); setMode('walk'); }
  document.body.dataset.ready = '1';
}).catch(e => { state.errors.push(String(e)); $('where').textContent = 'Could not load: ' + e.message; document.body.dataset.ready = 'error'; });
