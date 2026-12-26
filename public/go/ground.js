// ground.js: a small room to walk about in, to try the Go opponents in 3D: walk right round each one, have them wave or place a stone,
// and light the room. The nearest person you are looking at is the one who answers.
// Wendell, on go-commons-look-2: "Build a small one I can play: A test ground for the characters; 3D." Then, 2026-12-26, of a page that
// only turned the view: "I don't have a link to being able to walk around them".
// The people, tables and room are the game's own files, so what is seen here is what the game plays.
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (looking, walking and acting are separate)
import * as THREE from 'three';
import { loadSet, pointAt } from './stone-hand.js';
import { loadPlace, PLACES } from './places.js';
import { makeRoom, CAST, WHITE_BOWL, FLOOR, APART } from './room.js';
import { CALL, MOVE } from './opponent.js';
const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), still = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('table'), R = new THREE.WebGLRenderer({ canvas, antialias: true }); R.setPixelRatio(Math.min(2, devicePixelRatio)); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd9c4a6); const hemi = new THREE.HemisphereLight(0xf6f1ea, 0xa89a86, 2.1), sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-1.1, 2.4, -0.7).multiplyScalar(2); sun.target.position.set(0, 0.7, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 2.4, bottom: -2.4, near: 0.5, far: 10 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.008; scene.add(hemi, sun, sun.target);
const set = await loadSet(), room = makeRoom(scene, set), row = room.seats[0].g.parent, carried = set['stone-white'].clone(true); carried.visible = false; scene.add(carried);
row.position.x = APART * (CAST.length - 1) / 2; const X = room.seats.map(s => row.position.x + s.x); // the row stands still with its middle at 0, and you do the moving
const POINTS = ['E5', 'C7', 'G3', 'J9', 'A1', 'G7', 'C3', 'A9', 'J1']; // the middle, then further out to each corner
const HINT = 'Use the stick to walk. Drag to look.', KEYS = 'Use the arrow keys to walk and turn. Drag to look.', hint = () => matchMedia('(hover: hover)').matches ? KEYS : HINT;
let face = 1, act = null, lit = 0, bright = 0, around = null, failed = false;
const name = () => { const n = CAST[face].name; return n[0].toUpperCase() + n.slice(1); };
function say(text) { const s = room.seats[face]; $('who').textContent = name(); $('call').textContent = text || (failed ? 'Could not be loaded. Reload to try again.' : !s.body ? `Loading ${CAST[face].name}.` : hint()); $('wave').disabled = $('stone').disabled = !s.body || !!act; $('light').disabled = !around; $('light').textContent = lit ? 'Dim the room' : 'Light the room'; }
$('wave').onclick = () => { act = { kind: 'wave', t: 0 }; say('Waving to you.'); };
$('stone').onclick = () => { const s = room.seats[face]; if (s.laid.children.length >= POINTS.length) s.laid.clear(); act = { kind: 'stone', t: 0, at: POINTS[s.laid.children.length] }; say('Placing a stone.'); };
$('light').onclick = () => { lit = 1 - lit; say(act ? $('call').textContent : ''); }; $('play').onclick = () => { location.href = './play.html'; };

// ---- where you may stand: the floor is a grid, and a square with anything between knee and head height in it is closed -----------------------
const CELL = 0.1, FAR = 7, N = Math.round(2 * FAR / CELL), shut = new Uint8Array(N * N), cell = v => Math.floor((v + FAR) / CELL), BODY = 0.2;
function close(root) {
  const a = V(), b = V(), c = V(), lo = FLOOR + 0.3, hi = FLOOR + 1.7; root.updateMatrixWorld(true);
  root.traverse(o => { if (!o.isMesh || !o.visible) return; const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count; for (let i = 0; i + 2 < n; i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld)); if (Math.max(a.y, b.y, c.y) < lo || Math.min(a.y, b.y, c.y) > hi) continue; if (Math.min(a.x, b.x, c.x) > FAR || Math.max(a.x, b.x, c.x) < -FAR || Math.min(a.z, b.z, c.z) > FAR || Math.max(a.z, b.z, c.z) < -FAR) continue;
    const m = Math.min(400, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.07)) || 1;
    for (let u = 0; u <= m; u++) for (let w = 0; w <= m - u; w++) { const f = u / m, g = w / m, h = 1 - f - g, y = a.y * f + b.y * g + c.y * h; if (y < lo || y > hi) continue; const cx = cell(a.x * f + b.x * g + c.x * h), cz = cell(a.z * f + b.z * g + c.z * h); if (cx >= 0 && cz >= 0 && cx < N && cz < N) shut[cz * N + cx] = 1; }
  } });
}
const free = (x, z) => { if (Math.hypot(x, z) > FAR - 0.5) return false; for (const s of X) { if (Math.hypot(x - s, z - 0.62) < 0.42 + BODY) return false; const dx = Math.max(0, Math.abs(x - s) - 0.35), dz = Math.max(0, Math.abs(z - 0.115) - 0.22); if (Math.hypot(dx, dz) < BODY) return false; }
  for (let i = cell(x - BODY); i <= cell(x + BODY); i++) for (let j = cell(z - BODY); j <= cell(z + BODY); j++) if (i >= 0 && j >= 0 && i < N && j < N && shut[j * N + i]) return false; return true; };

// ---- walking and looking. The stick or the keys walk; a drag anywhere else turns your head ------------------------------------------------
const cam = new THREE.PerspectiveCamera(60, 1, 0.03, 80), me = { x: 0, z: -1.35, yaw: 0, tilt: -0.34, vx: 0, vz: 0 }, push = { x: 0, y: 0 }, keys = new Set(); let drag = null, grip = null; // yaw 0 looks along +z, toward the row
canvas.onpointerdown = e => { if (drag) return; canvas.setPointerCapture(e.pointerId); drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
canvas.onpointermove = e => { if (drag?.id !== e.pointerId) return; me.yaw += (e.clientX - drag.x) * 0.0055; me.tilt = Math.max(-1.2, Math.min(0.9, me.tilt + (e.clientY - drag.y) * 0.0045)); drag.x = e.clientX; drag.y = e.clientY; };
canvas.onpointerup = canvas.onpointercancel = e => { if (drag?.id === e.pointerId) drag = null; };
const stick = $('stick'), knob = $('knob'), lean = e => { const b = stick.getBoundingClientRect(), r = b.width / 2 - 20; let x = (e.clientX - b.left - b.width / 2) / r, y = (e.clientY - b.top - b.height / 2) / r; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } push.x = x; push.y = -y; knob.style.transform = `translate(${x * r}px, ${y * r}px)`; };
stick.onpointerdown = e => { if (grip != null) return; grip = e.pointerId; stick.setPointerCapture(grip); lean(e); }; stick.onpointermove = e => { if (e.pointerId === grip) lean(e); };
stick.onpointerup = stick.onpointercancel = e => { if (e.pointerId !== grip) return; grip = null; push.x = push.y = 0; knob.style.transform = ''; };
const WALK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, w: 1, a: 1, s: 1, d: 1 }, key = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;
addEventListener('keydown', e => { const k = key(e); if (!WALK[k] || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); keys.add(k); }); addEventListener('keyup', e => keys.delete(key(e))); addEventListener('blur', () => keys.clear());
function walk(dt) {
  const on = (...k) => k.some(x => keys.has(x)) ? 1 : 0; me.yaw += (on('ArrowLeft') - on('ArrowRight')) * 1.9 * dt;
  let f = push.y + on('ArrowUp', 'w') - on('ArrowDown', 's'), r = push.x + on('d') - on('a'); const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
  const sn = Math.sin(me.yaw), cs = Math.cos(me.yaw), k = still.matches ? 1 : 1 - Math.exp(-dt * 10); // your right hand is -x when you face the row
  me.vx += ((sn * f - cs * r) * 1.5 - me.vx) * k; me.vz += ((cs * f + sn * r) * 1.5 - me.vz) * k;
  const nx = me.x + me.vx * dt, nz = me.z + me.vz * dt; if (free(nx, nz)) { me.x = nx; me.z = nz; } else if (free(nx, me.z)) me.x = nx; else if (free(me.x, nz)) me.z = nz; else if (!slide(dt)) me.vx = me.vz = 0;
}
// stopped by something round: go along it, whichever way is nearer to where you were heading
function slide(dt) { const v = Math.hypot(me.vx, me.vz), a = Math.atan2(me.vx, me.vz); if (v < 0.05) return false; for (const d of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) { const s = v * Math.cos(d) * dt, x = me.x + Math.sin(a + d) * s, z = me.z + Math.cos(a + d) * s; if (free(x, z)) { me.x = x; me.z = z; return true; } } return false; }
function look() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.fov = Math.min(84, Math.max(58, 2 * Math.atan(Math.tan(0.46) / cam.aspect) * 180 / Math.PI)); cam.updateProjectionMatrix(); cam.position.set(me.x, FLOOR + 1.58, me.z); cam.lookAt(me.x + Math.sin(me.yaw) * Math.cos(me.tilt), FLOOR + 1.58 + Math.sin(me.tilt), me.z + Math.cos(me.yaw) * Math.cos(me.tilt)); }
const size = () => R.setSize(innerWidth, innerHeight, false); addEventListener('resize', size); size();

let then = performance.now(); const eyes = X.map(x => V(x, 1.2, -1));
function frame(now) {
  const dt = Math.min(0.1, (now - then) / 1000), t = now / 1000; then = now; walk(dt); look();
  if (!act) { const d = i => Math.hypot(me.x - X[i], me.z - 0.5) + (Math.cos(Math.atan2(X[i] - me.x, 0.5 - me.z) - me.yaw) < 0.6 ? 0.8 : 0), i = X.map((_, k) => k).sort((a, b) => d(a) - d(b))[0]; if (i !== face && d(i) < d(face) - 0.15) { face = i; say(); } }
  if (act) act.t += dt; const s = room.seats[face], here = V(X[face], 0, 0); let beckon = 0, since = null, move = null;
  if (act?.kind === 'wave') { since = act.t; beckon = Math.max(0, Math.min(1, act.t / CALL.raise, (CALL.end - act.t) / CALL.lower)); if (act.t >= CALL.end) { act = null; say(); } }
  if (act?.kind === 'stone') { move = { t: Math.min(act.t, MOVE.end), bowl: WHITE_BOWL.clone().add(V(0, 0.045, 0)).add(here), point: pointAt(act.at).add(here) }; if (act.t >= MOVE.down && !act.laid) { act.laid = true; const o = set['stone-white'].clone(true); o.position.copy(pointAt(act.at)); s.laid.add(o); } if (act.t >= MOVE.end) { act = null; say(); } }
  carried.visible = false;
  room.seats.forEach((k, i) => { const at = V(X[i], 0, 0), mine = i === face, back = me.z > 0.6 - 0.35 * Math.abs(me.x - X[i]); // they watch you while you are in front of them, look ahead once you are behind, and look past the board as they place a stone, so a face still shows from standing height
    eyes[i].lerp(mine && move ? pointAt('E5').add(at).add(V(0, 0.42, -0.6)) : back ? V(X[i], FLOOR + 1, -2) : cam.position, 1 - Math.exp(-dt * 4)); if (!k.body) return;
    const r = k.body.pose(t + i * 1.3, mine ? { beckon, since, move, look: eyes[i] } : { look: eyes[i] }); if (mine && r.stone && !act?.laid) { carried.visible = true; carried.position.copy(r.stone); } });
  if (around) { if (Math.abs(lit - bright) > 1e-3) { bright += (lit - bright) * (1 - Math.exp(-dt * 1.5)); around.light(bright, { scene, hemi, sun }); } if (!still.matches) around.tick(dt); }
  R.render(scene, cam);
}
say(); R.setAnimationLoop(frame); window.GROUND = { room, me, free, shut, N, X, get face() { return face; }, get act() { return act; }, get around() { return !!around; }, get bright() { return bright; } };
const want = new URLSearchParams(location.search).get('place');
const placed = loadPlace(PLACES[want] ? want : 'commons-door', { whole: true }).then(p => { room.stand(p); close(p.group); around = p; p.light(bright, { scene, hemi, sun }); if (!act) say(); }).catch(e => console.warn('The plain room:', e.message));
for (const i of [1, 0, 2]) await room.fill(i).then(() => { if (!act) say(); }).catch(() => { if (i === face) { failed = true; say(); failed = false; } });
await placed;
