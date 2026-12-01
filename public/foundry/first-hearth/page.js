// The First Hearth page. The rules are hearth.js (Assembly, Manifestation, Inscription, Inheritance); the meshes are build.js; the walker,
// gravity and the follow camera are the Foundry's and Heaven's own (core.js, move.js), imported and never edited. This file wires them to
// a meadow, two plots, and the hand of cards. window.__fh drives it from outside (tools/foundry/first_hearth_walk.mjs).
// URL: ?player=<id> (own save), ?reset=1 (start over), ?clean=1 (hide the controls for pictures), ?char=<manifest key>.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { manifest, CHAR_BASE, loadGLB, stand, bakeShared } from '../core.js';
import { MOVE, CAM, vertical, motion, cameraRig, touchStick, forgetKeysOnBlur } from '/sect/heaven/move.js';
import { pine, RND } from '/sect/heaven/kit.js';
import * as H from './hearth.js';
import { buildHall, buildLantern, buildStakes, mats } from './build.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
if (Q.get('clean')) document.body.classList.add('clean');
const PLAYER = Q.get('player') || 'fixture-player', KEY = 'first-hearth.v1.' + PLAYER;
const PLOTS = [{ id: 'plot-a', x: 0, z: 0, half: 6, name: 'the first plot' }, { id: 'plot-b', x: 16, z: -2, half: 5, name: 'the second plot' }];
const SPAWN = { x: 0, z: 10.5, heading: Math.PI };
const SIZE_WORD = { small: 'Small', middle: 'Middle', large: 'Large' };
const ls = { get: () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } }, set: v => { try { localStorage.setItem(KEY, v); } catch (_) { /* private mode: play on, unsaved */ } },
  del: () => { try { localStorage.removeItem(KEY); } catch (_) { /* nothing to clear */ } } };
if (Q.get('reset')) ls.del();
let store = H.load(ls.get(), PLAYER);
const persist = () => ls.set(H.save(store));
const hand = H.fixtureHand(PLAYER), earned = H.fixtureEarned();
const state = { mode: 'view', raising: false, errors: [], quest: null, pick: null, picked: null, tray: null, lastLine: '', walking: false };

// ---- scene: a meadow, two plots, pines at the edge ------------------------------------------------------------------
const R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!Q.get('clean') }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(innerWidth, innerHeight);
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.outputColorSpace = THREE.SRGBColorSpace; $('stage').appendChild(R.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xcfd8d4); scene.fog = new THREE.Fog(0xcfd8d4, 40, 120);
const hemi = new THREE.HemisphereLight(0xeef2f4, 0x7a7a52, 1.5), amb = new THREE.AmbientLight(0xffffff, 0.4); scene.add(hemi, amb);
const sun = new THREE.DirectionalLight(0xfff0d6, 2.4); sun.position.set(-14, 26, 18); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 36, top: 24, bottom: -26, near: 1, far: 90 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; scene.add(sun);
{ const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), rnd = RND(7); x.fillStyle = '#7f9a5e'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '58,84,44' : '170,186,110'},${0.12 + 0.2 * rnd()})`; x.fillRect(rnd() * 256, rnd() * 256, 1 + 3 * rnd(), 2 + 5 * rnd()); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(30, 30); t.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: t, roughness: 1 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; scene.add(g); }
for (const p of PLOTS) { const m = new THREE.Mesh(new THREE.PlaneGeometry(p.half * 2, p.half * 2), new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 1, transparent: true, opacity: 0.55 }));
  m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.012, p.z); m.receiveShadow = true; scene.add(m); }
{ const rnd = RND(11), M = mats(); for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, r = 26 + rnd() * 22, t = pine(M, 5 + rnd() * 4, 0.1 + rnd() * 0.12, 3 + i);
  t.position.set(Math.cos(a) * r + 6, 0, Math.sin(a) * r - 2); scene.add(t); } }

const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);
const orbit = new OrbitControls(cam, R.domElement); orbit.enableDamping = true;
addEventListener('resize', () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });

// ---- the halls: one group, one placed() each ---------------------------------------------------------------------------
const halls = new Map(); // creation id -> { group, P: placed(plot, L), L, plot }
const camBoxes = [], roofBoxes = [];
const plotOf = c => PLOTS.find(p => p.id === c.plotId);
const creations = () => Object.values(store.creations).sort((a, b) => a.evidence.raisedAt - b.evidence.raisedAt || (a.plotId < b.plotId ? -1 : 1));
function refreshBoxes() { camBoxes.length = 0; roofBoxes.length = 0; for (const h of halls.values()) { camBoxes.push(...h.P.camBoxes); roofBoxes.push(h.P.roofBox); } }
function mountHall(c, stage = 'full') {
  const plot = plotOf(c), L = H.layout(c.params), g = buildHall(plot, c.params, stage);
  let h = halls.get(c.id); if (h) scene.remove(h.group);
  h = { group: g, L, plot, P: H.placed(plot, L), id: c.id }; halls.set(c.id, h); scene.add(g);
  if (stage === 'full' && c.placed['beam-hook'] && c.placed['beam-hook'].item === 'lantern') { const l = buildLantern(L); g.add(l); h.lantern = l; }
  refreshBoxes(); return h;
}
const W = { UP: 0.3,
  groundAt(x, z) { let y = 0; for (const h of halls.values()) { const g = h.P.groundAt(x, z); if (g != null && g > y) y = g; } return y; },
  fits(x, z, y) { for (const h of halls.values()) if (h.P.solid(x, z, y, 0.28)) return false; return true; } };
const last = () => { const l = creations(); return l[l.length - 1] || null; };

// ---- the walker ---------------------------------------------------------------------------------------------------------
const input = { keys: new Set(), stick: null, jump: false }; forgetKeysOnBlur(input); touchStick(input, $('stickBase'), $('stickKnob'));
addEventListener('keydown', e => { if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return; const k = e.key.toLowerCase(); input.keys.add(k); if (k === ' ') { input.jump = true; e.preventDefault(); } if (k.startsWith('arrow')) e.preventDefault(); });
addEventListener('keyup', e => input.keys.delete(e.key.toLowerCase()));
// run, jump and zoom while walking: Shift/Space/wheel/Q,E on a keyboard; Run (tap to keep running, again to stop), Jump and +/- on a phone. Pinch and wheel go through OrbitControls.
const zoomBy = f => { if (!rig) return; rig.dist = Math.min(CAM.max, Math.max(CAM.min, rig.dist * f)); rig.hands = 0; };
{ const run = $('runBtn'), jump = $('jumpBtn');
  run.addEventListener('pointerdown', e => { e.preventDefault(); input.run = !input.run; run.setAttribute('aria-pressed', input.run); });
  jump.addEventListener('pointerdown', e => { e.preventDefault(); input.jump = true; });
  $('zoomIn').addEventListener('pointerdown', e => { e.preventDefault(); zoomBy(0.75); }); $('zoomOut').addEventListener('pointerdown', e => { e.preventDefault(); zoomBy(1.33); });
  addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (state.mode === 'walk' && !/INPUT|TEXTAREA/.test((e.target || {}).tagName || '')) { if (k === 'e' || k === '=' || k === '+') zoomBy(0.75); if (k === 'q' || k === '-') zoomBy(1.33); } }); }
let walker = null, rig = null; const WALKER = Q.get('char') || 'tripo-warrior', FIG_H = 1.7;
async function makeWalker() {
  const man = (await manifest()).characters.find(c => c.key === WALKER), { gltf } = await loadGLB(CHAR_BASE + man.file);
  const fig = stand(gltf, FIG_H, man.yaw || 0), clips = Object.fromEntries(gltf.animations.map(a => [a.name, a]));
  if (man.adapter) (await bakeShared(fig, man.adapter, ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop'])).clips.forEach(c => clips[c.name] = c);
  const mixer = new THREE.AnimationMixer(fig.figure), act = {};
  for (const [k, n] of [['idle', 'Idle_Loop'], ['walk', 'Walk_Loop'], ['run', 'Jog_Fwd_Loop']]) if (clips[n]) { act[k] = mixer.clipAction(clips[n]); act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  walker = { key: WALKER, A: fig.holder, mixer, act, w: { idle: 1, walk: 0, run: 0 }, heading: SPAWN.heading, speed: 0, blocked: 0 };
  walker.A.position.set(SPAWN.x, W.groundAt(SPAWN.x, SPAWN.z), SPAWN.z); walker.A.rotation.y = walker.heading; scene.add(walker.A);
  rig = cameraRig(cam, orbit, { boxes: [camBoxes], groundAt: W.groundAt, roofs: () => roofBoxes }); rig.free = true;
}

// one step: dir is a world direction {x, z} (length 0 to 1) from the keys, the stick or the autopilot
function step(dt, dir, running) {
  const w = walker, P = w.A.position, m = motion(w.A);
  const mag = Math.min(1, Math.hypot(dir.x, dir.z)), cap = running ? MOVE.run : MOVE.walk, want = mag < 0.05 ? 0 : cap * (running ? 1 : Math.max(mag, 0.6));
  w.speed += (want - w.speed) * Math.min(1, dt * (want > w.speed ? MOVE.accel : MOVE.decel));
  if (mag >= 0.05) {
    const ux = dir.x / mag, uz = dir.z / mag, k = w.speed * dt;
    const ok = (x, z) => W.fits(x, z, P.y) && W.groundAt(x, z) - P.y <= W.UP;
    const nx = P.x + ux * k, nz = P.z + uz * k;
    if (ok(nx, nz)) { P.x = nx; P.z = nz; } else if (ok(nx, P.z)) { P.x = nx; w.blocked += dt; } else if (ok(P.x, nz)) { P.z = nz; w.blocked += dt; } else w.blocked += dt;
    const h = Math.atan2(ux, uz); let d = h - w.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); w.heading += d * Math.min(1, dt * 12);
  }
  vertical(w.A, input, dt, W.groundAt(P.x, P.z));
  w.A.rotation.y = w.heading;
  const moving = w.speed > 0.15, run = moving && running, tw = { idle: moving ? 0 : 1, walk: moving && !run ? 1 : 0, run: run ? 1 : 0 };
  for (const k in tw) if (w.act[k]) { w.w[k] += (tw[k] - w.w[k]) * Math.min(1, dt * 8); w.act[k].setEffectiveWeight(w.w[k]); }
  if (w.act.walk) w.act.walk.timeScale = Math.max(0.3, w.speed / MOVE.walk); if (w.act.run) w.act.run.timeScale = Math.max(0.3, w.speed / MOVE.run);
  w.mixer.update(dt); noticeInside();
  return { air: m.air };
}
function playerDir() {
  let sx = (input.keys.has('d') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('a') || input.keys.has('arrowleft') ? 1 : 0);
  let sy = (input.keys.has('w') || input.keys.has('arrowup') ? 1 : 0) - (input.keys.has('s') || input.keys.has('arrowdown') ? 1 : 0);
  if (input.stick) { sx += input.stick.x; sy += input.stick.y; }
  const L = Math.hypot(sx, sy); if (L > 1) { sx /= L; sy /= L; }
  const a = Math.atan2(cam.position.x - orbit.target.x, cam.position.z - orbit.target.z), fx = -Math.sin(a), fz = -Math.cos(a);
  return { dir: { x: fx * sy - fz * sx, z: fz * sy + fx * sx }, running: input.keys.has('shift') || !!input.run || (input.stick && Math.hypot(input.stick.x, input.stick.y) > 0.93) };
}
const insideOf = () => { if (!walker) return null; const P = walker.A.position;
  for (const h of halls.values()) if (h.P.isInside(P.x, P.z) && P.y > H.layout(h.L.params).floorY - 0.15) return h; return null; };
function noticeInside() { const h = insideOf(); if (h && H.markEntered(store, h.id, PLAYER, Date.now())) { persist(); say('You are inside. The hall remembers that you stood here.'); render(); } }
function setMode(m) {
  state.mode = m; document.body.dataset.mode = m;
  if (m === 'walk') { orbit.enabled = true; cam.fov = 55; cam.updateProjectionMatrix(); orbit.minDistance = 1.2; orbit.maxDistance = 14; rig.free = false; rig.yaw = walker.heading + Math.PI; rig.pitch = 0.32; rig.pivotY = null; rig.arm = rig.dist; }
  else if (rig) { rig.free = true; cam.fov = 50; cam.updateProjectionMatrix(); orbit.minDistance = 2; orbit.maxDistance = 70; }
}
function lookAtPlot(plot, { span = 12, ty = 1.4, dir = [0.5, 0.55, 0.67] } = {}) { // frames `span` metres across, whatever the screen's shape
  setMode('view'); const n = Math.hypot(...dir), d = Math.max(14, (span / 2) / (Math.tan(cam.fov * Math.PI / 360) * Math.min(1, cam.aspect)));
  cam.position.set(plot.x + dir[0] / n * d, ty + dir[1] / n * d, plot.z + dir[2] / n * d); orbit.target.set(plot.x, ty, plot.z); cam.lookAt(orbit.target); orbit.update(); }

// ---- the autopilot: the same step() the stick uses, so "Walk me in" is a walk, never a teleport ---------------------------
let auto = null;
function routeTo(h, dest) { // dest: 'door' | 'centre'; from wherever the walker stands, round the hall to its front, up the stair, in
  const F = h.P.F, L = h.L, P = walker.A.position, [lx, lz] = F.toLocal(P.x, P.z), wp = [];
  const gx = (L.gate[0] + L.gate[1]) / 2, hw = L.plinth.x1 + 1.3, front = L.reach.z1 + 1.6;
  if (lz < L.reach.z1 + 0.6) { const side = lx >= 0 ? 1 : -1; wp.push([side * hw, lz]); wp.push([side * hw, front]); } // round the hall's side to its front
  wp.push([gx, front]); wp.push(L.entry); wp.push([gx, L.inside.z1 - 0.6]);
  if (dest === 'centre') wp.push([gx, 0]);
  return wp.map(([a, b]) => { const [x, z] = F.toWorld(a, b); return { x, z }; });
}
function pathStep(dt) { // one frame of the autopilot; returns true when it has arrived
  const P = walker.A.position, t = auto.points[auto.i]; if (!t) return true;
  const dx = t.x - P.x, dz = t.z - P.z, d = Math.hypot(dx, dz);
  if (d < (auto.i === auto.points.length - 1 ? 0.3 : 0.5)) { auto.i++; return auto.i >= auto.points.length; }
  step(dt, { x: dx / d, z: dz / d }, false); auto.t += dt; if (auto.t > 90) { auto.stuck = true; return true; }
  return false;
}
function walkPath(points, { sync = false } = {}) {
  return new Promise(res => { auto = { points, i: 0, t: 0, res, stuck: false }; state.walking = true;
    if (sync) { const t0 = performance.now(); let n = 0; const run = () => { while (!pathStep(1 / 60)) { if (++n % 600 === 0) return setTimeout(run, 0); } done(); }; const done = () => { const a = auto; auto = null; state.walking = false; a.res({ stuck: a.stuck, seconds: +a.t.toFixed(1), wallMs: Math.round(performance.now() - t0) }); }; run(); } });
}
async function walkInTo(id, dest = 'centre', opts = {}) {
  const h = halls.get(id); if (!h || state.walking || state.raising) return null;
  setMode('walk'); const r = await walkPath(routeTo(h, dest), opts); render(); return r;
}

// ---- the hand and the plan: Assembly ------------------------------------------------------------------------------------
const lineEl = $('line'); let lineT = 0;
function say(t, ms = 6000) { state.lastLine = t; lineEl.textContent = t; lineEl.classList.add('on'); clearTimeout(lineT); lineT = setTimeout(() => lineEl.classList.remove('on'), ms); }
const WHY = { 'not-a-wish': 'Only a wish can lie on a plan.', 'not-yours': 'That one is not yours.', 'same-as-source': 'That is the plan you wrote down. Change the size or the door so it is a new hall.',
  invalid: 'That hall will not fit on this plot with its stair. Pick a smaller size or turn the door.', occupied: 'A hall already stands on this plot.', 'size-out-of-bounds': 'That size is not on the plan.', 'door-out-of-bounds': 'That door is not on the plan.' };
function layWish(id) {
  const w = hand.find(x => x.id === id), r = H.compose(w, H.HALL_RECIPE, PLAYER);
  if (!r.ok) { say(r.line || WHY[r.why] || 'That does not go on this plan.'); const el = document.querySelector(`[data-wish="${id}"]`); if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } return r; }
  state.quest = r.quest; state.picked = { ...r.quest.starts }; state.pick = null; say('The wish lies on the plan. It has turned the plan toward ' + (r.quest.steered.map(s => s.why).join(' and ') || 'your own choosing') + '.');
  showStakes(); render(); return r;
}
let stakes = null;
function showStakes() { if (stakes) { scene.remove(stakes); stakes = null; } const p = state.picked; if (!p || state.raising) return;
  const plot = PLOTS[creations().length >= 1 ? 1 : 0]; stakes = buildStakes(plot, p, H.fitsPlot(plot, p)); scene.add(stakes); lookAtPlot(plot); }
function choose(k, v) { state.picked = { ...state.picked, [k]: v }; showStakes(); render(); }

// Manifestation: the hall rises in four stages, each a real stage of kit.js hall()
async function raiseHall(params) {
  const second = creations().length >= 1, plot = PLOTS[second ? 1 : 0];
  const recipe = second ? store.bars[creations()[0].inscribedRecipeId] : H.HALL_RECIPE, quest = second ? H.questFromRecipe(recipe, PLAYER).quest : state.quest;
  const r = H.raise(store, { owner: PLAYER, plot, quest, recipe, params, at: Date.now() });
  if (!r.ok) { say(WHY[r.why] || 'The plan will not raise that.'); return r; }
  persist(); state.tray = null; state.raising = true; if (stakes) { scene.remove(stakes); stakes = null; } render();
  lookAtPlot(plot, { span: 11 });
  const c = r.creation, fast = !!Q.get('fast');
  for (const stage of ['plinth', 'frame', 'half']) { mountHall(c, stage); await new Promise(res => setTimeout(res, fast ? 30 : 1100)); }
  mountHall(c, 'full'); state.raising = false; state.quest = null; render();
  say(second ? 'A second shelter stands, raised from your own plan. The first hall is where you left it.' : 'Your hall stands. Walk in.');
  return r;
}

// Inscription and the lantern
function hang() { const h = insideOf() || halls.get(last().id), c = store.creations[h.id]; const r = H.furnish(store, c.id, 'beam-hook', 'lantern', PLAYER, earned, Date.now());
  if (!r.ok) { say(r.line || 'Not here.'); return r; } persist(); mountHall(c, 'full'); say('The lantern hangs from the beam. It was earned by a kept agreement, so nothing was spent.'); render(); return r; }
function writeDown() { const h = insideOf(); if (!h) { say('Step inside first: the plan is written in the hall.'); return null; }
  const r = H.inscribe(store, h.id, PLAYER, Date.now()); if (!r.ok) { say(r.line || 'Not now.'); return r; } persist();
  say(r.fresh ? 'The plan is written down. Your wish’s words stay with you.' : 'The plan is already written down.'); render(); return r; }
function openSecond() { const first = creations()[0], plan = store.bars[first.inscribedRecipeId]; state.picked = { ...plan.used }; state.tray = 'second'; showStakes(); render(); }

// ---- the tray and the buttons ---------------------------------------------------------------------------------------------
const tray = $('tray'), acts = $('acts');
const chooser = () => `<div class="choose"><label>Size</label>${H.SIZE_ORDER.map(s => `<button class="btn" type="button" data-size="${s}" aria-pressed="${state.picked.size === s}">${SIZE_WORD[s]}</button>`).join('')}</div>
  <div class="choose"><label>Door faces</label>${H.DOORS.map(d => `<button class="btn" type="button" data-door="${d}" aria-pressed="${state.picked.door === d}">${H.DOOR_WORD[d][0].toUpperCase() + H.DOOR_WORD[d].slice(1)}</button>`).join('')}</div>`;
function render() {
  const cs = creations(), first = cs[0], second = cs[1], inside = insideOf(), here = inside && store.creations[inside.id];
  let t = '';
  if (!first && !state.raising) {
    if (!state.quest) t = `<h2>Your hand</h2><p>Drag a wish onto the plan. Or tap a wish, then tap the plan.</p><div class="row">${hand.map(w => `<button class="card wish" type="button" data-wish="${w.id}" aria-pressed="${state.pick === w.id}"><b>A wish</b>${w.text}</button>`).join('')}
      <div class="card plan" id="plan" role="button" tabindex="0"><b>${H.HALL_RECIPE.title}</b>A plan that raises a place. Lay a wish here.</div></div>`;
    else t = `<h2>${state.quest.title}</h2><div class="card quest"><b>The wish and the plan, together</b>${state.quest.steered.map(s => s.why).join('; ') || 'Your own choosing'}. Nothing is spent.</div>${chooser()}
      <div class="row"><button class="btn warm" type="button" id="raise">Raise it</button><button class="btn" type="button" id="back" style="background:transparent;color:var(--ink);border-color:var(--ink)">Take the wish back</button></div>`;
  } else if (state.tray === 'second' && !state.raising) {
    t = `<h2>Raise a shelter from your plan</h2><div class="card quest"><b>The hall as I raised it</b>Same constructor, your values. Change a size or a door and raise it on the second plot. The first hall stays.</div>${chooser()}
      <div class="row"><button class="btn warm" type="button" id="raise">Raise it</button><button class="btn" type="button" id="close" style="background:transparent;color:var(--ink);border-color:var(--ink)">Not yet</button></div>`;
  }
  tray.innerHTML = t; tray.classList.toggle('on', !!t); document.body.classList.toggle('tray-open', !!t);
  const b = [];
  if (!state.raising && first && !state.tray) {
    const target = second || first;
    if (!inside || inside.id !== target.id) b.push(`<button class="btn warm" type="button" id="walkin">Walk me ${second ? 'to the new hall' : 'in'}</button>`);
    if (second && (!inside || inside.id !== first.id)) b.push(`<button class="btn" type="button" id="walkfirst">Walk me to the first hall</button>`);
    if (here && !here.placed['beam-hook']) b.push(`<button class="btn" type="button" id="hang">Hang it here</button>`);
    if (here && here.id === first.id && !first.inscribedRecipeId) b.push(`<button class="btn warm" type="button" id="write">Write down how you built this</button>`);
    if (first.inscribedRecipeId && !second) b.push(`<button class="btn warm" type="button" id="again">Raise a second shelter</button>`);
  }
  acts.innerHTML = b.join('');
  const P = walker && walker.A.position; $('where').textContent = state.raising ? 'The hall is rising…' : !first ? 'The meadow. Two plots, nothing built.' : here ? (here.id === first.id ? 'Inside your first hall' : 'Inside the second hall') : P && P.x > 8 ? 'The second plot' : 'The first plot';
}
tray.addEventListener('click', e => { const t = e.target.closest('button, .card.plan'); if (!t) return;
  if (t.dataset.wish) { state.pick = state.pick === t.dataset.wish ? null : t.dataset.wish; render(); return; }
  if (t.id === 'plan') { if (state.pick) layWish(state.pick); else say('Pick a wish first, then tap the plan.'); return; }
  if (t.dataset.size) return choose('size', t.dataset.size); if (t.dataset.door) return choose('door', t.dataset.door);
  if (t.id === 'raise') raiseHall(state.picked); if (t.id === 'back') { state.quest = null; state.picked = null; if (stakes) { scene.remove(stakes); stakes = null; } render(); }
  if (t.id === 'close') { state.tray = null; if (stakes) { scene.remove(stakes); stakes = null; } render(); } });
acts.addEventListener('click', e => { const t = e.target.closest('button'); if (!t) return; const cs = creations();
  if (t.id === 'walkin') walkInTo((cs[1] || cs[0]).id); if (t.id === 'walkfirst') walkInTo(cs[0].id); if (t.id === 'hang') hang(); if (t.id === 'write') writeDown(); if (t.id === 'again') openSecond(); });
// the drag: a wish follows the finger and lands on the plan card
const ghost = $('ghost'); let drag = null;
tray.addEventListener('pointerdown', e => { const w = e.target.closest('.card.wish'); if (!w) return; drag = { id: w.dataset.wish, x: e.clientX, y: e.clientY, moved: false, html: w.innerHTML }; });
addEventListener('pointermove', e => { if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return; drag.moved = true;
  ghost.innerHTML = drag.html; ghost.style.display = 'block'; ghost.style.left = e.clientX - 75 + 'px'; ghost.style.top = e.clientY - 40 + 'px';
  const p = $('plan'); if (p) { const r = p.getBoundingClientRect(); p.classList.toggle('over', e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); } });
addEventListener('pointerup', e => { if (!drag) return; const d = drag; drag = null; ghost.style.display = 'none'; const p = $('plan'); if (p) p.classList.remove('over');
  if (d.moved && p) { const r = p.getBoundingClientRect(); if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) layWish(d.id); } });

// ---- the loop ------------------------------------------------------------------------------------------------------------
const clock = new THREE.Clock(); let frames = 0;
R.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 1 / 20); frames++;
  if (walker && state.mode === 'walk') {
    if (auto) { if (pathStep(dt)) { const a = auto; auto = null; state.walking = false; a.res({ stuck: a.stuck }); } }
    else { const { dir, running } = playerDir(); step(dt, dir, running); }
    rig.update({ position: walker.A.position, rotation: { y: walker.heading + Math.PI }, userData: walker.A.userData }, dt, walker.speed);
  } else { if (walker) walker.mixer.update(dt); orbit.update(); }
  for (const h of halls.values()) if (h.lantern) h.lantern.rotation.z = Math.sin(clock.elapsedTime * 1.3) * 0.03;
  R.render(scene, cam);
});
const fps = ms => new Promise(res => { const f0 = frames, t0 = performance.now(); setTimeout(() => res(+((frames - f0) * 1000 / (performance.now() - t0)).toFixed(1)), ms); });

window.__fh = { H, store: () => store, halls, hand, state, input, W, cam, orbit, scene, PLOTS, renderer: R, say, render, layWish, choose, raiseHall, hang, writeDown, openSecond, walkInTo, walkPath, setMode, lookAtPlot, step, fps, insideOf, routeTo, creations, persist,
  get walker() { return walker; }, get rig() { return rig; },
  teleport: (x, z, heading) => { const P = walker.A.position; P.set(x, W.groundAt(x, z), z); motion(walker.A).air = false; if (heading != null) walker.heading = walker.A.rotation.y = heading; } };

for (const c of creations()) mountHall(c);                                 // a reload stands every hall again, from the store
$('where').textContent = 'Loading the walker…';
makeWalker().then(() => { render();
  if (creations().length) { lookAtPlot(PLOTS[0]); } else lookAtPlot(PLOTS[0]);
  if (!Q.get('clean') && !creations().length) say('You have a plan and two wishes. One of them can lie on the plan.', 9000);
  document.body.dataset.ready = '1';
}).catch(e => { state.errors.push(String(e)); $('where').textContent = 'Could not load the walker: ' + e.message; document.body.dataset.ready = 'error'; });
addEventListener('error', e => state.errors.push(String(e.message)));
