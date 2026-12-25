// play.js: a game of 9x9 Go against the simple computer player, seen through the player's own eyes. Two places to look from: the seat,
// and close over the board, where it fills the screen and a stone is aimed before it is placed (Wendell, 2026-12-25: "Camera movement
// should have the player be able to inspect the board at as full screen as makes sense for the device they are on and go back and forth",
// "there should be a way for players to know where they are putting their stones on the board in a way that makes sense").
// The rules are src/lib/go, bundled as rules.js. The game is kept on this device after every turn, so it can be picked up or restarted.
import * as THREE from 'three';
import { newGame, play, replay, toPlay, isOver, score, chooseTurn } from './rules.js';
import { loadSet, pointAt, heap, HEIGHT, PLACE } from './stone-hand.js';
import { BOARD, STONE, nearestPoint } from './stone.js';
import { firstHand, BEATS, EYE, BOWL_AT } from './first-hand.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), KEEP = 'go-9x9-game', COLS = 'ABCDEFGHJ';
const still = matchMedia('(prefers-reduced-motion: reduce)'), wait = ms => new Promise(r => setTimeout(r, ms)), Name = c => c === 'black' ? 'Black' : 'White';
const WHY = { occupied: at => `${at} has a stone on it already.`, suicide: at => `A stone at ${at} would be captured right away.`, ko: at => `${at} would retake the stone White just captured. Play somewhere else first.`, superko: at => `Playing ${at} would repeat an earlier position, which the rules don't allow.` };

// ---- the room ------------------------------------------------------------------------------------------------------------------------
const canvas = $('table'), R = new THREE.WebGLRenderer({ canvas, antialias: true }); R.setPixelRatio(Math.min(2, devicePixelRatio)); R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd9c4a6); scene.add(new THREE.HemisphereLight(0xf6f1ea, 0xa89a86, 2.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-0.9, 2.4, 2); sun.target.position.set(0, 0.7, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -0.9, right: 0.9, top: 0.9, bottom: -0.9, near: 0.5, far: 6 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004; scene.add(sun, sun.target);
{ const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, PLACE.table.thick, 0.62), new THREE.MeshStandardMaterial({ color: 0x7d5a40, roughness: 0.7 })); m.position.set(0, PLACE.top - PLACE.table.thick / 2, 0.2); m.receiveShadow = true; scene.add(m); }
const set = await loadSet(), top = PLACE.board.y, stones = new Map(), layer = new THREE.Group(); scene.add(layer);
{ const b = set['board-9x9'].clone(true); b.position.copy(PLACE.board); scene.add(b); }
const bowl = new THREE.Group(); { const b = set.bowl.clone(true); b.position.copy(BOWL_AT); bowl.add(b); for (const o of heap(0, 0.01)) { const s = set['stone-black'].clone(true); s.position.copy(o.p).add(BOWL_AT); s.quaternion.copy(o.q); bowl.add(s); } scene.add(bowl); }

// ---- the aim: a see-through stone on the point, a line each way to the edge, and the edge letters lit --------------------------------
const aimAt = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: 0xa3320b, toneMapped: false }), ghosts = {}; aimAt.visible = false; scene.add(aimAt);
const W = BOARD.dx * 8, D = BOARD.dz * 8, flatBox = (w, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.0002, d), glow); m.position.y = top + 0.0004; aimAt.add(m); return m; }, across = flatBox(W, 0.0016), along = flatBox(0.0016, D);
const ring = r => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.0016, 40), new THREE.MeshBasicMaterial({ color: 0xa3320b, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.visible = false; return m; };
const aimRing = ring(STONE.a + 0.0004), last = ring(0.004); aimAt.add(aimRing); scene.add(last); last.material.color.set(0xe8671a);
for (const c of ['black', 'white']) { const g = set['stone-' + c].clone(true); g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.6; o.castShadow = false; } }); ghosts[c] = g; aimAt.add(g); }

// ---- the game ------------------------------------------------------------------------------------------------------------------------
let game = newGame('g'), seed = 1, aim = null, busy = true, hand = null, thinking = 0; const ME = 'black';
const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify({ id: game.id, seed, turns: game.turns })); } catch { /* a private window keeps nothing; the game still plays */ } };
const kept = () => { try { const k = JSON.parse(localStorage.getItem(KEEP)); return k?.turns?.length ? { game: replay(k.id, k.turns), seed: k.seed } : null; } catch { return null; } };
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
  const t = game.turns.at(-1), over = isOver(game), n = game.turns.length + 1;
  if (over) { const s = score(game), b = s.black > s.white; $('status').textContent = `${b ? 'You win' : 'White wins'} by ${Math.abs(s.black - s.white)}.`; $('aim').textContent = `Black ${s.black}, White ${s.white}. White's score includes 6.5 points for going second.`; }
  else { $('status').textContent = toPlay(game) === ME ? n === 1 ? 'You play black' : `Your turn, move ${n}` : 'White is thinking'; $('aim').textContent = aim ? aim.why ? aim.why : `${aim.at} is open.` : t ? (t.move === 'pass' ? (t.color === ME ? 'You passed.' : 'White passed. Pass too and the game ends.') : `${Name(t.color)} played ${t.at}.`) + (toPlay(game) === ME && close < 0.5 ? ' Tap the board to look closer.' : '') : close < 0.5 ? 'Tap the board to look closer.' : 'Touch a point to aim, then place your stone.'; }
  $('place').textContent = aim && !aim.why ? `Place at ${aim.at}` : 'Place stone'; $('place').disabled = !mine() || !aim || !!aim.why; $('pass').disabled = !mine(); $('again').disabled = !game.turns.length;
  $('view').textContent = goal ? 'Sit back' : 'Look closer';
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
async function reply(round) {
  if (!isOver(game) && toPlay(game) !== ME) { say(); await wait(still.matches ? 300 : 650); if (round !== thinking) return; const t = chooseTurn(game, seed), r = play(game, t); if (!r.ok) throw new Error(r.why); game = r.game; keep();
    if (t.move === 'place') { await drop(t.at, t.color); if (round !== thinking) return; const gone = taken(game); if (gone.length) await lift(gone); if (round !== thinking) return; } lay(game); }
  busy = false; mark(); say();
}
function start(g, s) { thinking++; live.clear(); game = g; seed = s; aim = null; aimAt.visible = false; busy = true; layer.clear(); stones.clear(); rest(); lay(game); reply(thinking); }
const fresh = () => { const s = 1 + Math.floor(Math.random() * 1e6); start(newGame(`go-${Date.now().toString(36)}`), s); keep(); };
function ask(title, text, yes, no) { $('ask-title').textContent = title; $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask-no').textContent = no; const d = $('ask'); d.showModal(); return new Promise(r => { $('ask-yes').onclick = () => { d.close(); r('yes'); }; $('ask-no').onclick = () => { d.close(); r('no'); }; d.oncancel = () => r('closed'); }); }

// ---- the hands: drawn while they work, and resting on the table when seen from the seat --------------------------------------------------
let current = null;
function rest() { if (current) { current.go.pose(0); current.go.stone.visible = false; } showHands(); }
function showHands() { if (!current) return; const on = busy && live.size > 0 || close < 0.5; current.person.holder.visible = on; current.go.group.visible = on; }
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
const cam = new THREE.PerspectiveCamera(EYE.fov, 1, 0.02, 30), seat = { p: EYE.at.clone(), q: new THREE.Quaternion(), f: EYE.fov }, over = { p: V(), q: new THREE.Quaternion(), f: 26 }; let close = 0, goal = 0, free = { x: 0, y: 0, w: 1, h: 1 };
{ const m = new THREE.Matrix4(); seat.q.setFromRotationMatrix(m.lookAt(EYE.at, EYE.to, V(0, 1, 0))); over.q.setFromRotationMatrix(m.lookAt(V(0, 1, 0), V(), V(0, 0, 1))); }
const edges = [...COLS].map((c, i) => ({ t: c, x: PLACE.board.x - (i - 4) * BOARD.dx, z: PLACE.board.z - D / 2 - 0.0195 })).concat(Array.from({ length: 9 }, (_, i) => ({ t: String(i + 1), x: PLACE.board.x + W / 2 + 0.0195, z: PLACE.board.z + (i - 4) * BOARD.dz })));
for (const e of edges) { e.el = document.createElement('span'); e.el.textContent = e.t; $('edges').append(e.el); }
function fit() {
  const w = innerWidth, h = innerHeight, b = $('bar').getBoundingClientRect(), side = matchMedia('(min-aspect-ratio: 1/1)').matches; free = side ? { x: 0, y: 0, w: b.left, h } : { x: 0, y: 0, w, h: b.top };
  R.setSize(w, h, false); cam.aspect = w / h;
  const need = { w: W + 0.028 + 0.034, d: D + 0.028 + 0.034 }, per = Math.max(need.w / free.w, need.d / free.h), dist = per * h / (2 * Math.tan(over.f * Math.PI / 360)); // metres a pixel, then how far up that is
  const cx = PLACE.board.x + 0.008, cz = PLACE.board.z - 0.008, dx = (free.x + free.w / 2 - w / 2) * per, dy = (free.y + free.h / 2 - h / 2) * per; over.p.set(cx + dx, top + dist, cz + dy);
  seat.f = 2 * Math.atan(Math.max(Math.tan(EYE.fov * Math.PI / 360), 0.42 * h / free.w)) * 180 / Math.PI; look();
}
const ease = u => u * u * (3 - 2 * u), px = v => { const q = v.clone().project(cam); return { x: (q.x + 1) / 2 * innerWidth, y: (1 - q.y) / 2 * innerHeight }; };
function look() { const u = ease(close); cam.position.lerpVectors(seat.p, over.p, u); cam.quaternion.slerpQuaternions(seat.q, over.q, u); cam.fov = seat.f + (over.f - seat.f) * u; cam.setViewOffset(innerWidth, innerHeight, (innerWidth / 2 - free.x - free.w / 2) * (1 - u), (innerHeight / 2 - free.y - free.h / 2) * (1 - u), innerWidth, innerHeight); cam.updateMatrixWorld(true);
  const show = close > 0.98; $('edges').hidden = !show; if (show) for (const e of edges) { const s = px(V(e.x, top, e.z)); e.el.style.transform = `translate(${s.x}px,${s.y}px)`; } }
function go(to) { if (goal === to) return; goal = to; if (!to) aimTo(null); if (still.matches) close = to; say(); look(); showHands(); }

// ---- touch, mouse, wheel and keys ------------------------------------------------------------------------------------------------------------
const ray = new THREE.Raycaster(), plane = new THREE.Plane(V(0, 1, 0), -top), fingers = new Map(); let gap = 0, pinched = false, from = null;
function under(e) { ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), cam); const h = ray.ray.intersectPlane(plane, V()); return h && nearestPoint(PLACE.board.x - h.x, h.z - PLACE.board.z); }
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e); if (fingers.size === 2) { gap = spread(); pinched = true; aimTo(null); return; } if (fingers.size > 2) return; pinched = false; const at = under(e); from = { at, was: aim?.at }; if (goal && close > 0.9) aimTo(at); });
canvas.addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e); if (fingers.size === 2) { const s = spread() / gap; if (s > 1.15) go(1); if (s < 0.87) go(0); return; } if (pinched || !goal || close < 0.9) return; if (e.pointerType === 'mouse' ? !(aim && picked && !fingers.size) : fingers.size) aimTo(under(e)); });
let picked = false; // a mouse that has clicked a point leaves the aim there until it clicks another
const up = e => { fingers.delete(e.pointerId); if (e.type === 'pointercancel' || pinched || fingers.size) return; const at = under(e); if (!goal) { if (from?.at && at) go(1); return; } if (close < 0.9) return;
  if (at && from?.at === at && from.was === at && aim && !aim.why && (e.pointerType !== 'mouse' || picked)) { picked = false; take(at); return; } picked = e.pointerType === 'mouse' && !!at; aimTo(at); };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !picked) aimTo(null); });
canvas.addEventListener('wheel', e => { e.preventDefault(); if (Math.abs(e.deltaY) > 4) go(e.deltaY < 0 ? 1 : 0); }, { passive: false });
addEventListener('keydown', e => { if ($('ask').open || e.target.closest?.('button')) return; const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (step) { e.preventDefault(); go(1); picked = true; const at = aim?.at || 'E5', c = Math.max(0, Math.min(8, COLS.indexOf(at[0]) + (aim ? step[0] : 0))), r = Math.max(1, Math.min(9, +at[1] + (aim ? step[1] : 0))); aimTo(COLS[c] + r); }
  else if (e.key === 'Enter' && aim && !aim.why) { e.preventDefault(); take(aim.at); } else if (e.key === 'Escape') go(0); });
$('place').onclick = () => { if (aim && !aim.why) { picked = false; take(aim.at); } }; $('pass').onclick = () => take(null); $('view').onclick = () => go(goal ? 0 : 1);
$('again').onclick = async () => { if (isOver(game) || await ask('Start a new game?', `This clears the board and the ${game.turns.length} ${game.turns.length === 1 ? 'move' : 'moves'} played.`, 'New game', 'Keep playing') === 'yes') fresh(); };
addEventListener('resize', fit); new ResizeObserver(fit).observe($('bar'));

// ---- each frame ------------------------------------------------------------------------------------------------------------------------------
let then = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - then) / 1000); then = now; if (close !== goal) { close = goal > close ? Math.min(1, close + dt / 0.7) : Math.max(0, close - dt / 0.7); look(); showHands(); if (close === goal) say(); }
  for (const f of [...live]) f(now);
  for (const e of edges) e.el.className = aim && aim.at.includes(e.t) ? 'on' : ''; const tag = $('tag'); tag.hidden = !aim || close < 0.98; if (!tag.hidden) { const s = px(pointAt(aim.at)); tag.textContent = aim.at; tag.className = aim.why ? 'no' : ''; const w = tag.offsetWidth, y = s.y - 78 < 4 ? s.y + 44 : s.y - 78; tag.style.transform = `translate(${Math.max(4, Math.min(innerWidth - w - 4, s.x - w / 2))}px,${y}px)`; }
  R.render(scene, cam);
}
fit(); R.setAnimationLoop(frame);
const old = kept(); say();
window.GO = { get game() { return game; }, get aim() { return aim; }, get close() { return close; }, get busy() { return busy; }, get hand() { return !!hand; }, px: at => px(pointAt(at)), ready: true };
hands().catch(e => console.warn('Playing without the hands:', e.message)); // the game plays without them
if (old && !isOver(old.game)) { game = old.game; lay(game); say(); await ask('Continue your game?', `Your last game is at move ${game.turns.length + 1}.`, 'Keep playing', 'New game') === 'no' ? fresh() : start(old.game, old.seed); } else fresh();
