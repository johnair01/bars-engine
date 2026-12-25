// ground.js: a small place to try the Go opponents in 3D: walk round one, have them wave or place a stone, and light the room.
// Wendell, 2026-12-25, on go-commons-look-2: "Build a small one I can play: A test ground for the characters; 3D."
// The people, tables and room are the game's own files, so what is seen here is what the game plays.
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (looking, choosing and acting are separate)
import * as THREE from 'three';
import { loadSet, pointAt } from './stone-hand.js';
import { loadPlace, PLACES } from './places.js';
import { makeRoom, CAST, WHITE_BOWL } from './room.js';
import { CALL, MOVE } from './opponent.js';
const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), still = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('table'), R = new THREE.WebGLRenderer({ canvas, antialias: true }); R.setPixelRatio(Math.min(2, devicePixelRatio)); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd9c4a6); const hemi = new THREE.HemisphereLight(0xf6f1ea, 0xa89a86, 2.1), sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-1.1, 2.4, -0.7); sun.target.position.set(0, 0.7, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 6 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004; scene.add(hemi, sun, sun.target);
const set = await loadSet(), room = makeRoom(scene, set), row = room.seats[0].g.parent, carried = set['stone-white'].clone(true); carried.visible = false; scene.add(carried);
const POINTS = ['E5', 'C7', 'G3', 'J9', 'A1', 'G7', 'C3', 'A9', 'J1']; // the middle, then further out to each corner
let face = 1, act = null, lit = 0, bright = 0, around = null, view = { a: 0.35, h: 0.3, r: 1.9 }; row.position.x = -room.seats[face].x;
const name = () => { const n = CAST[face].name; return n[0].toUpperCase() + n.slice(1); };
const picks = CAST.map((c, i) => { const b = document.createElement('button'); b.className = 'ub-button'; b.textContent = c.name.replace('the ', ''); b.onclick = () => to(i); $('names').append(b); return b; });
function say(text) { const s = room.seats[face]; $('who').textContent = name(); $('call').textContent = text || (!s.body ? `Loading ${CAST[face].name}.` : 'Drag to look around. Pinch or scroll to move closer.'); $('wave').disabled = $('stone').disabled = !s.body || !!act; picks.forEach((b, i) => b.setAttribute('aria-pressed', i === face)); $('light').disabled = !around; $('light').textContent = lit ? 'Dim the room' : 'Light the room'; }
function to(i) { if (i === face) return; act = null; carried.visible = false; face = i; room.fill(i).then(() => say()).catch(() => say('Could not be loaded. Reload to try again.')); if (still.matches) row.position.x = -room.seats[i].x; say(); }
$('wave').onclick = () => { act = { kind: 'wave', t: 0 }; say('Waving to you.'); };
$('stone').onclick = () => { const s = room.seats[face]; if (s.laid.children.length >= POINTS.length) { s.laid.clear(); } const at = POINTS[s.laid.children.length]; act = { kind: 'stone', t: 0, at }; say('Placing a stone.'); };
$('light').onclick = () => { lit = 1 - lit; say(); }; $('play').onclick = () => { location.href = './play.html'; };

// ---- looking round: a drag walks round the person, a pinch or the wheel comes closer. The walls stay behind them --------------------------
const cam = new THREE.PerspectiveCamera(46, 1, 0.02, 80), fingers = new Map(); let gap = 0;
const hold = () => { view.a = Math.max(-1.35, Math.min(1.35, view.a)); view.h = Math.max(-0.05, Math.min(1.15, view.h)); view.r = Math.max(0.75, Math.min(2.6, view.r)); };
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) gap = spread(); };
canvas.onpointermove = e => { const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; if (fingers.size === 2) { const s = spread(); view.r *= gap / s; gap = s; } else if (fingers.size === 1) { view.a += dx * 0.006; view.h += dy * 0.005; } hold(); };
canvas.onpointerup = canvas.onpointercancel = e => fingers.delete(e.pointerId);
canvas.addEventListener('wheel', e => { e.preventDefault(); view.r *= Math.exp(e.deltaY * 0.001); hold(); }, { passive: false });
canvas.onkeydown = e => { const k = { ArrowLeft: ['a', 0.12], ArrowRight: ['a', -0.12], ArrowUp: ['h', 0.08], ArrowDown: ['h', -0.08], '+': ['r', -0.12], '=': ['r', -0.12], '-': ['r', 0.12] }[e.key]; if (k) { e.preventDefault(); view[k[0]] += k[1]; hold(); } };
function look() { const w = innerWidth, h = innerHeight, b = $('choose').getBoundingClientRect(), side = matchMedia('(min-aspect-ratio: 1/1)').matches, fw = side ? b.left : w, fh = side ? h : b.top; const at = V(0, 0.84, 0.42); cam.aspect = w / h; cam.fov = 2 * Math.atan(Math.max(Math.tan(0.4), 0.36 * h / fw)) * 180 / Math.PI;
  cam.position.set(at.x + Math.sin(view.a) * Math.cos(view.h) * view.r, at.y + Math.sin(view.h) * view.r, at.z - Math.cos(view.a) * Math.cos(view.h) * view.r); cam.lookAt(at); cam.setViewOffset(w, h, (w - fw) / 2, (h - fh) / 2, w, h); }
const size = () => R.setSize(innerWidth, innerHeight, false); addEventListener('resize', size); size();

let then = performance.now(); const eyes = V(0, 1.2, -1);
function frame(now) {
  const dt = Math.min(0.1, (now - then) / 1000), t = now / 1000; then = now; row.position.x += (-room.seats[face].x - row.position.x) * (1 - Math.exp(-dt * 7)); look();
  if (act) act.t += dt; const s = room.seats[face]; let beckon = 0, since = null, move = null;
  if (act?.kind === 'wave') { since = act.t; beckon = Math.max(0, Math.min(1, act.t / CALL.raise, (CALL.end - act.t) / CALL.lower)); if (act.t >= CALL.end) { act = null; say(); } }
  if (act?.kind === 'stone') { move = { t: Math.min(act.t, MOVE.end), bowl: WHITE_BOWL.clone().add(V(0, 0.045, 0)), point: pointAt(act.at) }; if (act.t >= MOVE.down && !act.laid) { act.laid = true; const o = set['stone-white'].clone(true); o.position.copy(pointAt(act.at)); s.laid.add(o); } if (act.t >= MOVE.end) { act = null; say(); } }
  eyes.lerp(move ? pointAt('E5').add(V(0, 0.3, -0.1)) : cam.position, 1 - Math.exp(-dt * 5)); carried.visible = false;
  room.seats.forEach((k, i) => { if (!k.body) return; const mine = i === face, r = k.body.pose(t + i * 1.3, mine ? { beckon, since, move, look: eyes } : { look: eyes }); if (mine && r.stone && !act?.laid) { carried.visible = true; carried.position.copy(r.stone); } });
  if (around) { if (Math.abs(lit - bright) > 1e-3) { bright += (lit - bright) * (1 - Math.exp(-dt * 1.5)); around.light(bright, { scene, hemi, sun }); } if (!still.matches) around.tick(dt); }
  R.render(scene, cam);
}
say(); R.setAnimationLoop(frame); window.GROUND = { room, view, to, get act() { return act; }, get around() { return !!around; }, get bright() { return bright; } };
await room.fill(face).then(() => say()).catch(() => say('Could not be loaded. Reload to try again.'));
loadPlace(PLACES[new URLSearchParams(location.search).get('place')] ? new URLSearchParams(location.search).get('place') : 'commons-door').then(p => { room.stand(p); around = p; p.light(0, { scene, hemi, sun }); if (!act) say(); }).catch(e => console.warn('The plain room:', e.message));
for (const i of CAST.keys()) await room.fill(i).then(() => { if (!act) say(); }).catch(() => {});
