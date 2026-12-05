/* Record Book proof: walk up to the recovered book, look closely, and see the same factory standing in two places.
   Station A is a faithful reconstruction of the Nook shelf (placement PLACEMENTS.nook); station B is a neutral reading table
   (PLACEMENTS.table). "Show the original" swaps in the frozen pre-extraction constructor (legacy.js) at the same spot. */
import * as THREE from "three";
import { makeRecordBook, PLACEMENTS, RECIPE } from "./factory.js";
import { legacyBook } from "./legacy.js";

const q = new URLSearchParams(location.search);
if (q.get("clean")) document.body.classList.add("clean");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(innerWidth, innerHeight); document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1c1410); scene.fog = new THREE.Fog(0x1c1410, 9, 22);
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 60);
scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 0.55));
const M = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), M(0x3a2a1e)); floor.rotation.x = -Math.PI / 2; scene.add(floor);

const stations = {};
// A: the Nook shelf. A plank on a warm wall, the book propped toward the room (as the still has it), a warm lamp.
{
  const g = new THREE.Group(); g.position.set(-3.2, 0, -1.6); scene.add(g);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, 0.1), M(0x6b4a36)); wall.position.set(0, 1.3, -0.4); g.add(wall);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 0.34), M(0x7a5032)); shelf.position.set(0, 1.15, -0.2); g.add(shelf);
  const lamp = new THREE.PointLight(0xffc890, 1.1, 4, 2); lamp.position.set(0.5, 1.7, 0.4); g.add(lamp);
  const mk = kind => { const b = kind === "legacy" ? legacyBook(new THREE.Vector3(), 0) : makeRecordBook({ placement: PLACEMENTS.nook, open: 0 }); b.position.set(0, 1.27, -0.17); return b; };
  stations.shelf = { g, label: "The shelf", look: new THREE.Vector3(-3.2, 1.27, -1.77), stand: new THREE.Vector3(-3.2, 1.55, -0.2), book: mk("new"), mk, legacyOK: true, ctx: "Nook placement: propped, as on the shelf" };
  g.worldToLocal && null; scene.add(stations.shelf.book); stations.shelf.book.position.add(g.position);
}
// B: a neutral reading table in a plain grey room corner. The book lies flat.
{
  const g = new THREE.Group(); g.position.set(3.2, 0, -1.6); scene.add(g);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.7), M(0xb9b4aa, 0.7)); top.position.set(0, 0.75, 0); g.add(top);
  for (const [x, z] of [[-.55, -.3], [.55, -.3], [-.55, .3], [.55, .3]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 8), M(0x8d8a84)); l.position.set(x, 0.375, z); g.add(l); }
  const lamp = new THREE.PointLight(0xe8eef8, 1.0, 4, 2); lamp.position.set(0, 1.9, 0.3); g.add(lamp);
  const book = makeRecordBook({ placement: PLACEMENTS.table, open: 0 }); book.position.set(3.2, 0.78, -1.6); scene.add(book);
  stations.table = { g, label: "The reading table", look: new THREE.Vector3(3.2, 0.8, -1.6), stand: new THREE.Vector3(3.2, 1.45, -0.55), book, ctx: "Neutral table: lying flat" };
}

const $ = id => document.getElementById(id);
const player = { p: new THREE.Vector3(-3.0, 1.6, 1.6), yaw: 0.05 };
let mode = "walk", at = "shelf", orbit = { yaw: 0, pitch: 0.55, r: 0.9 }, showOld = false;
const near = () => { for (const k in stations) if (player.p.distanceTo(new THREE.Vector3(stations[k].look.x, player.p.y, stations[k].look.z + 1.1)) < 1.5) return k; return null; };
function setSay(t) { $("say").textContent = t; }
function sync() {
  const n = mode === "walk" ? near() : at; if (n) at = n;
  $("where").textContent = mode === "inspect" ? stations[at].label + ": " + stations[at].ctx : "Between the shelf and the table";
  $("inspect").hidden = !(mode === "walk" && n); $("other").hidden = mode !== "inspect"; $("back").hidden = mode !== "inspect"; $("compare").hidden = !(mode === "inspect" && at === "shelf" && stations.shelf.book.userData.open === 1); $("fold").hidden = mode !== "inspect"; $("fold").textContent = stations[at].book.userData.open > 0.5 ? "Close it" : "Open it";
}
function swapShelf(old) {
  const s = stations.shelf, pos = s.book.position.clone(), op = s.book.userData.open === undefined ? 1 : s.book.userData.open; scene.remove(s.book);
  s.book = s.mk(old ? "legacy" : "new"); if (s.book.userData.setOpen) s.book.userData.setOpen(op); s.book.position.copy(pos); scene.add(s.book); showOld = old; $("compare").textContent = old ? "Show the recovered book" : "Show the original";
}
$("inspect").onclick = () => { mode = "inspect"; orbit = { yaw: 0, pitch: 0.55, r: 0.9 }; setSay("Drag to turn the book. Carry it across to see it on the table."); sync(); };
$("back").onclick = () => { mode = "walk"; if (showOld) swapShelf(false); setSay("Walk to the book. Drag the pad to move."); sync(); };
$("other").onclick = () => { if (showOld) swapShelf(false); at = at === "shelf" ? "table" : "shelf"; orbit = { yaw: 0, pitch: at === "shelf" ? 0.55 : 0.9, r: 0.9 }; sync(); };
$("compare").onclick = () => swapShelf(!showOld);
// the book opens and closes: ease the hinge to the other end
const anim = {}; const ease = t => t * t * (3 - 2 * t);
function fold(k, to, ms = 700) { const b = stations[k].book; if (!b.userData.setOpen) return; anim[k] = { from: b.userData.open, to, t0: performance.now(), ms, b }; }
$("fold").onclick = () => { const b = stations[at].book; fold(at, b.userData.open > 0.5 ? 0 : 1); setSay(b.userData.open > 0.5 ? "It closes on its ribbon." : "Drag to turn the book. Carry it across to see it on the table."); setTimeout(sync, 800); };

// walking: the pad moves you, a drag on the world turns you (walk) or the book (inspect)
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
renderer.domElement.addEventListener("wheel", e => { if (mode === "inspect") orbit.r = Math.max(0.4, Math.min(1.4, orbit.r + e.deltaY * 0.001)); }, { passive: true });
const keys = {}; addEventListener("keydown", e => { keys[e.key] = 1; }); addEventListener("keyup", e => { keys[e.key] = 0; });

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  for (const k in anim) { const a = anim[k], u = Math.min(1, (t - a.t0) / a.ms); a.b.userData.setOpen(a.from + (a.to - a.from) * ease(u)); if (u >= 1) delete anim[k]; }
  if (mode === "walk") {
    const f = -sv.y + (keys.ArrowUp || keys.w ? 1 : 0) - (keys.ArrowDown || keys.s ? 1 : 0), s = sv.x + (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    player.p.x += (-Math.sin(player.yaw) * f + Math.cos(player.yaw) * s) * 1.8 * dt; player.p.z += (-Math.cos(player.yaw) * f - Math.sin(player.yaw) * s) * 1.8 * dt;
    player.p.x = Math.max(-6, Math.min(6, player.p.x)); player.p.z = Math.max(-4, Math.min(4.5, player.p.z));
    cam.position.copy(player.p); cam.rotation.set(0, player.yaw, 0, "YXZ");
    const n = near(); if (n && $("inspect").hidden) sync(); if (!n && !$("inspect").hidden) sync();
  } else {
    const c = stations[at].book.position, o = orbit;
    cam.position.set(c.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.r, c.y + Math.sin(o.pitch) * o.r, c.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.r); cam.lookAt(c.x, c.y + 0.02, c.z);
  }
  renderer.render(scene, cam); requestAnimationFrame(frame);
}
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
// hooks for the render harness and for tests
window.__rb = { setOpen: (k, v) => stations[k].book.userData.setOpen(v), THREE, scene, cam, renderer, stations, recipe: RECIPE, makeRecordBook, legacyBook, PLACEMENTS,
  go(k, o) { at = k; mode = "inspect"; orbit = Object.assign({ yaw: 0, pitch: 0.55, r: 0.9 }, o || {}); sync(); }, old: swapShelf, state: () => ({ mode, at, showOld, p: player.p.toArray() }) };
sync(); document.body.dataset.ready = "1"; requestAnimationFrame(frame);
