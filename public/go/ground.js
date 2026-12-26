// ground.js: the room you meet the Go players in. You walk about in first person, walk up to someone and ask to play; the screen cuts to
// black and the game opens on a screen of its own; when it ends you are back where you met them.
// Wendell, 2026-12-26, on go-ground-look-1: "What I'm imagining is not unlike a pokemon battle screen. These people will ask the NPCs to play
// go the screen will cut to black and open on a separate screen at the end of the game they return to where they met the NPC. Right now it
// seems like the room will be crowded with NPCs sitting a go boards in the room". And in chat: "I don't have a link to being able to walk around them".
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (walking up and asking are two steps)
import * as THREE from 'three';
import { loadSet } from './stone-hand.js';
import { loadPlace, PLACES } from './places.js';
import { makeRoom, CAST, FLOOR, APART } from './room.js';
const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), still = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('table'), R = new THREE.WebGLRenderer({ canvas, antialias: true }); R.setPixelRatio(Math.min(2, devicePixelRatio)); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd9c4a6); const hemi = new THREE.HemisphereLight(0xf6f1ea, 0xa89a86, 2.1), sun = new THREE.DirectionalLight(0xfff0d8, 2.2), SUN = V(-2.2, 4.8, -1.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 12 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.01; scene.add(hemi, sun, sun.target);
const room = makeRoom(scene, await loadSet()), row = room.seats[0].g.parent; row.position.x = APART * (CAST.length - 1) / 2; for (const s of room.seats) s.g.visible = false; // the tables are for the game's own screen
// where each of them stands, and which way they look until you come near (degrees; 180 is into the room from the door)
const SPOTS = { 'vsix-joiner': [0.95, 1.5, 200], 'sect-woman-c': [-2.3, -0.4, 90], 'sect-man-a': [-0.75, 5, 180] };
const folk = CAST.map(who => ({ who, x: SPOTS[who.key][0], z: SPOTS[who.key][1], own: SPOTS[who.key][2] * Math.PI / 180, body: null, kept: null, line: '' }));
const NEAR = 1.9, HINT = () => matchMedia('(hover: hover)').matches ? 'Use the arrow keys to walk and turn. Drag to look.' : 'Use the stick to walk. Drag to look.', cap = n => n[0].toUpperCase() + n.slice(1);
let face = null, lit = 0, bright = 0, around = null, busy = null; // busy: the one you are playing
function say() {
  const f = folk[face]; $('invite').disabled = !f || !!busy; $('invite').textContent = f?.kept ? 'Continue your game' : f?.line.startsWith('You ') ? 'Play again' : 'Ask for a game of Go'; $('light').disabled = !around || !!busy; $('light').textContent = lit ? 'Dim the room' : 'Light the room';
  $('who').textContent = !around ? 'Loading the room.' : f ? cap(f.who.name) : 'Walk up to someone'; $('call').textContent = f ? f.line || (f.kept ? `You stopped at move ${f.kept.turns.length + 1}.` : 'Ready for a game of Go.') : HINT();
}
$('light').onclick = () => { lit = 1 - lit; say(); };

// ---- the game's own screen: a nod, a cut to black, the game, black again, and the room just as you left it ------------------------------------
const wait = ms => new Promise(r => setTimeout(r, ms)), black = (on, text = '') => { if (text) $('black').firstElementChild.textContent = text; $('black').classList.toggle('on', on); return wait(still.matches ? 30 : 480); };
let heard = null; addEventListener('message', e => { if (e.source === $('game').contentWindow && e.data?.go) heard?.(e.data); });
$('invite').onclick = async () => {
  const f = folk[face]; if (!f || busy) return; busy = f; f.line = ''; say(); if (!still.matches && f.body.byName.Yes) { f.body.play('Yes'); await wait(900); }
  await black(true, `${cap(f.who.name)} sits down to play.`); R.setAnimationLoop(null); const G = $('game'); let end = null;
  const opened = new Promise(ok => { heard = m => { if (m.ready) ok(true); if (m.failed) ok(false); if (m.leave) { ok(true); end(m); } }; setTimeout(() => ok(false), 60000); }), over = new Promise(ok => { end = ok; });
  G.src = `./play.html?met=${f.who.key}#${encodeURIComponent(JSON.stringify(f.kept))}`; G.hidden = false; const ok = await opened;
  let m = { result: null, kept: f.kept }; if (ok) { await black(false); G.focus(); m = await over; await black(true, ' '); }
  heard = null; G.hidden = true; G.src = 'about:blank'; f.kept = m.kept?.turns?.length ? m.kept : null;
  f.line = !ok ? 'The game stopped loading. Ask again to retry.' : m.result == null ? '' : m.result > 0 ? `You won by ${m.result} points.` : `You lost by ${-m.result} points.`;
  f.body.play('Idle_Loop'); keys.clear(); busy = null; then = performance.now(); R.setAnimationLoop(frame); say(); await black(false); canvas.focus({ preventScroll: true });
};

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
const free = (x, z) => { if (Math.hypot(x, z) > FAR - 0.5) return false; for (const f of folk) if (Math.hypot(x - f.x, z - f.z) < 0.28 + BODY) return false;
  for (let i = cell(x - BODY); i <= cell(x + BODY); i++) for (let j = cell(z - BODY); j <= cell(z + BODY); j++) if (i >= 0 && j >= 0 && i < N && j < N && shut[j * N + i]) return false; return true; };

// ---- walking and looking. The stick or the keys walk; a drag anywhere else turns your head ------------------------------------------------
const cam = new THREE.PerspectiveCamera(60, 1, 0.03, 80), me = { x: 0, z: -1.8, yaw: 0, tilt: -0.12, vx: 0, vz: 0 }, push = { x: 0, y: 0 }, keys = new Set(); let drag = null, grip = null; // yaw 0 looks along +z, toward the door
canvas.onpointerdown = e => { if (drag) return; canvas.setPointerCapture(e.pointerId); drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
canvas.onpointermove = e => { if (drag?.id !== e.pointerId) return; me.yaw += (e.clientX - drag.x) * 0.0055; me.tilt = Math.max(-1.2, Math.min(0.9, me.tilt + (e.clientY - drag.y) * 0.0045)); drag.x = e.clientX; drag.y = e.clientY; };
canvas.onpointerup = canvas.onpointercancel = e => { if (drag?.id === e.pointerId) drag = null; };
const stick = $('stick'), knob = $('knob'), lean = e => { const b = stick.getBoundingClientRect(), r = b.width / 2 - 20; let x = (e.clientX - b.left - b.width / 2) / r, y = (e.clientY - b.top - b.height / 2) / r; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } push.x = x; push.y = -y; knob.style.transform = `translate(${x * r}px, ${y * r}px)`; };
stick.onpointerdown = e => { if (grip != null) return; grip = e.pointerId; stick.setPointerCapture(grip); lean(e); }; stick.onpointermove = e => { if (e.pointerId === grip) lean(e); };
stick.onpointerup = stick.onpointercancel = e => { if (e.pointerId !== grip) return; grip = null; push.x = push.y = 0; knob.style.transform = ''; };
const WALK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, w: 1, a: 1, s: 1, d: 1 }, key = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;
addEventListener('keydown', e => { const k = key(e); if (busy || !WALK[k] || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); keys.add(k); }); addEventListener('keyup', e => keys.delete(key(e))); addEventListener('blur', () => keys.clear());
function walk(dt) {
  const on = (...k) => k.some(x => keys.has(x)) ? 1 : 0; me.yaw += (on('ArrowLeft') - on('ArrowRight')) * 1.9 * dt;
  let f = push.y + on('ArrowUp', 'w') - on('ArrowDown', 's'), r = push.x + on('d') - on('a'); const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
  const sn = Math.sin(me.yaw), cs = Math.cos(me.yaw), k = still.matches ? 1 : 1 - Math.exp(-dt * 10); // your right hand is -x when you face the door
  me.vx += ((sn * f - cs * r) * 1.5 - me.vx) * k; me.vz += ((cs * f + sn * r) * 1.5 - me.vz) * k;
  const nx = me.x + me.vx * dt, nz = me.z + me.vz * dt; if (free(nx, nz)) { me.x = nx; me.z = nz; } else if (free(nx, me.z)) me.x = nx; else if (free(me.x, nz)) me.z = nz; else if (!slide(dt)) me.vx = me.vz = 0;
}
// stopped by something round: go along it, whichever way is nearer to where you were heading
function slide(dt) { const v = Math.hypot(me.vx, me.vz), a = Math.atan2(me.vx, me.vz); if (v < 0.05) return false; for (const d of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) { const s = v * Math.cos(d) * dt, x = me.x + Math.sin(a + d) * s, z = me.z + Math.cos(a + d) * s; if (free(x, z)) { me.x = x; me.z = z; return true; } } return false; }
function look() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.fov = Math.min(84, Math.max(58, 2 * Math.atan(Math.tan(0.46) / cam.aspect) * 180 / Math.PI)); cam.updateProjectionMatrix(); cam.position.set(me.x, FLOOR + 1.58, me.z); cam.lookAt(me.x + Math.sin(me.yaw) * Math.cos(me.tilt), FLOOR + 1.58 + Math.sin(me.tilt), me.z + Math.cos(me.yaw) * Math.cos(me.tilt)); }
const size = () => R.setSize(innerWidth, innerHeight, false); addEventListener('resize', size); size();

let then = performance.now(); const near = f => Math.atan2(Math.sin(f), Math.cos(f));
function frame(now) {
  const dt = Math.min(0.1, (now - then) / 1000); then = now; if (!busy) walk(dt); look();
  { const g = 0.25, x = Math.round(me.x / g) * g, z = Math.round(me.z / g) * g; sun.target.position.set(x, FLOOR, z); sun.position.copy(sun.target.position).add(SUN); } // the shadows are drawn round you
  // the one you can ask: near, and in front of you. They turn to you as you come close
  let best = null, d0 = 9; folk.forEach((f, i) => { if (!f.body) return; const d = Math.hypot(me.x - f.x, me.z - f.z), to = Math.atan2(me.x - f.x, me.z - f.z), a = Math.abs(near(Math.atan2(f.x - me.x, f.z - me.z) - me.yaw)); if (d < NEAR && a < 0.75 && d < d0) { best = i; d0 = d; }
    f.turn = f.turn ?? f.own; const want = near((d < NEAR + 0.6 ? to : f.own) - f.turn); if (d < NEAR + 0.6 && Math.abs(want) < 0.5 && !f.moving) { /* close enough to facing you */ } else { f.moving = Math.abs(want) > 0.05; f.turn += Math.sign(want) * Math.min(Math.abs(want), 2.2 * dt); } f.body.holder.rotation.y = f.turn; f.body.update(dt); });
  if (best !== face && !busy) { if (face != null) folk[face].line = ''; face = best; say(); }
  if (around) { if (Math.abs(lit - bright) > 1e-3) { bright += (lit - bright) * (1 - Math.exp(-dt * 1.5)); around.light(bright, { scene, hemi, sun }); } if (!still.matches) around.tick(dt); }
  R.render(scene, cam);
}
say(); R.setAnimationLoop(frame); window.GROUND = { room, me, free, folk, shut, N, say, get face() { return face; }, get busy() { return !!busy; }, get around() { return !!around; }, get bright() { return bright; } };
const want = new URLSearchParams(location.search).get('place');
loadPlace(PLACES[want] ? want : 'commons-door', { whole: true }).then(p => { room.stand(p); close(p.group); around = p; p.light(bright, { scene, hemi, sun }); say(); }).catch(e => { console.warn('The plain room:', e.message); around = { light() {}, tick() {} }; say(); });
const { loadPerson } = await import('/live/sect-courts/foundry/people/people.js');
for (const f of folk) await loadPerson(f.who.key, { height: f.who.height }).then(p => { p.holder.position.set(f.x, FLOOR, f.z); p.holder.rotation.y = f.own; p.holder.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } }); p.play('Idle_Loop'); scene.add(p.holder); f.body = p; }).catch(e => console.warn(f.who.name, 'is not here:', e.message));
