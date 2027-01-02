// BARs farm, slice one (bars-farm T004/T005, round 3 look). Rules live on the server (src/lib/between/farm.ts); this page draws the farm
// doc from GET /api/between/farm and sends one act at a time. Style: one toon ramp, from the stills' make/farm.js (council 2026-11-09-farm-3).
import * as THREE from 'three';
import { barCard, sealSvg } from '../bar-card.js';
import { createKit } from './kit.js';

const COLS = 14, ROWS = 11, STEP = 0.9, SLOTS = COLS * ROWS, GROW = 7;
const Q = new URLSearchParams(location.search);
const pad = n => String(n).padStart(2, '0');
const localDay = () => { if (/^\d{4}-\d{2}-\d{2}$/.test(Q.get('today') || '')) return Q.get('today'); const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const rr = (a, b) => a + (b - a) * rnd();
const sx = c => (c - (COLS - 1) / 2) * STEP, sz = r => (r - (ROWS - 1) / 2) * STEP;
const slotXZ = i => [sx(i % COLS), sz(Math.floor(i / COLS))];
const $ = id => document.getElementById(id);

// his steer on bgf-farm-build-look-1 (2026-11-13): untilled earth is brown dirt, not grass, and tilling puts it in order
const PAL = { grass: '#86b84f', grassDeep: '#6fa13f', mown: '#a9cf66', soil: '#5e3a22', soilTop: '#774a2b', soilWet: '#4a2c19', weed: '#7d9a3a', weedDark: '#4f7a2e', weedDry: '#b5a24a',
  dirt: '#a07a52', dirtDeep: '#8a6542', clod: '#8d6844', clodHi: '#a8825a', pebble: '#a39a8e',
  bark: '#7a5a3c', leafA: '#5f9e45', leafB: '#7cbb52', pod: '#f2c544', podHi: '#ffe9a0', seed: '#fff6d8', wood: '#b07c4c', woodDark: '#7c5232', hill: '#9cc76a', portal: '#ffd99a', skin: '#c98f63', wrap: '#e9dcc0', cloth: '#7a6a45', ring: '#fff2c0' };
const ramp = (() => { const t = new THREE.DataTexture(new Uint8Array([70, 140, 200, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const toon = (c, o = {}) => new THREE.MeshToonMaterial({ color: new THREE.Color(c), gradientMap: ramp, ...o });
const glow = (c, o = {}) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c), ...o });
const mesh = (g, m, cast = true) => { const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; return x; };

// ---------- renderer, light, day and night from the player's local time (FR-012) ----------
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!Q.get('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const sun = new THREE.DirectionalLight('#fff4dc', 2.2); sun.position.set(-8, 14, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 }); scene.add(sun);
const hemi = new THREE.HemisphereLight('#dff1ff', '#6a8a45', 1.0); scene.add(hemi);
function dayLight() {
  const h = Q.get('hour') != null ? +Q.get('hour') : new Date().getHours() + new Date().getMinutes() / 60;
  const k = Math.max(0, Math.sin(((h - 6) / 12) * Math.PI)), dusk = Math.max(0, 1 - Math.abs(k - 0.1) * 5) * (k < 0.35 ? 1 : 0);   // k: 0 at night, 1 at noon
  const sky = new THREE.Color('#1c2740').lerp(new THREE.Color('#cfe8f3'), Math.min(1, k * 1.6)).lerp(new THREE.Color('#f2b27a'), dusk * 0.6);
  scene.background = sky; scene.fog = new THREE.Fog(sky, 30, 70);
  sun.intensity = 0.25 + 2 * k; hemi.intensity = 0.35 + 0.7 * k; sun.position.x = -8 + 16 * ((h - 6) / 12);
}
dayLight();

// ---------- ground ----------
{ const g = new THREE.PlaneGeometry(120, 120, 120, 120); g.rotateX(-Math.PI / 2); const P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), r = Math.hypot(x, z * 1.1); let y = r > 16 ? Math.pow((r - 16) / 10, 1.6) * 2.2 : 0; P.setY(i, y);
    c.set(PAL.grass).lerp(new THREE.Color(PAL.grassDeep), 0.6 * (0.5 + 0.5 * Math.sin(x * 0.7 + Math.sin(z * 0.9))));
    if (r > 18) c.lerp(new THREE.Color(PAL.hill), Math.min(1, (r - 18) / 8)); C.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals(); const m = mesh(g, toon('#ffffff', { vertexColors: true }), false); m.name = 'ground'; scene.add(m); }
const groundPlane = new THREE.Plane(V(0, 1, 0), 0);
// the field inside the fence is bare brown earth, a little uneven in colour; grass grows only outside it
const FX = COLS * STEP / 2 + 0.45, FZ = ROWS * STEP / 2 + 0.45;   // the fence line
const inField = p => Math.abs(p.x) < FX && Math.abs(p.z) < FZ;
{ const g = new THREE.PlaneGeometry(FX * 2, FZ * 2, 56, 44); g.rotateX(-Math.PI / 2); const P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), n = 0.5 + 0.25 * Math.sin(x * 1.7 + Math.sin(z * 2.3) * 1.5) + 0.25 * Math.sin(z * 1.3 - x * 0.6);
    c.set(PAL.dirt).lerp(new THREE.Color(PAL.dirtDeep), n * 0.8); C.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3)); const m = mesh(g, toon('#ffffff', { vertexColors: true }), false); m.position.y = 0.012; m.name = 'earth'; scene.add(m); }
// trees around the edge
function tree(x, z, s = 1) { const G = new THREE.Group(); { const tr = mesh(new THREE.CylinderGeometry(0.16 * s, 0.26 * s, 1.6 * s, 7), toon(PAL.bark)); tr.position.set(0, 0.8 * s, 0); G.add(tr); }
  for (let i = 0; i < 4; i++) { const b = mesh(new THREE.IcosahedronGeometry(rr(0.8, 1.15) * s, 2), toon([PAL.leafA, PAL.leafB, '#4f8a3a'][i % 3])); b.position.set(rr(-0.6, 0.6) * s, (1.9 + rr(0, 0.9)) * s, rr(-0.6, 0.6) * s); G.add(b); } G.position.set(x, 0, z); scene.add(G); }
for (let i = 0; i < 9; i++) { const a = Math.PI * (0.1 + 0.8 * i / 8) + Math.PI; tree(Math.cos(a) * 12 + rr(-1, 1), Math.sin(a) * 9 - 1 + rr(-1, 1), rr(0.9, 1.4)); }
tree(-12.4, 2, 1.3); tree(11.5, 1, 1.2);
// the stream at the west edge, and the portal on its bank (level-designer role, 2026-11-09: "the portal and stream sit
// at the west edge; the portal is the entrance from the hollow"). The stills put the water there; the field code did not.
// It runs west of the fence, so the portal stands outside the fenced field.
const STREAM_X = -9.4;
{ const pts = []; for (let z = -14; z <= 14; z += 2) pts.push(V(STREAM_X + Math.sin(z * 0.22) * 0.5, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts); const N = 90, pos = [], idx = [];
  for (let i = 0; i <= N; i++) { const t = i / N, p = curve.getPoint(t), tan = curve.getTangent(t); const nx = -tan.z, nz = tan.x;
    pos.push(p.x + nx * 0.75, 0.02, p.z + nz * 0.75, p.x - nx * 0.75, 0.02, p.z - nz * 0.75);
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#62bfd6', roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.9 }));
  water.receiveShadow = true; water.name = 'stream'; scene.add(water);
  for (let i = 0; i < 14; i++) { const t = i / 13, p = curve.getPoint(t); const st = mesh(new THREE.IcosahedronGeometry(rr(0.12, 0.26), 0), toon('#9aa3a8')); st.position.set(p.x + rr(-1.1, 1.1), 0.06, p.z + rr(-0.6, 0.6)); scene.add(st); } }

// the portal back to the hollow, on the stream's bank at the west edge
const portal = new THREE.Group();
{ const curve = new THREE.CatmullRomCurve3([V(-1, 0, 0), V(-1.1, 1.2, 0), V(-.6, 2.2, 0), V(0, 2.5, 0), V(.6, 2.2, 0), V(1.1, 1.2, 0), V(1, 0, 0)]);
  portal.add(mesh(new THREE.TubeGeometry(curve, 40, 0.16, 8), toon(PAL.bark))); const inner = mesh(new THREE.CircleGeometry(1, 24), glow(PAL.portal, { transparent: true, opacity: 0.55, side: THREE.DoubleSide }), false); inner.scale.set(0.95, 1.2, 1); inner.position.y = 1.25; portal.add(inner);
  portal.position.set(STREAM_X + 1.5, 0, 2.2); portal.rotation.y = Math.PI / 2; scene.add(portal); }

// ---------- the fence round the field, and its gate (his steer on bgf-farm-build-look-1: "having a gate around the field makes sense") ----------
// Post and two rails, as the round 3 stills drew it; the gate is on the south side, where the player walks in.
const GATE_W = 1.7, gateOut = V(0, 0, FZ + 0.9), gateIn = V(0, 0, FZ - 0.7);
const gateLeaves = [];
{ const F = new THREE.Group(); F.name = 'fence'; scene.add(F);
  const post = (x, z, h = 0.95, w = 0.12) => { const p = mesh(new THREE.BoxGeometry(w, h, w), toon(PAL.wood)); p.position.set(x, h / 2, z); F.add(p);
    const cap = mesh(new THREE.ConeGeometry(w * 0.75, 0.12, 4), toon(PAL.woodDark)); cap.rotation.y = Math.PI / 4; cap.position.set(x, h + 0.06, z); F.add(cap); };
  const rail = (a, b, y) => { const d = b.clone().sub(a), r = mesh(new THREE.BoxGeometry(d.length(), 0.08, 0.05), toon(PAL.wood)); r.position.copy(a).add(b).multiplyScalar(0.5); r.position.y = y; r.rotation.y = -Math.atan2(d.z, d.x); F.add(r); };
  const run = (a, b) => { const n = Math.max(1, Math.round(a.distanceTo(b) / 1.5)); for (let k = 0; k <= n; k++) { const p = a.clone().lerp(b, k / n); post(p.x, p.z); } rail(a, b, 0.42); rail(a, b, 0.78); };
  const g0 = V(-GATE_W / 2, 0, FZ), g1 = V(GATE_W / 2, 0, FZ);
  run(V(-FX, 0, -FZ), V(FX, 0, -FZ)); run(V(FX, 0, -FZ), V(FX, 0, FZ)); run(V(-FX, 0, FZ), V(-FX, 0, -FZ));
  run(V(FX, 0, FZ), g1); run(g0, V(-FX, 0, FZ));
  post(g0.x, g0.z, 1.2, 0.16); post(g1.x, g1.z, 1.2, 0.16);
  // two leaves, each hinged on its gatepost: a frame of rails and stiles with a diagonal brace
  for (const s of [-1, 1]) { const hinge = new THREE.Group(); hinge.position.set(s * GATE_W / 2, 0, FZ); F.add(hinge); const w = GATE_W / 2 - 0.08, leaf = new THREE.Group(); hinge.add(leaf);
    const bar = (x0, y0, x1, y1, t = 0.06) => { const L = Math.hypot(x1 - x0, y1 - y0), b = mesh(new THREE.BoxGeometry(L, t, 0.045), toon(PAL.wood)); b.position.set(-s * (x0 + x1) / 2, (y0 + y1) / 2, 0); b.rotation.z = -s * Math.atan2(y1 - y0, x1 - x0); leaf.add(b); };
    bar(0.04, 0.3, w, 0.3); bar(0.04, 0.85, w, 0.85); bar(0.07, 0.24, 0.07, 0.91, 0.07); bar(w - 0.03, 0.24, w - 0.03, 0.91, 0.07); bar(0.07, 0.3, w - 0.03, 0.85, 0.05);
    gateLeaves.push({ hinge, s, open: 0 }); } }

// ---------- the slots ----------
const slotGroup = new THREE.Group(); scene.add(slotGroup);
const tuft = (x, z, s = 1, dry = 0) => { const G = new THREE.Group(); const n = 5 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) { const h = rr(0.08, 0.18) * s, b = mesh(new THREE.ConeGeometry(rr(0.022, 0.04) * s, h, 4), toon(rnd() < dry ? PAL.weedDry : rnd() < 0.5 ? PAL.weed : PAL.weedDark), false); b.position.set(rr(-0.1, 0.1) * s, h / 2, rr(-0.1, 0.1) * s); b.rotation.set(rr(-0.4, 0.4), rr(0, 6), rr(-0.4, 0.4)); G.add(b); }
  G.position.set(x, 0.02, z); return G; };   // low: never taller than the sprout (his round 3 note)
const slabGeo = new THREE.BoxGeometry(STEP * 0.86, 0.1, STEP * 0.86);
function leafy(h, n) { const G = new THREE.Group(); const st = mesh(new THREE.CylinderGeometry(0.02, 0.03, h, 6), toon(PAL.leafA)); st.position.y = h / 2; G.add(st);
  for (let i = 0; i < n; i++) { const l = mesh(new THREE.SphereGeometry(0.08, 8, 6), toon(i % 2 ? PAL.leafB : PAL.leafA)); l.scale.set(1.7, 0.3, 0.75); const a = i * 2.4; l.position.set(Math.cos(a) * 0.1, 0.1 + (h - 0.1) * (i / Math.max(1, n)), Math.sin(a) * 0.1); l.rotation.y = -a; l.rotation.z = 0.35; G.add(l); } return G; }
// ---------- satisfaction crops (design pass satisfaction-crops-2026-11-16): a ripe plant with a crop draws its family ----------
const CLEAF = '#5f9e45', CLEAF2 = '#7cbb52';
const CHANNEL_LIGHT = { anger: '#ff9a6b', sadness: '#8fb8ff', fear: '#e6edf5', joy: '#b6f08a', neutrality: '#f3d79a' };
const FAMILIES = [
  { channel: 'anger', state: 'Triumph', crop: 'Ember pepper', fruit: '#e2522f' },
  { channel: 'sadness', state: 'Poignance', crop: 'Rain bell', fruit: '#5f86d9' },
  { channel: 'fear', state: 'Wonder-Excitement', crop: 'Moon radish', fruit: '#f4f1ea' },
  { channel: 'joy', state: 'Bliss', crop: 'Sun pea', fruit: '#9fd84a' },
  { channel: 'neutrality', state: 'Peace', crop: 'Hearth squash', fruit: '#f2b93a' },
];
function cropLeaf(len, w, c) { const g = new THREE.SphereGeometry(0.1, 10, 6); g.translate(0.1, 0, 0); const l = mesh(g, toon(c)); l.scale.set(len * 10, 0.28, w * 10); return l; }
function cropStem(h, c = CLEAF, r = 0.02) { const s = mesh(new THREE.CylinderGeometry(r * 0.7, r, h, 6), toon(c)); s.position.y = h / 2; return s; }
function cropHalo(G, y, c, r = 0.22) { const h = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), glow(c, { transparent: true, opacity: 0.28, depthWrite: false })); h.position.y = y; G.add(h); }
const builders = {
  anger(f) { const G = new THREE.Group(); G.add(cropStem(0.5));
    for (let i = 0; i < 7; i++) { const l = cropLeaf(0.018, 0.008, i % 2 ? CLEAF : CLEAF2); l.position.y = 0.15 + i * 0.05; l.rotation.y = i * 2.3; l.rotation.z = 0.4; G.add(l); }
    for (let i = 0; i < 5; i++) { const a = i * 1.26, p = mesh(new THREE.ConeGeometry(0.045, 0.2, 10), toon(f.fruit, { emissive: new THREE.Color('#3a0a00') })); p.rotation.z = Math.PI; p.position.set(Math.cos(a) * 0.13, 0.33 + (i % 2) * 0.08, Math.sin(a) * 0.13); G.add(p);
      const c = mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.03, 6), toon(CLEAF)); c.position.copy(p.position); c.position.y += 0.1; G.add(c); }
    cropHalo(G, 0.38, CHANNEL_LIGHT.anger, 0.26); return G; },
  sadness(f) { const G = new THREE.Group();
    for (let k = 0; k < 3; k++) { const S = new THREE.Group(); S.add(cropStem(0.62, CLEAF, 0.015)); S.rotation.z = 0.25; S.rotation.y = k * 2.1; G.add(S);
      for (let i = 0; i < 3; i++) { const b = mesh(new THREE.ConeGeometry(0.05, 0.09, 12, 1, true), toon(f.fruit, { side: THREE.DoubleSide })); const y = 0.36 + i * 0.1; b.position.set(0.06 + i * 0.015, y, 0); b.rotation.z = 0.2; S.add(b);
        const d = mesh(new THREE.SphereGeometry(0.012, 6, 4), glow('#dceaff')); d.position.set(0.06 + i * 0.015, y - 0.06, 0); S.add(d); } }
    for (let i = 0; i < 6; i++) { const l = cropLeaf(0.02, 0.006, i % 2 ? CLEAF : CLEAF2); l.position.y = 0.05; l.rotation.y = i * 1.05; l.rotation.z = -0.25; G.add(l); }
    cropHalo(G, 0.45, CHANNEL_LIGHT.sadness, 0.25); return G; },
  fear(f) { const G = new THREE.Group(); const r = mesh(new THREE.SphereGeometry(0.11, 16, 12), toon(f.fruit, { emissive: new THREE.Color('#202430') })); r.scale.set(1, 1.15, 1); r.position.y = 0.08; G.add(r);
    for (let i = 0; i < 7; i++) { const l = mesh(new THREE.ConeGeometry(0.035, 0.55 + (i % 3) * 0.08, 6), toon(i % 2 ? '#6fae5a' : '#8cc4a0')); l.position.set(Math.cos(i * 0.9) * 0.04, 0.42, Math.sin(i * 0.9) * 0.04); l.rotation.set(Math.sin(i * 0.9) * 0.3, 0, Math.cos(i * 0.9) * 0.3); G.add(l); }
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), glow('#ffffff')); s.position.set(Math.cos(i) * 0.2, 0.5 + (i % 3) * 0.12, Math.sin(i) * 0.2); G.add(s); }
    cropHalo(G, 0.15, CHANNEL_LIGHT.fear, 0.24); return G; },
  joy(f) { const G = new THREE.Group();
    for (const x of [-0.14, 0.14]) { const p = mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.8, 5), toon('#b07c4c')); p.position.set(x, 0.4, 0); G.add(p); }
    const bar = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.32, 5), toon('#b07c4c')); bar.rotation.z = Math.PI / 2; bar.position.y = 0.78; G.add(bar);
    const pts = []; for (let t = 0; t <= 1.0001; t += 0.05) pts.push(new THREE.Vector3(Math.sin(t * 12) * 0.13, 0.02 + t * 0.75, Math.cos(t * 12) * 0.04));
    G.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.012, 5), toon(CLEAF)));
    pts.forEach((q, i) => { if (i % 2) return; const l = cropLeaf(0.008, 0.005, i % 4 ? CLEAF2 : CLEAF); l.position.copy(q); l.rotation.y = i; G.add(l);
      if (i % 4 === 0 && i > 2) { const pod = mesh(new THREE.CapsuleGeometry(0.025, 0.1, 4, 8), toon(f.fruit, { emissive: new THREE.Color('#1c3000') })); pod.position.copy(q); pod.position.x += 0.04; pod.rotation.z = 0.5; G.add(pod); }
      if (i % 6 === 2) { const fl = mesh(new THREE.SphereGeometry(0.03, 8, 6), toon('#fff3a8')); fl.position.copy(q); fl.position.x -= 0.04; G.add(fl); } });
    cropHalo(G, 0.45, CHANNEL_LIGHT.joy, 0.3); return G; },
  neutrality(f) { const G = new THREE.Group(); const sq = mesh(new THREE.SphereGeometry(0.15, 18, 12), toon(f.fruit, { emissive: new THREE.Color('#3a2600') })); sq.scale.set(1.15, 0.8, 1.15); sq.position.y = 0.12; G.add(sq);
    for (let i = 0; i < 8; i++) { const rib = mesh(new THREE.TorusGeometry(0.15, 0.008, 4, 24), toon('#d79a22')); rib.scale.set(1.15, 0.8, 1.15); rib.rotation.order = 'YXZ'; rib.rotation.set(0, i * Math.PI / 8, 0); rib.position.y = 0.12; G.add(rib); }
    const st = mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.07, 6), toon('#6b7a2e')); st.position.y = 0.25; G.add(st);
    for (let i = 0; i < 4; i++) { const l = cropLeaf(0.022, 0.016, i % 2 ? CLEAF : CLEAF2); l.position.y = 0.03; l.rotation.y = i * 1.57 + 0.6; l.rotation.z = -0.1; G.add(l); }
    cropHalo(G, 0.14, CHANNEL_LIGHT.neutrality, 0.27); return G; },
};
function cropMesh(channel) { const f = FAMILIES.find(x => x.channel === channel); return builders[channel](f); }

function plantMesh(p) { const d = p.tendedDays; const G = new THREE.Group();
  if (p.ripe && p.crop && builders[p.crop.family]) return cropMesh(p.crop.family);   // stages before ripe stay leafy
  if (p.ripe) { const g = leafy(0.7, 6); G.add(g); const pod = mesh(new THREE.SphereGeometry(0.11, 14, 10), toon(PAL.pod, { emissive: new THREE.Color('#5a3f00') })); pod.scale.set(0.85, 1.25, 0.85); pod.position.y = 0.82; G.add(pod);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), glow(PAL.podHi, { transparent: true, opacity: 0.35, depthWrite: false })); halo.position.y = 0.82; G.add(halo); }
  else if (d === 0) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), glow(PAL.seed)); s.scale.set(.8, 1.2, .8); s.position.y = 0.14; G.add(s); const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), glow('#fff2c0', { transparent: true, opacity: 0.35, depthWrite: false })); h.position.y = 0.14; G.add(h); }
  else G.add(leafy(0.14 + d * 0.08, 2 + d));
  return G; }
let FARM = null, SEL = null, selRing = null, first = false;
const slotObjs = {};
const weedSlots = (() => { const s = new Set(); while (s.size < 32) s.add(Math.floor(rnd() * SLOTS)); return s; })();   // wild tufts on untilled earth, so every slot reads as land to be tilled
// untilled earth: loose clods and the odd pebble, scattered without order; each slot keeps its own scatter between redraws
const CLODS = 6, clodGeo = new THREE.IcosahedronGeometry(1, 0), clodMat = toon('#ffffff');
const clods = new THREE.InstancedMesh(clodGeo, clodMat, SLOTS * CLODS); clods.castShadow = true; clods.receiveShadow = true; slotGroup.add(clods);
const slotRnd = i => { let s = (i + 1) * 2654435761 % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
function drawClods() { const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(); let n = 0;
  for (let i = 0; i < SLOTS; i++) { if (FARM.slots[i]) continue; const r = slotRnd(i), [x, z] = slotXZ(i);
    for (let k = 0; k < CLODS; k++) { const peb = r() < 0.04, s = peb ? 0.025 + r() * 0.015 : 0.03 + r() * 0.035;
      q.setFromEuler(e.set(r() * 6, r() * 6, r() * 6)); M.compose(V(x + (r() - 0.5) * 0.8, 0.012, z + (r() - 0.5) * 0.8), q, V(s * (1 + r() * 0.6), s * 0.4, s));
      clods.setMatrixAt(n, M); clods.setColorAt(n, c.set(peb ? PAL.pebble : r() < 0.5 ? PAL.clod : PAL.clodHi)); n++; } }
  clods.count = n; clods.instanceMatrix.needsUpdate = true; if (clods.instanceColor) clods.instanceColor.needsUpdate = true; }
function drawSlots() {
  for (const k in slotObjs) slotGroup.remove(slotObjs[k]); for (const k in slotObjs) delete slotObjs[k]; drawClods();
  for (let i = 0; i < SLOTS; i++) { const G = new THREE.Group(), [x, z] = slotXZ(i), s = FARM.slots[i]; G.position.set(x, 0, z);
    if (!s) { if (weedSlots.has(i)) G.add(tuft(rr(-0.2, 0.2), rr(-0.2, 0.2), rr(0.8, 1.2))); }
    else { const sl = mesh(slabGeo, toon(PAL.soil)); sl.position.y = 0.05; G.add(sl);
      for (let f = 0; f < 3; f++) { const r = mesh(new THREE.CapsuleGeometry(0.06, STEP * 0.55, 3, 8), toon(PAL.soilTop), false); r.rotation.z = Math.PI / 2; r.scale.set(1, 1, 0.55); r.position.set(0, 0.12, (f - 1) * 0.25); G.add(r); }
      if (s.plant) { const pm = plantMesh(s.plant); pm.position.y = 0.1; G.add(pm); }
      if (s.state === 'weeded') for (let t = 0; t < 4; t++) G.add(tuft(rr(-0.3, 0.3), rr(-0.3, 0.3), 1.1, 0.3)); }
    slotGroup.add(G); slotObjs[i] = G; }
  const done = Object.values(FARM.slots).filter(s => s.plant).length; $('stats').textContent = `${FARM.mana} mana · ${done} planted`;
}

// ---------- the cultivator: work clothes, a hoe, walking and a swing ----------
const avatar = new THREE.Group(); const arm = new THREE.Group(); let hoe;
{ const body = mesh(new THREE.CapsuleGeometry(0.17, 0.55, 4, 10), toon(PAL.wrap)); body.position.y = 0.85; avatar.add(body);
  const tunic = mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.34, 10), toon(PAL.cloth)); tunic.position.y = 0.62; avatar.add(tunic);
  const head = mesh(new THREE.SphereGeometry(0.15, 14, 10), toon(PAL.skin)); head.position.y = 1.42; avatar.add(head);
  for (const k of [-1, 1]) { const leg = mesh(new THREE.CapsuleGeometry(0.06, 0.4, 3, 8), toon(PAL.wrap)); leg.position.set(k * 0.09, 0.28, 0); avatar.add(leg); }
  arm.position.set(0.2, 1.15, 0); hoe = new THREE.Group(); const shaft = mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), toon(PAL.wood)); shaft.position.set(0, -0.2, 0.3); shaft.rotation.x = 0.9; hoe.add(shaft);
  const blade = mesh(new THREE.BoxGeometry(0.2, 0.05, 0.1), toon('#8a8f98')); blade.position.set(0, -0.62, 0.62); hoe.add(blade); arm.add(hoe);
  const a = mesh(new THREE.CapsuleGeometry(0.05, 0.3, 3, 8), toon(PAL.skin)); a.position.set(0, -0.1, 0.05); arm.add(a); avatar.add(arm); }
scene.add(avatar); avatar.position.set(0, 0, 6.6); avatar.rotation.y = Math.PI;
let goal = null, faceTo = null, swing = 0, swingKind = 'till', bob = 0, route = [];
// a walk that crosses the fence goes through the gate
function routeTo(to) { const from = avatar.position, a = inField(from), b = inField(to); route = a === b ? [to] : a ? [gateIn.clone(), gateOut.clone(), to] : [gateOut.clone(), gateIn.clone(), to]; goal = route.shift(); }
function walkTo(i) { const [x, z] = slotXZ(i); const d = V(avatar.position.x - x, 0, avatar.position.z - z); if (d.length() < 0.01) d.set(0, 0, 1); d.setLength(0.85); faceTo = V(x, 0, z); routeTo(V(x + d.x, 0, z + d.z)); }

// ---------- the cultivator figure and the hoe (his steer on bgf-farm-build-look-1: "No cultivator pose, no hoe object created") ----------
// The figure is the cultivation kit's A2 training wrap, the work clothes of the round 3 stills, built by cult/walker.js as the
// hollow builds the player. The hoe is its own object, placed every frame from the hands: carried while walking, held in
// the stills' hoeing stance at rest, raised and struck on a till. If the kit cannot load, the drawn figure above stays.
const hoeTool = new THREE.Group(); hoeTool.visible = false; scene.add(hoeTool);
{ const L = 1.32, sh = mesh(new THREE.CylinderGeometry(0.02, 0.024, L, 7), toon(PAL.wood)); sh.position.y = L / 2; hoeTool.add(sh);
  const col = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.07, 7), toon('#5d6168')); col.position.y = L - 0.02; hoeTool.add(col);
  const neck = mesh(new THREE.BoxGeometry(0.03, 0.03, 0.1), toon('#5d6168')); neck.position.set(0, L, 0.05); hoeTool.add(neck);
  const blade = mesh(new THREE.BoxGeometry(0.22, 0.17, 0.022), toon('#9aa3a8')); blade.position.set(0, L - 0.07, 0.1); blade.rotation.x = 0.25; hoeTool.add(blade); }
const HOE_GRIP = 0.34;   // the hands hold the shaft this far up from its butt
function placeHoe(grip, dir) {   // the shaft runs along dir through the grip; the blade turns toward the ground
  const y = dir.clone().normalize(); let bd = V(0, -1, 0).addScaledVector(y, y.y); if (bd.lengthSq() < 1e-4) bd = faceDir().negate(); bd.normalize();
  const x = V().crossVectors(y, bd).normalize(); hoeTool.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, bd)); hoeTool.position.copy(grip).addScaledVector(y, -HOE_GRIP); }
const faceDir = () => V(Math.sin(avatar.rotation.y), 0, Math.cos(avatar.rotation.y));
let CU = null;   // { W, F, FG, ank0 }
async function loadCultivator() {
  try {
    const [{ makeWalker }, FG] = await Promise.all([import('../cult/walker.js'), import('../cult/make/figure.js')]);
    const W = await makeWalker({ who: 'f', outfit: 'A2' }), F = W.X.F;
    const turn = -Math.atan2(F.fr.f.x, F.fr.f.z);   // face +z in the holder, as cult/player-body.js does, so avatar.rotation.y turns her
    if (Math.abs(turn) > 1e-3) { F.root.rotation.y = turn; F.fr.f.applyAxisAngle(V(0, 1, 0), turn); F.fr.l.applyAxisAngle(V(0, 1, 0), turn); F.root.updateMatrixWorld(true); }
    // the farm's one toon ramp on her clothes too (the round 3 keep list)
    W.holder.traverse(o => { if (!o.isMesh) return; o.castShadow = true; const swap = m => { if (!m || m.isMeshToonMaterial || m.isMeshBasicMaterial) return m;
      const n = toon('#ffffff', { color: m.color ? m.color.clone() : new THREE.Color('#fff'), map: m.map || null, side: m.side, transparent: m.transparent, opacity: m.opacity, vertexColors: m.vertexColors, alphaTest: m.alphaTest });
      if (m.onBeforeCompile && String(m.onBeforeCompile).indexOf('color_fragment') >= 0) n.onBeforeCompile = m.onBeforeCompile; n.userData = m.userData; return n; };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material); });
    for (const c of [...avatar.children]) c.visible = false; avatar.add(W.holder); avatar.updateMatrixWorld(true);
    const lp = b => W.holder.worldToLocal(b.getWorldPosition(V()));
    CU = { W, F, FG, ank0: Math.min(lp(F.bones.ankleL).y, lp(F.bones.ankleR).y), lp }; hoeTool.visible = true;
  } catch (e) { console.warn('the cultivator figure did not load; the drawn figure stays', e); }
}
// the stance as the round 3 stills drew it (make/farm.js hoeSwing): STRIKE has the blade in the soil, RAISE has it overhead.
// Each entry: bone, child, [forward, left, up] in her own frame. TEND bends to plant or water, the hoe leaned at her side.
const LEGS = [['hipL', 'kneeL', [0.25, 0.08, -1]], ['kneeL', 'ankleL', [-0.05, 0.03, -1]], ['hipR', 'kneeR', [-0.2, -0.08, -1]], ['kneeR', 'ankleR', [-0.1, -0.03, -1]]];
const STRIKE = [['spine01', 'spine', [0.25, 0, 1]], ['spine', 'spine03', [0.3, 0, 1]], ['neck', 'head', [0.6, 0, 1]], ...LEGS,
  ['shoulderL', 'elbowL', [0.75, 0.12, -1]], ['elbowL', 'wristL', [1, -0.2, -0.5]], ['shoulderR', 'elbowR', [0.55, -0.15, -1]], ['elbowR', 'wristR', [1, 0.25, -0.3]]];
const RAISE = [['spine01', 'spine', [0.02, 0, 1]], ['spine', 'spine03', [-0.05, 0, 1]], ['neck', 'head', [0.3, 0, 1]], ...LEGS,
  ['shoulderL', 'elbowL', [0.55, 0.16, 0.5]], ['elbowL', 'wristL', [0.3, -0.3, 1]], ['shoulderR', 'elbowR', [0.5, -0.16, 0.45]], ['elbowR', 'wristR', [0.3, 0.3, 1]]];
const TEND = [['spine01', 'spine', [0.55, 0, 1]], ['spine', 'spine03', [0.7, 0, 1]], ['neck', 'head', [0.9, 0, 1]],
  ['hipL', 'kneeL', [0.6, 0.1, -1]], ['kneeL', 'ankleL', [-0.35, 0.04, -1]], ['hipR', 'kneeR', [0.15, -0.1, -1]], ['kneeR', 'ankleR', [-0.3, -0.04, -1]],
  ['shoulderL', 'elbowL', [0.55, 0.14, -1]], ['elbowL', 'wristL', [0.9, -0.05, -1]], ['shoulderR', 'elbowR', [0.55, -0.14, -1]], ['elbowR', 'wristR', [0.9, 0.05, -1]]];
function cultPose(A, B, t) {
  const { F, FG, W } = CU, q = W.holder.getWorldQuaternion(new THREE.Quaternion()), { f, l } = F.fr;
  FG.resetPose(F);
  for (let k = 0; k < A.length; k++) { const a = A[k][2], b = B[k][2], m = i => a[i] + (b[i] - a[i]) * t;
    FG.aim(F, A[k][0], A[k][1], V().copy(f).multiplyScalar(m(0)).addScaledVector(l, m(1)).add(V(0, m(2), 0)).applyQuaternion(q)); }
  const lo = Math.min(CU.lp(F.bones.ankleL).y, CU.lp(F.bones.ankleR).y); F.root.position.y = CU.ank0 - lo; F.root.updateMatrixWorld(true);
}
const wpos = b => b.getWorldPosition(V());
function cultivator(dt, moving) {
  const { W, F } = CU, fd = faceDir();
  if (moving) { W.update(dt, true); placeHoe(wpos(F.bones.wristR), V(0, 1, 0).addScaledVector(fd, -0.3)); return; }   // carried upright in the right hand
  if (swing > 0 && swingKind === 'tend') { cultPose(STRIKE, TEND, Math.sin(swing * Math.PI)); const s = avatar.position.clone().addScaledVector(V(fd.z, 0, -fd.x), 0.38); placeHoe(s.setY(0.02 + HOE_GRIP), V(0, 1, 0).addScaledVector(fd, -0.12)); return; }
  // at rest she stands in the hoeing stance; a till lifts the hoe overhead and brings it down into the slot she faces
  const t = swing > 0 ? Math.sin(swing * Math.PI) : 0; cultPose(STRIKE, RAISE, t);
  const grip = wpos(F.bones.wristL).lerp(wpos(F.bones.wristR), 0.5), tgt = avatar.position.clone().addScaledVector(fd, 0.86).setY(0.06);
  // the shaft turns in her own vertical plane, from pointing at the slot to overhead and a little behind her
  const sd = tgt.sub(grip), a0 = Math.atan2(sd.y, sd.dot(fd)), a = a0 + (2.05 - a0) * t;
  placeHoe(grip, fd.clone().multiplyScalar(Math.cos(a)).add(V(0, Math.sin(a), 0)));
}

selRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.42, 28), glow(PAL.ring, { transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })); selRing.rotation.x = -Math.PI / 2; selRing.visible = false; scene.add(selRing);

// ---------- camera: follows the avatar from behind and above; the deepen view moves in beside the plant ----------
let deep = null, camT = 0;
const camPos = V(0, 7, 13), camLook = V(0, 0.5, 2);
function frame(dt) {
  let wantP, wantL;
  if (deep != null) { const [x, z] = slotXZ(deep); const far = innerWidth < 700; wantP = V(x - (far ? 0.9 : 0.35), far ? 1.5 : 1.0, z + (far ? 5.2 : 2.6)); wantL = V(x - (far ? 0.3 : -0.25), 0.55, z); }
  else if (Q.get('view') === 'field') { wantP = V(4.5, 12.5, 15.5); wantL = V(0, 0, 0.6); }   // for shots: the whole fenced field, as the round 3 frame 1 shows it
  else { const p = avatar.position, cx = p.x * (innerWidth < 700 ? 1 : 0.6); wantP = V(cx, 6.2, p.z + 7.5); wantL = V(cx, 0.4, p.z - 2); }   // a phone keeps her in the middle
  const k = 1 - Math.pow(0.002, dt); camPos.lerp(wantP, k); camLook.lerp(wantL, k); camera.position.copy(camPos); camera.lookAt(camLook);
  const w = innerWidth, h = innerHeight; camera.aspect = w / h;
  if (deep != null && w > 700) camera.setViewOffset(w, h, w * 0.05, 0, w, h); else if (deep != null) camera.setViewOffset(w, h, 0, h * 0.26, w, h); else camera.clearViewOffset();   // the plant sits left of centre, clear of the card on the right
  camera.updateProjectionMatrix();
}
function resize() { renderer.setSize(innerWidth, innerHeight); } addEventListener('resize', resize); resize();

// ---------- the deepen view: the plant, the Protector beside it, a card for today's line ----------
let spiritP = null, spiritObj = null; const deepGroup = new THREE.Group(); scene.add(deepGroup);
const spiritForms = () => window.__oagSpiritForms ? Promise.resolve(window.__oagSpiritForms) : (spiritP = spiritP || new Promise(res => { const s = document.createElement('script'); s.src = '/ontology-game/cave/spirit-forms.js'; s.onload = () => res(window.__oagSpiritForms || null); s.onerror = () => res(null); document.head.appendChild(s); }));
function tag(x, y, z, lines) {   // a paper tag; its stake ends at the tag's bottom edge so it never crosses the words
  const c = document.createElement('canvas'); c.width = 320; c.height = 150; const g = c.getContext('2d'); g.fillStyle = '#f3e6c8'; g.fillRect(0, 0, 320, 150); g.strokeStyle = '#b8261a'; g.lineWidth = 8; g.strokeRect(5, 5, 310, 140); g.fillStyle = '#2a1a12'; g.textAlign = 'center';
  lines.forEach((l, i) => { g.font = (i === 0 ? 'italic 40px' : 'bold 34px') + ' Georgia'; g.fillText(l, 160, (lines.length === 1 ? 88 : 64) + i * 48); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const H = 0.3, m = new THREE.Mesh(new THREE.PlaneGeometry(0.64, H), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false })); m.position.set(x, y, z);
  const bottom = y - H / 2, st = mesh(new THREE.CylinderGeometry(0.012, 0.012, bottom, 5), toon(PAL.woodDark), false); st.position.set(x, bottom / 2, z); const G = new THREE.Group(); G.add(m, st); return G; }
// ---------- the world an agent changed (farm-world-write): seeds, notes and small objects on a slot, drawn from GET /api/between/farm `world` ----------
const worldGroup = new THREE.Group(); worldGroup.name = 'world'; scene.add(worldGroup);
function wrapLines(text, per = 16, max = 4) { const out = []; let cur = ''; for (const w of String(text).split(' ')) { if ((cur + ' ' + w).trim().length > per && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); } if (cur) out.push(cur); return out.slice(0, max); }
function seedLabel(x, z, text) {   // a glowing seed on a small mound with its label standing above it; the words wrap to the label, never past it
  const lines = wrapLines(text, 12), W = 1.15, H = 0.22 + lines.length * 0.2, y = 0.5 + H / 2;
  const c = document.createElement('canvas'); c.width = 575; c.height = Math.round(575 * H / W); const g = c.getContext('2d'); g.fillStyle = '#fff6d8'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#d9a43a'; g.lineWidth = 12; g.strokeRect(6, 6, c.width - 12, c.height - 12); g.fillStyle = '#2a1a12'; g.textAlign = 'center'; g.font = "bold 72px Georgia";
  lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height / (lines.length + 1) * (i + 1) + 26));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false })); m.position.set(0, y, 0);
  const G = new THREE.Group(); G.add(m);
  const mound = mesh(new THREE.SphereGeometry(0.16, 10, 6), toon(PAL.bark), false); mound.scale.y = 0.35; G.add(mound);
  const sd = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), glow(PAL.seed)); sd.scale.set(0.8, 1.2, 0.8); sd.position.y = 0.17; G.add(sd);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), glow('#fff2c0', { transparent: true, opacity: 0.35, depthWrite: false })); halo.position.y = 0.17; G.add(halo);
  const st = mesh(new THREE.CylinderGeometry(0.012, 0.012, y - H / 2 - 0.2, 5), toon(PAL.woodDark), false); st.position.y = 0.2 + (y - H / 2 - 0.2) / 2; G.add(st);
  G.position.set(x, 0, z); G.rotation.y = -0.25; return G; }
const WORLD_OBJECTS = {
  lantern(G) { const post = mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.8, 6), toon(PAL.woodDark)); post.position.y = 0.4; const box = mesh(new THREE.BoxGeometry(0.16, 0.2, 0.16), toon(PAL.portal, { emissive: new THREE.Color('#ffb84a'), emissiveIntensity: 0.9 }), false); box.position.y = 0.9; const cap = mesh(new THREE.ConeGeometry(0.15, 0.1, 4), toon(PAL.woodDark)); cap.position.y = 1.05; cap.rotation.y = Math.PI / 4; G.add(post, box, cap); const l = new THREE.PointLight('#ffcf80', 0.8, 3); l.position.y = 0.9; G.add(l); },
  bench(G) { const seat = mesh(new THREE.BoxGeometry(0.7, 0.06, 0.26), toon(PAL.wood)); seat.position.y = 0.3; G.add(seat); for (const k of [-1, 1]) { const leg = mesh(new THREE.BoxGeometry(0.06, 0.3, 0.22), toon(PAL.woodDark)); leg.position.set(k * 0.28, 0.15, 0); G.add(leg); } const back = mesh(new THREE.BoxGeometry(0.7, 0.2, 0.04), toon(PAL.wood)); back.position.set(0, 0.5, -0.11); G.add(back); },
  stone(G) { const a = mesh(new THREE.IcosahedronGeometry(0.28, 0), toon('#9aa3a8')); a.scale.set(1.1, 0.8, 0.9); a.position.y = 0.2; const b = mesh(new THREE.IcosahedronGeometry(0.15, 0), toon('#b4bcc0')); b.position.set(0.3, 0.1, 0.12); G.add(a, b); },
  flowers(G) { const cols = ['#e8607a', '#f2c544', '#b58cf0', '#fff6d8']; for (let i = 0; i < 7; i++) { const a = i * 2.1, r = 0.08 + (i % 3) * 0.08; const st = mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.28, 4), toon(PAL.leafA), false); st.position.set(Math.cos(a) * r, 0.14, Math.sin(a) * r); const hd = mesh(new THREE.SphereGeometry(0.06, 8, 6), toon(cols[i % 4])); hd.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r); G.add(st, hd); } },
  scarecrow(G) { const pole = mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.1, 6), toon(PAL.wood)); pole.position.y = 0.55; const arm = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), toon(PAL.wood)); arm.rotation.z = Math.PI / 2; arm.position.y = 0.85; const head = mesh(new THREE.SphereGeometry(0.11, 10, 8), toon(PAL.pod)); head.position.y = 1.2; const hat = mesh(new THREE.ConeGeometry(0.14, 0.18, 8), toon(PAL.cloth)); hat.position.y = 1.36; const coat = mesh(new THREE.ConeGeometry(0.22, 0.5, 8), toon(PAL.cloth)); coat.position.y = 0.8; G.add(pole, arm, head, hat, coat); },
};
function drawWorld(world) {
  for (const o of [...worldGroup.children]) worldGroup.remove(o);
  for (const c of (world && world.changes) || []) {
    if (!(c.slot >= 0 && c.slot < SLOTS)) continue; const [x, z] = slotXZ(c.slot);
    if (c.kind === 'seed') worldGroup.add(seedLabel(x, z, c.text));
    else if (c.kind === 'object' && WORLD_OBJECTS[c.object]) { const G = new THREE.Group(); G.position.set(x, 0, z); WORLD_OBJECTS[c.object](G); worldGroup.add(G); if (c.text) worldGroup.add(seedLabel(x + 0.45, z + 0.3, c.text)); }
    else if (c.kind === 'note') { const p = mesh(new THREE.BoxGeometry(0.22, 0.01, 0.28), toon('#f3e6c8'), false); p.position.set(x, 0.06, z); p.rotation.y = 0.4; worldGroup.add(p); }
  }
}
// ---------- the gate post: each sealed parcel hangs by a cord from a weathered post beside the gate, under its lit wax seal (his steer on farm-world-write-look-3: no shelf, a farm-native drop point) ----------
const shelfGroup = new THREE.Group(); shelfGroup.name = 'gatepost'; scene.add(shelfGroup);
const SHELF = V(GATE_W / 2 + 0.55, 0, FZ + 1.45); let PARCELS = [], SATCHEL = [], PSEL = null; const seals = [];
function drawShelf() {
  shelfGroup.clear(); seals.length = 0; if (!PARCELS.length) return;
  const SHOWN = PARCELS.slice(0, 4), W = 0.3 + SHOWN.length * 0.42, T = '#8a7355', ARM_Y = 1.3;
  // a leaning, weathered post with a cap, and an arm reaching toward the gate that the cords hang from
  const post = mesh(new THREE.BoxGeometry(0.15, 1.5, 0.15), toon(T)); post.position.set(SHELF.x, 0.75, SHELF.z); post.rotation.z = 0.035; shelfGroup.add(post);
  const cap = mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), toon(PAL.woodDark)); cap.position.set(SHELF.x - 0.03, 1.52, SHELF.z); shelfGroup.add(cap);
  const arm = mesh(new THREE.BoxGeometry(W, 0.07, 0.07), toon(T)); arm.position.set(SHELF.x - W / 2, ARM_Y, SHELF.z); shelfGroup.add(arm);
  const brace = mesh(new THREE.BoxGeometry(0.4, 0.05, 0.05), toon(PAL.woodDark)); brace.position.set(SHELF.x - 0.17, ARM_Y - 0.17, SHELF.z); brace.rotation.z = -Math.PI / 4; shelfGroup.add(brace);
  SHOWN.forEach((p, n) => {
    const G = new THREE.Group(); G.position.set(SHELF.x - 0.36 - n * 0.42, 0.78, SHELF.z); G.userData.parcel = p.id;
    const wrap = mesh(new THREE.BoxGeometry(0.34, 0.26, 0.28), toon('#e9d9b4')); wrap.position.y = 0.13; wrap.userData.parcel = p.id;
    const band = mesh(new THREE.BoxGeometry(0.36, 0.05, 0.3), toon(PAL.cloth), false); band.position.y = 0.13;
    const cord = mesh(new THREE.BoxGeometry(0.05, 0.27, 0.3), toon(PAL.cloth), false); cord.position.y = 0.13;
    const hang = mesh(new THREE.CylinderGeometry(0.012, 0.012, ARM_Y - 0.78 - 0.26, 5), toon(PAL.woodDark), false); hang.position.y = 0.26 + (ARM_Y - 0.78 - 0.26) / 2; hang.userData.parcel = p.id;
    const wax = mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.03, 14), toon('#b3321f', { emissive: new THREE.Color('#ff7a3a'), emissiveIntensity: 0 }), false); wax.rotation.x = Math.PI / 2; wax.position.set(0, 0.2, 0.15); wax.userData.parcel = p.id;
    const lit = new THREE.PointLight('#ff9a5a', 0, 1.6); lit.position.set(0, 0.28, 0.3);
    G.add(wrap, band, cord, hang, wax, lit); shelfGroup.add(G); seals.push({ wax, lit, t0: performance.now() + n * 120 });
    for (const o of [wrap, band, cord]) o.userData.parcel = p.id;
  });
}
// lading-seal: the press lasts 0.3 s, then the wax lights over 0.15 s
function sealFrame(now) { for (const s of seals) { const t = (now - s.t0) / 1000; if (t < 0) continue; const press = Math.min(1, t / 0.3), lightUp = Math.min(1, Math.max(0, (t - 0.3) / 0.15));
  s.wax.scale.setScalar(1.5 - 0.5 * press); s.wax.material.emissiveIntensity = 0.9 * lightUp; s.lit.intensity = 0.7 * lightUp; } }
function setParcels(j) { PARCELS = (j && j.parcels) || []; SATCHEL = (j && j.satchelSeeds) || []; kit.setSeeds(SATCHEL); if (PSEL && !PARCELS.some(p => p.id === PSEL)) PSEL = null; drawShelf(); }
async function parcelAct(act) {
  const r = await fetch('/api/between/farm/parcel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: PSEL, act }) }); const j = await r.json().catch(() => ({}));
  if (!r.ok) { say(j.error || 'The parcel stayed sealed'); return; } PSEL = null; setParcels({ parcels: (j.world && j.world.parcels) || [], satchelSeeds: j.satchelSeeds });
  say(act === 'take' ? 'In your satchel. Till a slot, then plant it.' : 'Composted.'); renderCard(); }
async function spirit(daemon, colour, x, z, hgt, hover = 0, stage = 'creature') {
  const SF = await spiritForms(); if (!SF) return null;
  try { const root = SF.buildForm(THREE, daemon, colour, { stage: 'gas' }); if (stage !== 'gas') await root.userData.unfold(stage, false);
    root.traverse(o => { if (o.isMesh && o.material && o.material.isMeshLambertMaterial) { const m = o.material; const n = toon('#ffffff', { color: m.color.clone(), vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, side: m.side }); if (m.onBeforeCompile) n.onBeforeCompile = m.onBeforeCompile; o.material = n; } });
    root.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(root), sz = bb.getSize(V()); const sc = hgt / Math.max(sz.y, 1e-3); root.scale.multiplyScalar(sc); root.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(root); root.position.set(x, hover - b2.min.y, z); root.lookAt(camera.position.x, root.position.y, camera.position.z); return root; } catch (e) { console.warn('spirit', e); return null; } }
async function openDeepen(i) {
  const s = FARM.slots[i]; if (!s || !s.plant) return; deep = i; SEL = i; renderCard(); const [x, z] = slotXZ(i);
  deepGroup.clear(); const sp = await spirit('protector', 0x4a78c8, x - 0.85, z + 0.2, 0.8); if (deep !== i) return;
  if (sp) { deepGroup.add(sp); const R = 0.62, bub = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), glow('#cfe8ff', { transparent: true, opacity: 0.18, depthWrite: false })); bub.position.set(x - 0.85, R * 0.95, z + 0.2); deepGroup.add(bub); }
  else say('The Protector could not be drawn here; the plant is still listening.');
}
function closeDeepen() { deep = null; deepGroup.clear(); renderCard(); }
// spirits in the field: a cloud over a patch gone to weeds, tagged, waiting for the player's line
async function fieldSpirits() { const w = Object.entries(FARM.slots).find(([, s]) => s.state === 'weeded'); if (!w) return; const [x, z] = slotXZ(+w[0]);
  const sp = await spirit('skeptic', 0xb89a3a, x, z, 1.0, 0.35, 'gas'); if (sp) deepGroup.add(sp); const t = tag(x + 0.9, 1.2, z - 0.2, [w[1].plant.line.slice(0, 18), 'the Skeptic']); t.lookAt(camera.position.x, 1.2, camera.position.z); t.rotation.x = 0; deepGroup.add(t); }

// ---------- the BARs the Elder handed: the same two-sided card as the altar (bar-two-sides spec, slice 3) ----------
// GET /api/between/quest-bar?all=1 lists the player's BARs with their seals. A tilled slot offers them to plant; a planted one shows its card.
let QB = []; const qbById = id => QB.find(b => b.id === id);
const loadQB = async () => { try { const r = await fetch('/api/between/quest-bar?all=1', { credentials: 'same-origin' }); if (r.ok) QB = (await r.json()).bars || []; } catch (e) { /* offline: the farm still works without the cards */ } };
const short = t => { const w = String(t).split(/\s+/).slice(0, 8).join(' '); return w.length < String(t).length ? w + '…' : w; };
const cardBox = document.createElement('div'); cardBox.id = 'bqo'; cardBox.hidden = true; cardBox.style.display = 'none'; cardBox.setAttribute('role', 'dialog'); cardBox.setAttribute('aria-label', 'Your BAR card');
cardBox.style.cssText = 'position:fixed;inset:0;z-index:50;background:rgba(20,16,12,.72);place-items:center;align-content:center;gap:14px;padding:16px';
document.body.append(cardBox);
const closeCard = () => { cardBox.hidden = true; cardBox.style.display = 'none'; };
const openCard = b => { cardBox.replaceChildren(barCard({ seal: b.seal, title: 'Tonight', moment: { sentence: b.sentence, at: b.at } })); const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Close'; x.onclick = closeCard; cardBox.append(x); cardBox.hidden = false; cardBox.style.display = 'grid'; x.focus(); };
addEventListener('keydown', e => { if (e.key === 'Escape') closeCard(); });
/** A small seal you can tap to turn into the whole card. */
const thumb = b => `<button type="button" class="alt qb-thumb" data-qb="${esc(b.id)}" aria-label="Open the BAR card: ${esc(short(b.sentence))}" style="display:flex;gap:10px;align-items:center;text-align:left;min-height:64px;padding:6px 10px"><span style="width:52px;height:52px;flex:none;background:#1b120d;border-radius:8px;display:block">${sealSvg(b.seal, 'qt' + esc(b.id).slice(-5))}</span><span><b style="font-size:.78rem;letter-spacing:.06em;text-transform:uppercase;opacity:.8">A BAR the Elder handed you</b><br>${esc(short(b.sentence))}</span></button>`;

// ---------- the card and the acts ----------
const card = $('card'), cap = $('cap'); let capT;
function say(t, ms = 5000) { cap.textContent = t; cap.classList.add('on'); clearTimeout(capT); capT = setTimeout(() => cap.classList.remove('on'), ms); }
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function api(body) {
  const r = await fetch('/api/between/farm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ today: localDay(), ...body }) }); const j = await r.json().catch(() => ({}));
  if (!r.ok) { say(j.error || 'That did not work'); if (j.farm) { FARM = j.farm; drawSlots(); } return null; } FARM = j.farm; drawSlots(); return j; }
async function act(name, extra = {}) {
  if (name === 'till' || name === 'plant' || name === 'water' || name === 'reclear') { swing = 1; swingKind = name === 'till' ? 'till' : 'tend'; }
  const j = await api({ act: name, i: SEL, ...extra }); if (!j) return; if (name === 'pick') say('Picked. A harvest BAR and one vibeulon.'); else if (j.mint) say('One vibeulon minted.'); renderCard(); }
// the tool box at the gate and the satchel ring (farm-toolbox-look-2): kit.js draws the chest, the panel and the ring
const kit = createKit({ THREE, scene, camera, avatar, toon, mesh, PAL, V, FZ, GATE_W, $, esc, say, api, getFarm: () => FARM,
  satchelOf: f => (f && f.kit && Array.isArray(f.kit.satchel) ? f.kit.satchel : ['tool:hoe', 'tool:watering-can']),
  routeNear: (to, look) => { faceTo = look; routeTo(to); } });
async function plantSeed(i, seedId) { swing = 1; swingKind = 'tend'; const j = await api({ act: 'plant-seed', i, seedId }); if (!j) return; SATCHEL = j.satchelSeeds || []; kit.setSeeds(SATCHEL); kit.seedGone(seedId); renderCard(); }
const BASIC_MOVES = [['Wake Up', 'What is happening?'], ['Open Up', 'What energy is trying to get through?'], ['Clean Up', 'What move is missing?'], ['Grow Up', 'Who must I become?'], ['Show Up', 'What shall I create?']];
function renderCard() {
  if (PSEL != null) { const pc = PARCELS.find(x => x.id === PSEL); if (!pc) PSEL = null; else { card.hidden = false; card.className = 'card';
    card.innerHTML = `<h2>${esc(pc.label)}</h2>${pc.line ? `<p>${esc(pc.line)}</p>` : ''}<p>The farm heard you.</p><p>Compost lets this one go for good. It gives no seed and cannot be brought back.</p><div class="row"><button id="b-take">Put it in the satchel</button><button class="alt" id="b-not">Not yet</button><button class="alt" id="b-comp">Compost</button></div>`;
    $('b-take').onclick = () => parcelAct('take'); $('b-comp').onclick = () => parcelAct('compost'); $('b-not').onclick = () => { PSEL = null; renderCard(); }; return; } }
  if (SEL == null) { card.hidden = true; return; } const s = FARM.slots[SEL], p = s && s.plant; card.hidden = false; card.className = 'card' + (deep != null ? ' deepen' : '');
  const inp = (id, ph) => `<div class="row"><input id="${id}" maxlength="280" placeholder="${ph}" aria-label="${ph}"></div>`; let h = '';
  if (!s) h = `<h2>Untilled earth</h2><p>Swing the hoe to break this slot into rows.</p><div class="row"><button id="b-till" ${FARM.mana < 5 ? 'disabled' : ''}>Till it · 5 mana</button><button class="alt" id="b-x">Close</button></div>`;
  else if (s.state === 'tilled') h = `<h2>Soil</h2><p>Plant a BAR as a seed, with one line (one word is enough).</p>${SATCHEL.length ? `<h3>Plant from your satchel</h3><div class="row">${SATCHEL.map(x => `<button class="alt" data-seed="${esc(x.id)}">${esc(x.label)}</button>`).join('')}</div>` : ''}${QB.filter(b => !b.ended && !Object.values(FARM.slots).some(x => x && x.plant && x.plant.barId === b.id)).slice(0, 2).map(thumb).join('')}${inp('f-bar', 'The BAR to plant')}${inp('f-line', 'What you want from it')}<div class="row"><button id="b-plant">Kneel and plant</button><button class="alt" id="b-x">Close</button></div>`;
  // @ui-bible global-user-ui-bible-v0-1: a marked weed says in plain words what it blocks and when it can be cut.
  else if (s.weeds && s.weeds.length) h = `<h2>${esc(s.weeds.map(w => w.title).join(', '))}</h2><p>This weed was marked at the Commons computer${p ? ' and blocks ' + esc(p.line) : ''}. It can be cut once its cause is gone.</p><div class="row"><button class="ub-button" id="b-x">Close</button></div>`;
  else if (s.state === 'weeded') h = `<h2>${esc(p.line)}</h2><p>Weeds have crept over it. Your ${p.tendedDays} tended days wait underneath.</p>${inp('f-line', 'What kept you away?')}<div class="row"><button id="b-reclear" ${FARM.mana < 1 ? 'disabled' : ''}>Clear the weeds · 1 mana</button><button class="alt" id="b-x">Close</button></div>`;
  else if (p.ripe) h = `<h2>${esc(p.line)}</h2><p>Full. Ready to pick.</p>${qbById(p.barId) ? thumb(qbById(p.barId)) : ''}<div class="row"><button id="b-pick">Pick it</button><button class="alt" id="b-deep">Look closer</button><button class="alt" id="b-x">Close</button></div>`;
  else if (deep != null) h = `<div style="font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;color:#7a4a2c">A planted BAR, growing</div><h2 style="font-size:1.7rem;font-style:italic">${esc(p.line)}</h2><p>${p.tendedDays} of ${GROW} days. ${p.notes.length ? p.notes.map(n => `<i>${esc(n.line)}</i>`).join(', ') : ''}</p><b>What from today feeds this?</b>${inp('f-line', 'A line from your day')}<div class="row"><button id="b-aligned">Grow a leaf</button><button class="alt" id="b-ripe">It is done: ripen</button><button class="alt" id="b-x">Back to the field</button></div><p>The Protector is listening.</p>`;
  else if (p.lastTendedOn === localDay()) { const left = GROW - p.tendedDays;
    h = `<h2>${esc(p.line)}</h2><p><b>Watered today. Come back tomorrow.</b> ${p.tendedDays} of ${GROW} days, ${left} more waterings to go. Watering happens once a day.</p>${qbById(p.barId) ? thumb(qbById(p.barId)) : ''}<p>Want to work on it today? Pick a move, write one line, then ripen it.</p><div class="row" style="flex-wrap:wrap">${BASIC_MOVES.map(([n, q]) => `<button class="alt" data-move="${esc(q)}" title="${esc(q)}">${n}</button>`).join('')}</div>${inp('f-line', 'One line about what you did')}<div class="row"><button id="b-ripe">Ripen it</button><button class="alt" id="b-x">Close</button></div>`; }
  else h = `<h2>${esc(p.line)}</h2><p>${p.tendedDays} of ${GROW} days. Water once a day.</p>${qbById(p.barId) ? thumb(qbById(p.barId)) : ''}<div class="row"><button id="b-water" ${FARM.mana < 1 ? 'disabled' : ''}>Water · 1 mana</button><button class="alt" id="b-deep">Ripen it</button><button class="alt" id="b-x">Close</button></div>`;
  card.innerHTML = h; const on = (id, f) => { const b = $(id); if (b) b.onclick = f; }; const val = id => ($(id) ? $(id).value.trim() : '');
  on('b-x', () => { if (deep != null) closeDeepen(); else { SEL = null; selRing.visible = false; renderCard(); } }); on('b-deep', () => openDeepen(SEL)); on('b-till', () => act('till'));
  on('b-plant', () => { const bar = val('f-bar'), line = val('f-line'); if (!bar || !line) return say('A BAR and one line.'); act('plant', { barId: ($('f-bar').dataset.barId && $('f-bar').value === short(qbById($('f-bar').dataset.barId).sentence)) ? $('f-bar').dataset.barId : 'bar-' + bar.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '-' + Date.now().toString(36), line }); });
  card.querySelectorAll('[data-qb]').forEach(b => { b.onclick = () => { const q = qbById(b.dataset.qb); if (q) { if ($('f-bar')) { $('f-bar').value = short(q.sentence); $('f-bar').dataset.barId = q.id; } openCard(q); } }; });
  for (const b of card.querySelectorAll('[data-seed]')) b.onclick = () => plantSeed(SEL, b.dataset.seed);
  card.querySelectorAll('[data-move]').forEach(b => { b.onclick = () => { const f = $('f-line'); if (f) { f.placeholder = b.dataset.move; f.focus(); } }; });
  on('b-water', () => act('water')); on('b-reclear', () => { const line = val('f-line'); if (!line) return say('One line about what kept you away.'); act('reclear', { line }); });
  on('b-ripe', () => { const line = val('f-line'); if (!line) return say('One line about what you did.'); act('ripen', { line }); });
  on('b-aligned', () => { const line = val('f-line'); if (!line) return say('One line from your day.'); act('water', { aligned: 'line:' + line.slice(0, 60) }); }); on('b-pick', () => act('pick'));
}

// ---------- input: tap a slot to walk to it and choose ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
renderer.domElement.addEventListener('pointerdown', e => {
  if (deep != null) return; ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); { if (ray.intersectObject(kit.chest, true).length && !kit.isOpen()) { SEL = null; selRing.visible = false; PSEL = null; renderCard(); kit.open(); return; } if (kit.isOpen()) return; }
  { const hit = ray.intersectObjects(shelfGroup.children, true).find(h => h.object.userData.parcel); if (hit) { PSEL = hit.object.userData.parcel; SEL = null; selRing.visible = false; renderCard(); return; } } const p = V(); if (!ray.ray.intersectPlane(groundPlane, p)) return;
  const c = Math.round(p.x / STEP + (COLS - 1) / 2), r = Math.round(p.z / STEP + (ROWS - 1) / 2); if (c < 0 || c >= COLS || r < 0 || r >= ROWS) { faceTo = null; routeTo(V(Math.max(STREAM_X + 1.4, Math.min(10, p.x)), 0, Math.max(-7, Math.min(9, p.z)))); return; }
  SEL = r * COLS + c; selRing.visible = true; const [x, z] = slotXZ(SEL); selRing.position.set(x, 0.13, z); walkTo(SEL); renderCard();
  const hs = kit.heldSeed(); if (hs) { const sl = FARM.slots[SEL]; if (sl && sl.state === 'tilled') plantSeed(SEL, hs); else say(sl ? 'This bed is taken.' : 'Till this bed first, then plant.', 3000); } });
$('homeBtn').onclick = () => { location.href = '/between/'; };

// ---------- loop ----------
const clock = new THREE.Clock();
function tick() { const dt = Math.min(0.05, clock.getDelta()); const p = avatar.position;
  if (goal) { const d = goal.clone().sub(p); d.y = 0; const L = d.length(); if (L < 0.05) { goal = route.length ? route.shift() : null; if (!goal && faceTo) avatar.rotation.y = Math.atan2(faceTo.x - p.x, faceTo.z - p.z); } else { const st = Math.min(L, 2.6 * dt); p.addScaledVector(d.normalize(), st); avatar.rotation.y = Math.atan2(d.x, d.z); bob += dt * 10; } }
  if (swing > 0) swing = Math.max(0, swing - dt * (swingKind === 'till' ? 1.4 : 0.9));
  if (CU) cultivator(dt, !!goal);
  else { avatar.children[0].position.y = 0.85 + (goal ? Math.sin(bob) * 0.03 : 0); arm.rotation.x = swing > 0 ? -Math.sin((1 - swing) * Math.PI) * 1.4 : 0; }
  // the gate swings open as she comes near it, and closes behind her
  const near = Math.hypot(p.x, p.z - FZ) < 1.9; for (const g of gateLeaves) { g.open += ((near ? 1 : 0) - g.open) * Math.min(1, dt * 4); g.hinge.rotation.y = g.s * g.open * 1.45; }
  if (selRing.visible) selRing.scale.setScalar(1 + Math.sin(performance.now() / 300) * 0.06);
  sealFrame(performance.now()); kit.frame(dt, deep != null); frame(dt); renderer.render(scene, camera); requestAnimationFrame(tick); }

// ---------- first entry: the whole field from above; later, a short walk-in ----------
(async () => {
  const r = await fetch('/api/between/farm?today=' + localDay()); if (!r.ok) { $('loading').textContent = r.status === 401 ? 'Sign in to bars-engine to open your farm' : 'The farm could not open'; return; }
  const j = await r.json(); FARM = j.farm; first = j.first; drawSlots(); drawWorld(j.world); setParcels(j); fieldSpirits();
  await Promise.all([api({ act: 'enter' }), loadCultivator(), loadQB()]);
  const IN = V(0, 0, FZ - 1.3);   // inside the gate, in front of the first row
  if (first) { camPos.set(0, 18, 14); camLook.set(0, 0, 0); say('Your own land, fenced and waiting. Every slot is bare earth until you till it.', 7000); avatar.position.set(0, 0, FZ + 2.2); setTimeout(() => { faceTo = V(0, 0, 0); routeTo(IN); }, 3500); }
  else { avatar.position.set(0, 0, FZ + 3.2); faceTo = V(0, 0, 0); routeTo(IN); }
  $('loading').classList.add('gone'); tick();
  if (j.shippedNotice) setTimeout(() => say(j.shippedNotice, 8000), first ? 8000 : 1500);   // H-ship-notice: one plain line, no email, no push
  if (Q.get('deepen') != null) openDeepen(+Q.get('deepen'));
})();
window.__farm = { drawWorld, setParcels, openParcel: id => { PSEL = id; SEL = null; renderCard(); }, act, api, get farm() { return FARM; }, select: i => { SEL = i; selRing.visible = true; const [x, z] = slotXZ(i); selRing.position.set(x, 0.13, z); walkTo(i); renderCard(); }, openDeepen };
