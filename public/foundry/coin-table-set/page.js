/* Coin table set proof: walk up to the recovered low table, three coins and cushion, look closely, toss the coins, and see the same
   factory standing in two rooms. Station A is a faithful reconstruction of the Nook's hearth corner (the Record Book from the Foundry
   propped on the shelf, the warm pool over the table); station B is a neutral grey room. "Show the original" swaps in the frozen
   pre-extraction constructor (legacy.js) at the same spot. The toss uses the Nook's animation formula (coin-table.js, the flip loop),
   not the casting rules. */
import * as THREE from "three";
import { makeCoin, makeLowTable, makeCushion, woodMaterials, coinGeometry, coinMaterials, NOOK_COIN_LAYOUT, COIN_REST, RECIPE } from "./factory.js";
import { makeRecordBook, PLACEMENTS } from "../record-book/factory.js";
import { legacySet } from "./legacy.js";

const q = new URLSearchParams(location.search);
if (q.get("clean")) document.body.classList.add("clean");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(innerWidth, innerHeight); document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1c1410); scene.fog = new THREE.Fog(0x1c1410, 9, 22);
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 60);
scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 0.55));
const M = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), M(0x3a2a1e)); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const V = (x, y, z) => new THREE.Vector3(x, y, z), TY = RECIPE.table.height;

/* a set at a place: the factory pieces, built the way the Nook builds them (shared geometry and materials across the coins) */
function factorySet(T, seat, seatYaw) {
  const group = new THREE.Group(), mats = woodMaterials(), geo = coinGeometry(), cm = coinMaterials(), coins = [];
  const t = makeLowTable({ mats }); t.position.set(T.x, 0, T.z); group.add(t);
  const c = makeCushion(); c.position.set(seat.x, 0, seat.z); c.rotation.y = seatYaw; group.add(c);
  NOOK_COIN_LAYOUT.forEach(([dx, dz, ry]) => { const m = makeCoin({ geo, mats: cm }); m.position.copy(T).add(V(dx, TY + COIN_REST, dz)); m.rotation.y = ry; group.add(m); coins.push({ m, rest: m.position.clone(), home: m.position.clone(), ry }); });
  return { group, coins, table: t.userData.top, cushion: c };
}
const mk = (kind, T, seat, yaw) => kind === "legacy" ? legacySet(T, seat, yaw) : factorySet(T, seat, yaw);

const stations = {};
// A: the Nook's hearth corner. A stone hearth, the table beside it, the cushion toward the window, the Record Book propped on the shelf, the table's own warm pool.
{
  const o = V(-3.2, 0, -1.6), T = o.clone().add(V(0.2, 0, 0.1)), seat = T.clone().add(V(0.7, 0, 0.45));
  const g = new THREE.Group(); scene.add(g);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 0.1), M(0x6b4a36)); wall.position.set(o.x, 1.3, o.z - 0.7); g.add(wall);
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.01, 32), M(0x5a3a2a)); rug.position.set(T.x + 0.3, 0.006, T.z + 0.2); g.add(rug);
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.5), M(0x7d7468, 0.95)); hearth.position.set(o.x - 1.1, 0.125, o.z - 0.4); g.add(hearth);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.3), M(0x7a5032)); shelf.position.set(o.x + 0.9, 1.0, o.z - 0.5); g.add(shelf);
  const book = makeRecordBook({ placement: PLACEMENTS.nook, open: 1 }); book.position.set(o.x + 0.9, 1.12, o.z - 0.48); g.add(book);
  const glow = new THREE.PointLight(0xffc890, 0.9, 3.2, 2); glow.position.copy(T).setY(TY + 0.35); g.add(glow);
  const lamp = new THREE.PointLight(0xffc890, 0.8, 4, 2); lamp.position.set(o.x, 1.8, o.z + 0.6); g.add(lamp);
  const s = { g, label: "The coin table", look: T.clone().setY(TY), T, seat, yaw: 0.9, ctx: "Nook arrangement: by the hearth, plum cushion, warm pool", mk: kind => mk(kind, T, seat, 0.9) };
  s.set = s.mk("new"); g.add(s.set.group); stations.nook = s;
}
// B: a neutral grey room. Same factory, no Nook around it.
{
  const o = V(3.2, 0, -1.6), T = o.clone(), seat = T.clone().add(V(0.75, 0, 0.1));
  const g = new THREE.Group(); scene.add(g);
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.02, 40), M(0xb9b4aa, 0.7)); slab.position.set(o.x, 0.01, o.z); g.add(slab);
  const lamp = new THREE.PointLight(0xe8eef8, 2.4, 5, 2); lamp.position.set(o.x, 1.9, o.z + 0.3); g.add(lamp);
  const s = { g, label: "The grey room", look: T.clone().setY(TY), T, seat, yaw: 0.2, ctx: "Neutral room: no hearth, no shelf", mk: kind => mk(kind, T, seat, 0.2) };
  s.set = s.mk("new"); g.add(s.set.group); stations.grey = s;
}

const $ = id => document.getElementById(id);
const player = { p: V(-3.0, 1.6, 1.3), yaw: 0.05 };
let mode = "walk", at = "nook", orbit = { yaw: 0, pitch: 0.55, r: 0.9 }, showOld = false;
const near = () => { for (const k in stations) { const l = stations[k].look; if (Math.hypot(player.p.x - l.x, player.p.z - (l.z + 1.2)) < 1.5) return k; } return null; };
function setSay(t) { $("say").textContent = t; }
function sync() {
  const n = mode === "walk" ? near() : at; if (n) at = n;
  $("where").textContent = mode === "inspect" ? stations[at].label + ": " + stations[at].ctx : "Between the hearth corner and the grey room";
  $("inspect").hidden = !(mode === "walk" && n); $("other").hidden = mode !== "inspect"; $("back").hidden = mode !== "inspect"; $("toss").hidden = mode !== "inspect"; $("compare").hidden = !(mode === "inspect" && at === "nook");
}
function swap(k, old) {
  const s = stations[k]; s.g.remove(s.set.group); s.set = s.mk(old ? "legacy" : "new"); s.g.add(s.set.group);
  if (k === "nook") { showOld = old; $("compare").textContent = old ? "Show the recovered set" : "Show the original"; }
}
$("inspect").onclick = () => { mode = "inspect"; orbit = { yaw: 0, pitch: 0.7, r: 0.9 }; setSay("Drag to turn around the table. Toss the coins, or carry it across."); sync(); };
$("back").onclick = () => { mode = "walk"; if (showOld) swap("nook", false); setSay("Walk to the table. Drag the pad to move."); sync(); };
$("other").onclick = () => { if (showOld) swap("nook", false); at = at === "nook" ? "grey" : "nook"; orbit = { yaw: 0, pitch: 0.7, r: 0.9 }; sync(); };
$("compare").onclick = () => swap("nook", !showOld);
// the toss: the Nook's flip loop (position lerp with a 0.42 m arc, spin, face up or down), no casting rules
let flipping = null;
function toss(k, ups) {
  const s = stations[k]; flipping = { t0: performance.now(), dur: 900, coins: s.set.coins.map((c, i) => { const to = c.home.clone(); to.x += (i - 1) * 0.02; return { c, from: c.rest.clone(), to, spin: 2 + i, up: ups ? ups[i] : Math.random() < 0.5, yaw: c.ry + 0.7 * (i + 1) }; }) };
}
$("toss").onclick = () => { toss(at); setSay("Heads shows the darker ring."); };

const stick = $("stick"), knob = $("knob"); let sv = { x: 0, y: 0 }, sid = null;
const sp = e => { const r = stick.getBoundingClientRect(), dx = e.clientX - (r.left + 55), dy = e.clientY - (r.top + 55), m = Math.min(1, Math.hypot(dx, dy) / 45), a = Math.atan2(dy, dx); sv = { x: Math.cos(a) * m, y: Math.sin(a) * m }; knob.style.transform = `translate(${sv.x * 30}px,${sv.y * 30}px)`; };
stick.addEventListener("pointerdown", e => { sid = e.pointerId; stick.setPointerCapture(sid); sp(e); });
stick.addEventListener("pointermove", e => { if (e.pointerId === sid) sp(e); });
const rel = e => { if (e.pointerId === sid) { sid = null; sv = { x: 0, y: 0 }; knob.style.transform = ""; } };
stick.addEventListener("pointerup", rel); stick.addEventListener("pointercancel", rel);
let drag = null;
renderer.domElement.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY }; });
addEventListener("pointermove", e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
  if (mode === "inspect") { orbit.yaw -= dx * 0.01; orbit.pitch = Math.max(0.1, Math.min(1.4, orbit.pitch + dy * 0.01)); } else player.yaw -= dx * 0.005; });
addEventListener("pointerup", () => { drag = null; });
renderer.domElement.addEventListener("wheel", e => { if (mode === "inspect") orbit.r = Math.max(0.4, Math.min(1.6, orbit.r + e.deltaY * 0.001)); }, { passive: true });
const keys = {}; addEventListener("keydown", e => { keys[e.key] = 1; }); addEventListener("keyup", e => { keys[e.key] = 0; });

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (flipping) {
    const k = Math.min(1, (t - flipping.t0) / flipping.dur);
    for (const c of flipping.coins) { c.c.m.position.lerpVectors(c.from, c.to, k); c.c.m.position.y += Math.sin(k * Math.PI) * 0.42; c.c.m.rotation.set(k * Math.PI * 2 * c.spin + (c.up ? 0 : Math.PI) * k, c.yaw, 0); }
    if (k >= 1) { for (const c of flipping.coins) { c.c.rest.copy(c.to); c.c.m.rotation.set(c.up ? 0 : Math.PI, c.yaw, 0); } flipping = null; }
  }
  if (mode === "walk") {
    const f = -sv.y + (keys.ArrowUp || keys.w ? 1 : 0) - (keys.ArrowDown || keys.s ? 1 : 0), s = sv.x + (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    player.p.x += (-Math.sin(player.yaw) * f + Math.cos(player.yaw) * s) * 1.8 * dt; player.p.z += (-Math.cos(player.yaw) * f - Math.sin(player.yaw) * s) * 1.8 * dt;
    player.p.x = Math.max(-6, Math.min(6, player.p.x)); player.p.z = Math.max(-4, Math.min(4.5, player.p.z));
    cam.position.copy(player.p); cam.rotation.set(0, player.yaw, 0, "YXZ");
    const n = near(); if (n && $("inspect").hidden) sync(); if (!n && !$("inspect").hidden) sync();
  } else {
    const o = orbit, c = o.target ? o.target : stations[at].look;
    cam.position.set(c.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.r, c.y + Math.sin(o.pitch) * o.r, c.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.r); cam.lookAt(c.x, c.y - 0.05, c.z);
  }
  renderer.render(scene, cam); requestAnimationFrame(frame);
}
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
window.__ct = { THREE, scene, cam, renderer, stations, makeCoin, makeLowTable, makeCushion, woodMaterials, coinGeometry, coinMaterials, legacySet, factorySet, RECIPE,
  go(k, o) { at = k; mode = "inspect"; orbit = Object.assign({ yaw: 0, pitch: 0.7, r: 0.9 }, o || {}); if (o && o.cushion) orbit.target = stations[k].seat.clone().setY(0.14); sync(); }, old: swap, toss, tossDone: () => !flipping, state: () => ({ mode, at, showOld, p: player.p.toArray() }) };
sync(); document.body.dataset.ready = "1"; requestAnimationFrame(frame);
