// play.js: a game of 9x9 Go against the simple computer player, seen through the player's own eyes. Two places to look from: the seat,
// and close over the board, where it fills the screen and a stone is aimed before it is placed (Wendell, 2026-12-25: "Camera movement
// should have the player be able to inspect the board at as full screen as makes sense for the device they are on and go back and forth",
// "there should be a way for players to know where they are putting their stones on the board in a way that makes sense").
// The rules are src/lib/go, bundled as rules.js. The game is kept on this device after every turn, so it can be picked up or restarted.
import * as THREE from 'three';
import { newGame, play, replay, toPlay, isOver, score, deadStones, chooseTurn } from './rules.js';
import { loadSet, pointAt, HEIGHT, PLACE } from './stone-hand.js';
import { BOARD, STONE, nearestPoint } from './stone.js';
import { firstHand, BEATS, BOWL_AT } from './first-hand.js';
import { loadPlace, PLACES } from './places.js';
import { makeRoom, bowlOf, CAST, WHITE_BOWL, APART } from './room.js';
import { CALL, MOVE } from './opponent.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), KEEP = 'go-9x9-game:', LAST = 'go-9x9-opponent', COLS = 'ABCDEFGHJ';
const still = matchMedia('(prefers-reduced-motion: reduce)'), wait = ms => new Promise(r => setTimeout(r, ms));
const WHY = { occupied: at => `${at} has a stone on it already.`, suicide: at => `A stone at ${at} would be captured right away.`, ko: at => `${at} would retake the stone just captured. Play somewhere else first.`, superko: at => `Playing ${at} would repeat an earlier position, which the rules don't allow.` };

// ---- met: this page as the screen a game is played on, opened by the room you met them in (ground.js). Only that opponent is here; when you
// leave, the room is told how it went. Wendell, 2026-12-26: "not unlike a pokemon battle screen ... at the end of the game they return to
// where they met the NPC". The room hands an unfinished game back in the address after #, for a page that may keep nothing on the device.
const met = CAST.findIndex(c => c.key === new URLSearchParams(location.search).get('met')), tell = o => { if (parent !== window) parent.postMessage({ go: true, ...o }, '*'); else if (o.leave) location.href = './ground.html'; };
const FROM = new URLSearchParams(location.search).get('from') === 'commons' ? 'Commons' : 'room'; // where they met you
const given = (() => { try { return met < 0 ? null : JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { return null; } })();

// ---- the room ------------------------------------------------------------------------------------------------------------------------
const canvas = $('table'), R = new THREE.WebGLRenderer({ canvas, antialias: true }); R.setPixelRatio(Math.min(2, devicePixelRatio)); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd9c4a6); const hemi = new THREE.HemisphereLight(0xf6f1ea, 0xa89a86, 2.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-1.1, 2.4, -0.7); sun.target.position.set(0, 0.7, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 6 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004; scene.add(sun, sun.target);
const set = await loadSet(), top = PLACE.board.y, stones = new Map(), layer = new THREE.Group(); scene.add(layer);
const room = makeRoom(scene, set), live3 = new THREE.Group(); scene.add(live3); // the board and bowls the game is played with
{ const b = set['board-9x9'].clone(true); b.position.copy(PLACE.board); live3.add(b, bowlOf(set, 'black', BOWL_AT), bowlOf(set, 'white', WHITE_BOWL)); }
const carried = set['stone-white'].clone(true); carried.visible = false; scene.add(carried);

// ---- the aim: a see-through stone on the point, a line each way to the edge, and the edge letters lit --------------------------------
const aimAt = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: 0xa3320b, toneMapped: false }), ghosts = {}; aimAt.visible = false; scene.add(aimAt);
const W = BOARD.dx * 8, D = BOARD.dz * 8, flatBox = (w, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.0002, d), glow); m.position.y = top + 0.0004; aimAt.add(m); return m; }, across = flatBox(W, 0.0016), along = flatBox(0.0016, D);
const ring = r => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.0016, 40), new THREE.MeshBasicMaterial({ color: 0xa3320b, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.visible = false; return m; };
const aimRing = ring(STONE.a + 0.0004), last = ring(0.004); aimAt.add(aimRing); scene.add(last); last.material.color.set(0xe8671a);
for (const c of ['black', 'white']) { const g = set['stone-' + c].clone(true); g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.6; o.castShadow = false; } }); ghosts[c] = g; aimAt.add(g); }

// ---- the game ------------------------------------------------------------------------------------------------------------------------
let game = newGame('g'), seed = 1, aim = null, busy = true, hand = null, thinking = 0, sat = null, face = 0, moving = null; const ME = 'black', them = () => CAST[face].name, They = () => { const n = them(); return n[0].toUpperCase() + n.slice(1); };
const keep = () => { try { localStorage.setItem(KEEP + CAST[face].key, JSON.stringify({ id: game.id, seed, turns: game.turns })); } catch { /* a private window keeps nothing; the game still plays */ } };
const kept = (i = face) => { try { const k = JSON.parse(localStorage.getItem(KEEP + CAST[i].key)); if (k?.turns?.length) return { game: replay(k.id, k.turns), seed: k.seed }; } catch { /* a private window */ } return i === met && given?.turns?.length ? { game: replay(given.id, given.turns), seed: given.seed } : null; };
const onBoard = g => { const out = new Map(); g.board.signMap.forEach((row, y) => row.forEach((s, x) => { if (s) out.set(COLS[x] + (BOARD.n - y), s > 0 ? 'black' : 'white'); })); return out; };
function setStone(n, c) { const s = set['stone-' + c].clone(true); s.position.copy(pointAt(n)); s.userData.color = c; stones.set(n, s); layer.add(s); return s; }
function lay(g) { const want = onBoard(g); for (const [n, s] of stones) if (want.get(n) !== s.userData.color) { layer.remove(s); stones.delete(n); } for (const [n, c] of want) if (!stones.has(n)) setStone(n, c); mark(); }
function mark() { const t = game.turns.at(-1); last.visible = t?.move === 'place'; if (last.visible) { last.position.copy(pointAt(t.at)); last.position.y += STONE.h + 0.0004; } }
const tween = (s, f) => still.matches ? (f(1), Promise.resolve()) : new Promise(done => { const t0 = performance.now(); live.add(function step(now) { const u = Math.min(1, (now - t0) / 1000 / s); f(u); if (u === 1) { live.delete(step); done(); } }); });
const live = new Set();
async function lift(names) { const gone = names.map(n => stones.get(n)); names.forEach(n => stones.delete(n)); await tween(0.35, u => gone.forEach(s => { s.position.y = top + STONE.h + 0.03 * u; s.scale.setScalar(1 - u * u); })); gone.forEach(s => layer.remove(s)); }
const taken = g => { const want = onBoard(g); return [...stones].filter(([n, s]) => want.get(n) !== s.userData.color).map(([n]) => n); };
const turnOf = at => ({ color: toPlay(game), turn: game.turns.length + 1, ...(at ? { move: 'place', at } : { move: 'pass' }) });
const mine = () => !busy && !isOver(game) && toPlay(game) === ME;

function say() {
  if (sat == null) return choose();
  const t = game.turns.at(-1), over = isOver(game), n = game.turns.length + 1;
  if (over) { const s = score(game), b = s.black > s.white; $('status').textContent = `${b ? 'You win' : `${They()} wins`} by ${Math.abs(s.black - s.white)}.`; $('aim').textContent = `You ${s.black}, ${them()} ${s.white}. White's score includes 6.5 points for going second.${deadStones(game).length ? ' The faded stones were dead, so they came off first.' : ''}`; }
  else if (busy && toPlay(game) === ME && t) { $('status').textContent = `${They()} ${t.move === 'pass' ? 'passes' : 'is placing a stone'}`; $('aim').textContent = ''; }
  else { $('status').textContent = toPlay(game) === ME ? n === 1 ? 'You play black and go first' : `Your turn, move ${n}` : `${They()} is thinking`; $('aim').textContent = aim ? aim.why ? aim.why : `${aim.at} is open.` : t ? (t.move === 'pass' ? (t.color === ME ? 'You passed.' : `${They()} passed. Pass too and the game ends.`) : `${t.color === ME ? 'You' : They()} played ${t.at}.`) + (toPlay(game) === ME && close < 0.5 ? ' Tap the board to look closer.' : '') : close < 0.5 ? 'Tap the board to look closer.' : 'Tap where two lines cross to aim.'; }
  $('place').textContent = aim && !aim.why ? `Place at ${aim.at}` : 'Place stone'; $('place').disabled = !mine() || !aim || !!aim.why; $('pass').disabled = !mine(); $('again').disabled = !game.turns.length;
  $('view').textContent = goal ? 'Sit back' : 'Look closer'; if (met >= 0) { $('leave').textContent = 'Leave game'; if (over) { $('place').textContent = `Back to the ${FROM}`; $('place').disabled = false; } }
}
function aimTo(at) {
  if (at === (aim?.at ?? null)) return;
  if (!at || !mine()) aim = null; else { const r = play(game, turnOf(at)); aim = { at, why: r.ok ? '' : WHY[r.reason]?.(at) || r.why }; }
  aimAt.visible = !!aim;
  if (aim) { const p = pointAt(at); across.position.z = along.position.z = PLACE.board.z; across.position.z = p.z; along.position.x = p.x; across.position.x = PLACE.board.x; aimRing.position.set(p.x, top + 0.0006, p.z); aimRing.visible = !aim.why; for (const c in ghosts) { ghosts[c].visible = !aim.why && c === ME; ghosts[c].position.copy(p); } }
  say();
}
async function take(at) { // the player's turn, then the computer's
  if (!mine()) return; const r = play(game, turnOf(at)); if (!r.ok) return;
  busy = true; aimTo(null); aim = null; aimAt.visible = false; const round = thinking; last.visible = false; game = r.game; keep(); say();
  if (at) await place(at); if (round !== thinking) return;
  lay(game); await reply(round);
}
async function place(at) {
  const gone = taken(game); if (!hand || still.matches) { if (!stones.has(at)) await drop(at, ME); if (gone.length) await lift(gone); return; }
  const go = hand(at), from = goal ? BEATS.held : 0, to = goal ? BEATS.clear : BEATS.end, rate = goal ? 1.1 : 1.5; let lifted = null;
  await tween((to - from) / rate, u => { const t = from + (to - from) * u; go.pose(t); go.stone.visible = t < BEATS.flat; if (t >= BEATS.flat && !stones.has(at)) { setStone(at, ME); if (gone.length) lifted = lift(gone); } });
  await lifted; rest();
}
async function drop(at, c) { const s = setStone(at, c), y = s.position.y; await tween(0.28, u => { s.position.y = y + 0.04 * (1 - u * u); }); }
async function theirs(at, c) { // the opponent takes a white stone and sets it down; without a body, or with motion turned down, the stone just lands
  const o = room.seats[face].body; if (!o || still.matches) return drop(at, c); const point = pointAt(at), bowl = WHITE_BOWL.clone().add(V(0, 0.045, 0)), round = thinking;
  await tween(MOVE.end / 1.15, u => { const t = MOVE.end * u; moving = u < 1 ? { t, bowl, point } : null; if (t >= MOVE.down && !stones.has(at) && round === thinking) setStone(at, c); }); moving = null;
}
async function reply(round) {
  if (!isOver(game) && toPlay(game) !== ME) { say(); await wait(still.matches ? 300 : 650); if (round !== thinking) return; const t = chooseTurn(game, seed), r = play(game, t); if (!r.ok) throw new Error(r.why); game = r.game; keep();
    if (t.move === 'place') { say(); await theirs(t.at, t.color); if (round !== thinking) return; const gone = taken(game); if (gone.length) await lift(gone); if (round !== thinking) return; } lay(game); }
  busy = false; mark(); say(); if (isOver(game)) fade(deadStones(game));
}
// the dead stones stay where they were played, faded, so the count can be followed on the board
function fade(names) { for (const n of names) stones.get(n)?.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.45; o.castShadow = false; } }); }
function start(g, s) { thinking++; live.clear(); game = g; seed = s; aim = null; aimAt.visible = false; moving = null; busy = true; layer.clear(); stones.clear(); rest(); lay(game); reply(thinking); }
const fresh = () => { const s = 1 + Math.floor(Math.random() * 1e6); start(newGame(`go-${Date.now().toString(36)}`), s); keep(); };
function ask(title, text, yes, no) { $('ask-title').textContent = title; $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask-no').textContent = no; const d = $('ask'); d.showModal(); return new Promise(r => { $('ask-yes').onclick = () => { d.close(); r('yes'); }; $('ask-no').onclick = () => { d.close(); r('no'); }; d.oncancel = () => r('closed'); }); }

// ---- the hands: drawn while they work, and resting on the table when seen from the seat --------------------------------------------------
let current = null;
function rest() { if (current) { current.go.pose(0); current.go.stone.visible = false; } showHands(); }
function showHands() { if (!current) return; const on = sat != null && sitting === 1 && (busy && live.size > 0 && !moving || close < 0.5); current.person.holder.visible = on; current.go.group.visible = on; }
async function hands() {
  const [{ loadPerson }, { swapHands }, HC] = await Promise.all([import('/live/sect-courts/foundry/people/people.js'), import('/live/sect-courts/foundry/people/handswap.js'), import('/handcraft/handcraft.js')]);
  const p = await loadPerson('sect-woman-b', { height: HEIGHT }); await swapHands(p); const bank = await HC.loadBank(p.key); scene.add(p.holder); p.holder.updateMatrixWorld(true);
  const make = at => {
    if (current) { scene.remove(current.go.group); current.go.group.traverse(o => { if (o.isMesh && !o.frustumCulled) { o.geometry.dispose(); o.material.dispose(); } }); }
    const go = firstHand(p, bank, set, { point: at, stones: [...stones].filter(([n]) => n !== at).map(([n, s]) => [n, s.userData.color]) });
    for (const o of go.group.children) if (o !== go.stone && o.frustumCulled) o.visible = false; // the page draws the board, the bowl and the stones already down
    scene.add(go.group); current = { go, person: p }; go.group.visible = p.holder.visible = true; return go;
  };
  make('E5'); rest(); hand = make;
}

// ---- the two places to look from ---------------------------------------------------------------------------------------------------------
const cam = new THREE.PerspectiveCamera(50, 1, 0.02, 80), spot = (at, to, f, half) => ({ p: at, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, to, V(0, 1, 0))), f, own: f, half }), mixAt = (a, b, u) => ({ p: a.p.clone().lerp(b.p, u), q: a.q.clone().slerp(b.q, u), f: a.f + (b.f - a.f) * u });
// across the row; at the table, with the opponent's face and the board both in view; and over the board. half: metres kept each side at one metre away
const placeKey = new URLSearchParams(location.search).get('place') || 'commons-door', eye = PLACES[placeKey]?.eye || { from: [0.62, 1.36, -1.45], to: [0, 0.79, 0.4], f: 38 }, stood = spot(V(...eye.from), V(...eye.to), eye.f, 0.3), chair = PLACES[placeKey]?.sit || { from: [-0.03, 1.29, -0.42], to: [-0.03, 0.88, 0.3], f: 64 }, seat = spot(V(...chair.from), V(...chair.to), chair.f, 0.5), over = { p: V(), q: new THREE.Quaternion(), f: 26 }; let close = 0, goal = 0, sitting = 0, slide = 0, free = { x: 0, y: 0, w: 1, h: 1 };
{ const m = new THREE.Matrix4(); over.q.setFromRotationMatrix(m.lookAt(V(0, 1, 0), V(), V(0, 0, 1))); }
const edges = [...COLS].map((c, i) => ({ t: c, x: PLACE.board.x - (i - 4) * BOARD.dx, z: PLACE.board.z - D / 2 - 0.0195 })).concat(Array.from({ length: 9 }, (_, i) => ({ t: String(i + 1), x: PLACE.board.x + W / 2 + 0.0195, z: PLACE.board.z + (i - 4) * BOARD.dz })));
for (const e of edges) { e.el = document.createElement('span'); e.el.textContent = e.t; $('edges').append(e.el); }
function fit() {
  const w = innerWidth, h = innerHeight, b = $(sat == null ? 'choose' : 'bar').getBoundingClientRect(), side = matchMedia('(min-aspect-ratio: 1/1)').matches; free = side ? { x: 0, y: 0, w: b.left, h } : { x: 0, y: 0, w, h: b.top };
  R.setSize(w, h, false); cam.aspect = w / h;
  const need = { w: W + 0.028 + 0.034, d: D + 0.028 + 0.034 }, per = Math.max(need.w / free.w, need.d / free.h), dist = per * h / (2 * Math.tan(over.f * Math.PI / 360)); // metres a pixel, then how far up that is
  const cx = PLACE.board.x + 0.008, cz = PLACE.board.z - 0.008, dx = (free.x + free.w / 2 - w / 2) * per, dy = (free.y + free.h / 2 - h / 2) * per; over.p.set(cx + dx, top + dist, cz + dy);
  for (const v of [stood, seat]) v.f = 2 * Math.atan(Math.max(Math.tan(v.own * Math.PI / 360), v.half * h / free.w)) * 180 / Math.PI; look();
}
const ease = u => u * u * (3 - 2 * u), px = v => { const q = v.clone().project(cam); return { x: (q.x + 1) / 2 * innerWidth, y: (1 - q.y) / 2 * innerHeight }; };
function look() { const u = ease(close), a = mixAt(stood, seat, ease(sitting)), b = mixAt(a, over, u); cam.position.copy(b.p); cam.position.x += slide; cam.quaternion.copy(b.q); cam.fov = b.f; cam.setViewOffset(innerWidth, innerHeight, (innerWidth / 2 - free.x - free.w / 2) * (1 - u), (innerHeight / 2 - free.y - free.h / 2) * (1 - u), innerWidth, innerHeight); cam.updateMatrixWorld(true);
  const show = close > 0.98; $('edges').hidden = !show; if (show) for (const e of edges) { const s = px(V(e.x, top, e.z)); e.el.style.transform = `translate(${s.x}px,${s.y}px)`; } }
function go(to) { if (goal === to) return; goal = to; if (!to) aimTo(null); if (still.matches) close = to; say(); look(); showHands(); }

// ---- choosing who to play: the row, one opponent in front of you calling you over ----------------------------------------------------
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (turning to someone and sitting down are two steps)
const picks = CAST.map((c, i) => { const b = document.createElement('button'); b.className = 'ub-button'; b.textContent = c.name.replace('the ', ''); b.onclick = () => turnTo(i); $('names').append(b); return b; });
function choose() { const k = kept(), on = k && !isOver(k.game); $('who').textContent = 'Choose your opponent'; $('call').textContent = !room.seats[face].body ? `${They()} is on the way.` : on ? `Your game with ${them()} is at move ${k.game.turns.length + 1}.` : `${They()} is calling you over.`; $('sit').textContent = on ? 'Continue your game' : `Play ${them()}`; picks.forEach((b, i) => b.setAttribute('aria-pressed', i === face)); }
function turnTo(i) { if (sat != null || i < 0 || i >= CAST.length) return; face = i; room.fill(i).then(say).catch(() => {}); if (still.matches) slide = room.seats[i].x; say(); look(); }
function show() { $('choose').hidden = sat != null; $('bar').hidden = sat == null; live3.visible = layer.visible = sat != null; last.visible = false; room.sitAt(sat); if (sat == null) room.seats.forEach((s, i) => { const k = kept(i); s.laid.clear(); if (k && !isOver(k.game)) for (const [n, c] of onBoard(k.game)) { const o = set['stone-' + c].clone(true); o.position.copy(pointAt(n)); s.laid.add(o); } }); fit(); showHands(); }
function sitDown() { if (sat != null) return; sat = face; slide = 0; try { localStorage.setItem(LAST, CAST[face].key); } catch { /* not kept */ } show(); if (still.matches) sitting = 1; const k = kept(); k && !isOver(k.game) ? start(k.game, k.seed) : fresh(); $('view').focus({ preventScroll: true }); }
function standUp() { thinking++; live.clear(); moving = null; aim = null; aimAt.visible = false; carried.visible = false; busy = true; goal = 0; if (still.matches) close = sitting = 0; sat = null; slide = room.seats[face].x; show(); say(); look(); $('sit').focus({ preventScroll: true }); }

// ---- touch, mouse, wheel and keys ------------------------------------------------------------------------------------------------------------
const ray = new THREE.Raycaster(), plane = new THREE.Plane(V(0, 1, 0), -top), fingers = new Map(); let gap = 0, pinched = false, from = null;
function under(e) { ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), cam); const h = ray.ray.intersectPlane(plane, V()); return h && nearestPoint(PLACE.board.x - h.x, h.z - PLACE.board.z); }
function tapRow(e) { ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), cam); const h = ray.ray.intersectPlane(new THREE.Plane(V(0, 0, 1), -0.4), V()); if (!h) return; const i = Math.round(-h.x / APART); if (i === face) sitDown(); else turnTo(i); }
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
let swipe = null;
canvas.addEventListener('pointerdown', e => { if (sat == null) { swipe = { x: e.clientX, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); return; } canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e); if (fingers.size === 2) { gap = spread(); pinched = true; aimTo(null); return; } if (fingers.size > 2) return; pinched = false; const at = under(e); from = { at, was: aim?.at }; if (goal && close > 0.9) aimTo(at); });
canvas.addEventListener('pointermove', e => { if (sat == null) return; if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e); if (fingers.size === 2) { const s = spread() / gap; if (s > 1.15) go(1); if (s < 0.87) go(0); return; } if (pinched || !goal || close < 0.9) return; if (e.pointerType === 'mouse' ? !(aim && picked && !fingers.size) : fingers.size) aimTo(under(e)); });
let picked = false; // a mouse that has clicked a point leaves the aim there until it clicks another
const up = e => { if (sat == null) { const d = swipe ? e.clientX - swipe.x : 0; if (swipe && e.type === 'pointerup') { if (Math.abs(d) > 40) turnTo(face + (d < 0 ? 1 : -1)); else tapRow(e); } swipe = null; return; } fingers.delete(e.pointerId); if (e.type === 'pointercancel' || pinched || fingers.size) return; const at = under(e); if (!goal) { if (from?.at && at) go(1); return; } if (close < 0.9) return;
  if (at && from?.at === at && from.was === at && aim && !aim.why && (e.pointerType !== 'mouse' || picked)) { picked = false; take(at); return; } picked = e.pointerType === 'mouse' && !!at; aimTo(at); };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !picked) aimTo(null); });
canvas.addEventListener('wheel', e => { e.preventDefault(); if (sat != null && Math.abs(e.deltaY) > 4) go(e.deltaY < 0 ? 1 : 0); }, { passive: false });
addEventListener('keydown', e => { if ($('ask').open) return; if (sat == null) { if (e.key === 'ArrowRight') turnTo(face + 1); else if (e.key === 'ArrowLeft') turnTo(face - 1); return; } if (e.target.closest?.('button') && !e.key.startsWith('Arrow') && e.key !== 'Escape') return; const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (step) { e.preventDefault(); go(1); picked = true; const at = aim?.at || 'E5', c = Math.max(0, Math.min(8, COLS.indexOf(at[0]) + (aim ? step[0] : 0))), r = Math.max(1, Math.min(9, +at[1] + (aim ? step[1] : 0))); aimTo(COLS[c] + r); }
  else if (e.key === 'Enter' && aim && !aim.why) { e.preventDefault(); take(aim.at); } else if (e.key === 'Escape') go(0); });
$('place').onclick = () => { if (met >= 0 && isOver(game)) return leave(); if (aim && !aim.why) { picked = false; take(aim.at); } }; $('pass').onclick = () => take(null); $('view').onclick = () => go(goal ? 0 : 1);
$('again').onclick = async () => { if (isOver(game) || await ask('Start a new game?', `This clears the board and the ${game.turns.length} ${game.turns.length === 1 ? 'move' : 'moves'} played.`, 'New game', 'Keep playing') === 'yes') fresh(); };
$('sit').onclick = sitDown; $('leave').onclick = () => met < 0 ? standUp() : leave();
function leave() { const s = isOver(game) ? score(game) : null; tell({ leave: true, result: s && s.black - s.white, kept: s ? null : { id: game.id, seed, turns: game.turns } }); }
addEventListener('resize', fit); { const o = new ResizeObserver(fit); o.observe($('bar')); o.observe($('choose')); }

// the people: the one you face calls you over, then waits (leaning in to play, they look a little up, so the face is seen); once you sit they watch the board, or you
function people(t, dt) {
  room.seats.forEach((s, i) => { if (!s.body || close === 1 && !moving || sat != null && i !== sat) return; const calling = sat == null && i === face && !still.matches && (s.since = s.since ?? t, s.at = (t - s.since) % (CALL.end + 1.6), s.at < CALL.end - CALL.lower); if (sat != null || i !== face) s.since = null; s.call = Math.max(0, Math.min(1, s.call + (calling ? dt / CALL.raise : -dt / CALL.lower)));
    const mv = i === sat ? moving : null, look = sat == null || !(moving || toPlay(game) !== ME) ? cam.getWorldPosition(V()) : pointAt('E5').add(V(0, moving ? 0.3 : 0, moving ? -0.1 : 0)); s.eyes = (s.eyes || look.clone()).lerp(look, 1 - Math.exp(-dt * 5)); const r = s.body.pose(t + i * 1.3, { beckon: still.matches && sat == null && i === face ? 1 : s.call, since: still.matches ? null : s.at, look: s.eyes, move: mv }); if (i === sat) { carried.visible = !!r.stone; if (r.stone) carried.position.copy(r.stone); } });
}

// ---- each frame ------------------------------------------------------------------------------------------------------------------------------
// the light of the place follows the game: dull as you arrive, warmer with every stone, and fully lit only if you win
let around = null, spiritNow = 0, shown = null;
const ends = new WeakMap(), won = () => { if (!ends.has(game)) { const k = score(game); ends.set(game, k.black > k.white); } return ends.get(game); };
const spirit = () => sat == null ? 0 : isOver(game) ? (won() ? 1 : 0.35) : Math.min(0.75, game.turns.length / 50);
let then = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - then) / 1000); then = now; if (close !== goal) { close = goal > close ? Math.min(1, close + dt / 0.7) : Math.max(0, close - dt / 0.7); look(); showHands(); if (close === goal) say(); }
  const s1 = sat == null ? 0 : 1, sx = sat == null ? room.seats[face].x : 0; if (sitting !== s1 && close === 0) { sitting = s1 > sitting ? Math.min(1, sitting + dt / 1.1) : Math.max(0, sitting - dt / 0.8); look(); if (sitting === 1) showHands(); } if (Math.abs(slide - sx) > 1e-4) { slide += (sx - slide) * (1 - Math.exp(-dt * 7)); look(); }
  for (const f of [...live]) f(now);
  people(now / 1000, dt);
  if (around) { const to = shown ?? spirit(); if (Math.abs(to - spiritNow) > 1e-3) { spiritNow += (to - spiritNow) * (1 - Math.exp(-dt * 1.5)); around.light(spiritNow, { scene, hemi, sun }); } if (!still.matches) around.tick(dt); }
  for (const e of edges) e.el.className = aim && aim.at.includes(e.t) ? 'on' : ''; const tag = $('tag'); tag.hidden = !aim || close < 0.98; if (!tag.hidden) { const s = px(pointAt(aim.at)); tag.textContent = aim.at; tag.className = aim.why ? 'no' : ''; const w = tag.offsetWidth, y = s.y - 78 < 4 ? s.y + 44 : s.y - 78; tag.style.transform = `translate(${Math.max(4, Math.min(innerWidth - w - 4, s.x - w / 2))}px,${y}px)`; }
  R.render(scene, cam);
}
{ let k = null; try { k = localStorage.getItem(LAST); } catch { /* none kept */ } const i = CAST.findIndex(c => c.key === k); face = met >= 0 ? met : i < 0 ? 1 : i; slide = room.seats[face].x; }
if (met >= 0) { sitDown(); sitting = 1; look(); } else { show(); say(); } R.setAnimationLoop(frame);
window.GO = { get game() { return game; }, get aim() { return aim; }, get close() { return close; }, get sitting() { return sitting; }, get busy() { return busy; }, get hand() { return !!hand; }, get here() { return room.seats.map(s => !!s.body); }, px: at => px(pointAt(at)), turnTo, room, ready: true };
// the one in front first, then the rest, then your own hands; the game plays without any of them
await room.fill(face).then(say).catch(e => console.warn('No opponent drawn:', e.message));
if (met < 0) for (const i of CAST.keys()) await room.fill(i).then(say).catch(() => {});
hands().catch(e => console.warn('Playing without the hands:', e.message));
const set3 = loadPlace(placeKey).then(p => { room.stand(p); around = p; p.light(0, { scene, hemi, sun }); window.GO.place = p; window.GO.glow = () => spiritNow; window.GO.show = u => { shown = spiritNow = u; p.light(u, { scene, hemi, sun }); }; }).catch(e => console.warn('Playing in the plain room:', e.message));
set3.then(() => requestAnimationFrame(() => requestAnimationFrame(() => tell({ ready: true })))); // the curtain goes up on a finished picture
