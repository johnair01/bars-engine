// The First Hearth's builder: turns layout(params) into meshes. It reads hearth.js's layout and kit.js's hall() and adds only
// what layout() derived on top (stair treads, the reading sill's shelf, the heart and its finial, the lantern). Nothing here
// decides a rule. hall@2 (pass first-hearth-moves-1_2026-12-01, Sage (d)): each stone gives the hall its own materials; fire
// stays exactly as kit.js draws it; fire and wood differ by texture (plaster against vertical cedar boards).
import * as THREE from 'three';
import { materials, hall, box, roof, tex, blocks, RND } from '/sect/heaven/kit.js';
import { layout, DOOR_YAW, BASE } from './hearth.js';

// ---- the materials of each stone ----------------------------------------------------------------------------------------
const std = (o) => new THREE.MeshStandardMaterial(o);
/** Vertical boards (cedar) or horizontal planks (bare timber): a board texture with joints and grain. */
const boards = (base, joint, seed, vertical) => (x, w, h) => { const rnd = RND(seed); x.fillStyle = base; x.fillRect(0, 0, w, h);
  const n = 10, bw = (vertical ? w : h) / n;
  for (let i = 0; i < n; i++) { const sh = (rnd() - 0.5) * 26; x.fillStyle = `rgba(${sh > 0 ? '255,235,210' : '40,20,10'},${Math.abs(sh) / 120})`;
    if (vertical) x.fillRect(i * bw, 0, bw, h); else x.fillRect(0, i * bw, w, bw);
    for (let k = 0; k < 30; k++) { x.fillStyle = `rgba(40,22,12,${0.05 + 0.08 * rnd()})`; const a = i * bw + rnd() * bw;
      if (vertical) x.fillRect(a, rnd() * h, 1 + rnd() * 1.5, 20 + rnd() * 120); else x.fillRect(rnd() * w, a, 20 + rnd() * 120, 1 + rnd() * 1.5); }
    x.fillStyle = joint; if (vertical) x.fillRect(i * bw, 0, 3, h); else x.fillRect(0, i * bw, w, 3); } };
/** Rammed earth: horizontal strata of ochre, umber and pale clay, with pebbles. */
const strata = (x, w, h) => { const rnd = RND(71), cols = ['#b4825a', '#a6764f', '#bd8e64', '#9c6c47', '#c29a70']; let y = 0;
  while (y < h) { const t = 22 + rnd() * 40, a = rnd() * 6, f = 0.01 + rnd() * 0.02; x.fillStyle = cols[Math.floor(rnd() * cols.length)];
    x.beginPath(); x.moveTo(0, y); for (let i = 0; i <= w; i += 16) x.lineTo(i, y + Math.sin(i * f + a) * 3); x.lineTo(w, h); x.lineTo(0, h); x.fill(); y += t; }
  for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '70,50,30' : '220,200,170'},${0.15 + 0.25 * rnd()})`; x.beginPath(); x.arc(rnd() * w, rnd() * h, 0.8 + 2 * rnd(), 0, 7); x.fill(); } };
/** A smooth lime plaster of one colour with soft streaks (kit's red plaster, recoloured). */
const plasterOf = (base, dark, light, seed) => (x, w, h) => { const rnd = RND(seed); x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 1200; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? dark : light},${0.03 + 0.05 * rnd()})`; x.fillRect(rnd() * w, rnd() * h, 3 + 14 * rnd(), 2 + 8 * rnd()); }
  const g = x.createLinearGradient(0, h * 0.8, 0, h); g.addColorStop(0, 'rgba(30,30,34,0)'); g.addColorStop(1, 'rgba(30,30,34,0.4)'); x.fillStyle = g; x.fillRect(0, h * 0.8, w, h * 0.2); };
/** The lattice doors, framed in the stone's own colour. */
const lattice = (bg, bar, frame) => tex(256, 256, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = bar; x.lineWidth = 5;
  for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * w / 8, 0); x.lineTo(i * w / 8, h); x.stroke(); x.beginPath(); x.moveTo(0, i * h / 8); x.lineTo(w, i * h / 8); x.stroke(); }
  x.lineWidth = 14; x.strokeStyle = frame; x.strokeRect(0, 0, w, h); x.fillStyle = frame; x.fillRect(0, h * 0.72, w, h * 0.28); });
/** The painted beam, in the stone's own two colours and a gilt edge. */
const beam = (ground, disc, ring, gilt) => tex(1024, 128, (x, w, h) => { x.fillStyle = ground; x.fillRect(0, 0, w, h); x.fillStyle = gilt; x.fillRect(0, 0, w, 8); x.fillRect(0, h - 8, w, 8);
  for (let i = 0; i < 9; i++) { const cx = (i + 0.5) * w / 9; x.fillStyle = disc; x.beginPath(); x.ellipse(cx, h / 2, 46, 38, 0, 0, 7); x.fill(); x.strokeStyle = ring; x.lineWidth = 5; x.beginPath(); x.ellipse(cx, h / 2, 34, 26, 0, 0, 7); x.stroke(); x.fillStyle = gilt; x.beginPath(); x.arc(cx, h / 2, 9, 0, 7); x.fill(); } });

const STONE = {
  // metal: silver-grey plaster, bell-bronze columns and brackets, pale granite plinth, blue-grey tiles
  metal: M => { M.lacR = std({ color: 0x7a5a32, roughness: 0.35, metalness: 0.75 }); M.plaster = std({ map: tex(512, 512, plasterOf('#b9bcc0', '70,74,80', '235,238,242', 31)), roughness: 0.8 });
    M.plinth = std({ map: tex(512, 128, blocks('#c9ccd0', 41, 1, false), [3, 1]), roughness: 0.85 }); M.painted = std({ map: beam('#59606a', '#8c6a3a', '#e8e6e0', '#c9a45a'), roughness: 0.6 });
    M.brk = std({ color: 0x6c7480, roughness: 0.5, metalness: 0.4 }); M.brkG = std({ color: 0xa47e46, roughness: 0.35, metalness: 0.7 });
    M.door = std({ map: lattice('#2c2f34', '#8e939a', '#5e4a2e'), roughness: 0.6 }); M.tileTint = 0xe2e8f0; M.drum = std({ color: 0xa47e46, roughness: 0.35, metalness: 0.7 }); },
  // water: black lacquer columns, blue-grey plaster, slate plinth, dark tiles
  water: M => { M.lacR = std({ color: 0x14161b, roughness: 0.22, metalness: 0.1 }); M.plaster = std({ map: tex(512, 512, plasterOf('#5f6f80', '30,38,50', '160,178,196', 33)), roughness: 0.85 });
    M.plinth = std({ map: tex(512, 128, blocks('#6d7580', 43, 1, false), [3, 1]), roughness: 0.9 }); M.painted = std({ map: beam('#1d2430', '#3e5878', '#c8d2dc', '#9aa6b4'), roughness: 0.5 });
    M.brk = std({ color: 0x2a3a52, roughness: 0.5 }); M.brkG = std({ color: 0x8a96a6, roughness: 0.4, metalness: 0.4 });
    M.door = std({ map: lattice('#1a1c22', '#4a5a70', '#14161b'), roughness: 0.5 }); M.tileTint = 0xb4c2d6; M.drum = std({ color: 0x3a4250, roughness: 0.6 }); },
  // wood: cedar columns and vertical cedar boards, a green-painted beam, warm stone
  wood: M => { M.lacR = std({ color: 0x8e5634, roughness: 0.7 }); M.plaster = std({ map: tex(512, 512, boards('#9a5f3a', 'rgba(50,26,14,0.7)', 73, true), [2, 1]), roughness: 0.75 });
    M.plinth = std({ map: tex(512, 128, blocks('#c8b894', 45, 1, true), [3, 1]), roughness: 0.9 }); M.painted = std({ map: beam('#3d5c34', '#6f8a4a', '#e6dcc0', '#c8a457'), roughness: 0.7 });
    M.brk = std({ color: 0x3d5c34, roughness: 0.7 }); M.brkG = std({ color: 0xb08a4a, roughness: 0.6, metalness: 0.2 });
    M.door = std({ map: lattice('#3a2416', '#a0704a', '#6a3d22'), roughness: 0.7 }); M.tileTint = 0xd2dcc4; },
  fire: () => {},                                                   // exactly as kit.js draws the sect's halls
  // earth: rammed-earth strata walls, dark timber, buff stone, brown-grey tiles
  earth: M => { M.lacR = std({ color: 0x3e2a1c, roughness: 0.75 }); M.plaster = std({ map: tex(512, 512, strata), roughness: 0.97 });
    M.plinth = std({ map: tex(512, 128, blocks('#b9a27c', 47, 1, true), [3, 1]), roughness: 0.92 }); M.painted = std({ map: beam('#6b4a2c', '#b08a52', '#e9dcc0', '#d2b06a'), roughness: 0.7 });
    M.brk = std({ color: 0x6b4a2c, roughness: 0.7 }); M.brkG = std({ color: 0xc09a58, roughness: 0.6, metalness: 0.15 });
    M.door = std({ map: lattice('#2e2116', '#8a6a44', '#4a3322'), roughness: 0.75 }); M.tileTint = 0xe6d8c6; },
  // left unnamed: bare, unpainted timber everywhere, planks for walls, a plain beam
  bare: M => { M.lacR = std({ color: 0xb48c5e, roughness: 0.85 }); M.plaster = std({ map: tex(512, 512, boards('#c39d70', 'rgba(90,60,34,0.6)', 79, false), [1, 2]), roughness: 0.85 });
    M.painted = std({ map: tex(256, 64, boards('#b08a5e', 'rgba(90,60,34,0.5)', 83, false), [4, 1]), roughness: 0.85 });
    M.brk = M.raw; M.brkG = M.raw; M.door = std({ map: lattice('#4a3522', '#c39d70', '#9a7650'), roughness: 0.8 }); M.tileTint = 0xece6dc; M.drum = M.raw; },
};
const CACHE = {};
/** kit.js materials(), then the stone's own: columns, walls, plinth, beam, brackets, doors and the tile's tint. */
export function mats(element = 'fire') {
  if (CACHE[element]) return CACHE[element];
  const M = materials(); (STONE[element] || STONE.fire)(M);
  if (M.tileTint) { M.tile = M.tile.clone(); M.tile.color = new THREE.Color().setHex(M.tileTint, THREE.LinearSRGBColorSpace); M.tileM = M.tileM.clone(); M.tileM.color.multiply(new THREE.Color().setHex(M.tileTint, THREE.LinearSRGBColorSpace)); }
  M.gilt = std({ color: 0xc8a457, roughness: 0.35, metalness: 0.8 });
  return (CACHE[element] = M);
}

// ---- the heart: the thing at the hall's centre, and its small gilt twin on the ridge ------------------------------------
const cyl = (g, r0, r1, h, m, x, y, z, s = 16) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, s), m); c.position.set(x, y, z); c.castShadow = c.receiveShadow = true; g.add(c); return c; };
const HEART = {
  // a brazier: a bronze bowl on three legs, embers glowing
  fire: (g, M, s = 1) => { const br = std({ color: 0x6a4a2a, roughness: 0.4, metalness: 0.7 });
    for (let i = 0; i < 3; i++) { const a = i * 2.094, l = cyl(g, 0.035 * s, 0.03 * s, 0.6 * s, br, Math.cos(a) * 0.22 * s, 0.3 * s, Math.sin(a) * 0.22 * s, 6); l.rotation.z = Math.cos(a) * 0.15; l.rotation.x = -Math.sin(a) * 0.15; }
    cyl(g, 0.36 * s, 0.2 * s, 0.24 * s, br, 0, 0.7 * s, 0, 20);
    const e = cyl(g, 0.32 * s, 0.32 * s, 0.03 * s, std({ color: 0xff7a2a, emissive: 0xff5a1a, emissiveIntensity: 1.4, roughness: 0.9 }), 0, 0.8 * s, 0, 20); e.castShadow = false; },
  // a basin: a wide stone bowl of still water on a plinth
  water: (g, M, s = 1) => { const st = std({ color: 0x8d949c, roughness: 0.85 });
    cyl(g, 0.22 * s, 0.3 * s, 0.4 * s, st, 0, 0.2 * s, 0, 20); cyl(g, 0.55 * s, 0.4 * s, 0.26 * s, st, 0, 0.53 * s, 0, 28);
    const w = cyl(g, 0.5 * s, 0.5 * s, 0.02 * s, std({ color: 0x24384c, roughness: 0.05, metalness: 0.3 }), 0, 0.64 * s, 0, 28); w.castShadow = false; },
  // a young tree in a square planter
  wood: (g, M, s = 1) => { box(g, 0.7 * s, 0.4 * s, 0.7 * s, M.plinth, 0, 0.2 * s, 0); box(g, 0.6 * s, 0.03 * s, 0.6 * s, M.earth, 0, 0.41 * s, 0);
    cyl(g, 0.05 * s, 0.08 * s, 1.1 * s, M.bark, 0, 0.95 * s, 0, 8);
    const leaf = std({ color: 0x6f9a48, roughness: 0.85, flatShading: true }), rnd = RND(5);
    for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry((0.2 + 0.12 * rnd()) * s, 0), leaf); b.position.set((rnd() - 0.5) * 0.5 * s, (1.35 + rnd() * 0.4) * s, (rnd() - 0.5) * 0.5 * s); b.castShadow = true; g.add(b); } },
  // a bell: bronze, hung in a small timber frame
  metal: (g, M, s = 1) => { const br = std({ color: 0x8a6a3a, roughness: 0.3, metalness: 0.8 });
    for (const x of [-0.42, 0.42]) box(g, 0.08 * s, 1.75 * s, 0.08 * s, M.wood, x * s, 0.875 * s, 0); box(g, 1.0 * s, 0.1 * s, 0.12 * s, M.wood, 0, 1.72 * s, 0);
    const p = [[0, 0], [0.26, 0], [0.25, 0.08], [0.2, 0.3], [0.17, 0.55], [0.1, 0.62], [0, 0.64]].map(([r, y]) => new THREE.Vector2(r * s, y * s));
    const bell = new THREE.Mesh(new THREE.LatheGeometry(p, 24), br); bell.position.y = 0.98 * s; bell.castShadow = true; g.add(bell); cyl(g, 0.02 * s, 0.02 * s, 0.1 * s, br, 0, 1.65 * s, 0, 6); },
  // a standing stone: rough, upright, on a low base
  earth: (g, M, s = 1) => { box(g, 0.8 * s, 0.12 * s, 0.6 * s, M.plinth, 0, 0.06 * s, 0);
    const geo = new THREE.BoxGeometry(0.5 * s, 1.5 * s, 0.32 * s, 2, 4, 2), pos = geo.attributes.position, rnd = RND(9);
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) * (1 - 0.25 * (y / (1.5 * s) + 0.5)) + (rnd() - 0.5) * 0.03 * s); pos.setZ(i, pos.getZ(i) + (rnd() - 0.5) * 0.03 * s); }
    geo.computeVertexNormals(); const m = new THREE.Mesh(geo, std({ color: 0x8d8070, roughness: 0.95, flatShading: true })); m.position.y = 0.87 * s; m.castShadow = true; g.add(m); },
  // left open: a stone lantern, its window lit
  open: (g, M, s = 1) => { const st = std({ color: 0xa8a294, roughness: 0.9 });
    box(g, 0.5 * s, 0.12 * s, 0.5 * s, st, 0, 0.06 * s, 0); cyl(g, 0.09 * s, 0.11 * s, 0.75 * s, st, 0, 0.5 * s, 0, 8); box(g, 0.46 * s, 0.08 * s, 0.46 * s, st, 0, 0.91 * s, 0);
    box(g, 0.34 * s, 0.3 * s, 0.34 * s, std({ color: 0xffd08a, emissive: 0xffb060, emissiveIntensity: 0.9, roughness: 0.7 }), 0, 1.1 * s, 0);
    const r = new THREE.Mesh(new THREE.ConeGeometry(0.42 * s, 0.26 * s, 4), st); r.rotation.y = Math.PI / 4; r.position.y = 1.38 * s; r.castShadow = true; g.add(r); cyl(g, 0.04 * s, 0.06 * s, 0.12 * s, st, 0, 1.56 * s, 0, 8); },
};
/** The ridge finial: the heart, small and gilt, so the choice shows from outside (Architect). */
function finial(g, becomes, at) {
  const f = new THREE.Group(), M = { ...mats('fire') }, gilt = mats('fire').gilt || std({ color: 0xc8a457, metalness: 0.8, roughness: 0.35 });
  const G = new THREE.Group(); HEART[becomes](G, M, 0.55); G.traverse(o => { if (o.isMesh && !(o.material.emissive && o.material.emissiveIntensity > 0.5)) o.material = gilt; });
  box(f, 0.14, 0.18, 0.14, gilt, 0, 0.09, 0); G.position.y = 0.16; f.add(G); f.position.set(at[0], at[1] + 0.17, at[2]); g.add(f); return f;
}

/** One hall at a plot: a group in the hall's own frame, turned by its door's yaw. stage: none | plinth | frame | half | full. */
export function buildHall(plot, params, stage = 'full') {
  const L = layout(params), M = mats(L.element), g = new THREE.Group(), pav = L.opening === 'open';
  if (stage !== 'none') {
    // kit.js draws a pavilion's finished state as stage 'open'; its half state is the frame with the roof part-tiled
    const kitStage = pav && stage === 'full' ? 'open' : pav && stage === 'half' ? 'frame' : stage;
    g.add(hall(M, { ...L.hall, stage: kitStage }));
    if (pav && stage === 'half') { const RY = BASE + L.size.ph + 0.22; roof(g, M, { w: L.size.w, d: L.size.d, y: RY, rise: Math.min(2.4, 0.3 * (L.size.w + L.size.d) / 2 + 0.6), rows: 0.35, lite: true }); }
  }
  if (L.heart && stage !== 'none' && stage !== 'plinth') { const h = new THREE.Group(); HEART[L.heart.becomes](h, M, 1); h.position.set(...L.heart.at); h.userData.kind = 'heart'; g.add(h);
    if (stage === 'full') finial(g, L.heart.becomes, L.heart.finial); }
  if (stage === 'full') {
    for (const t of L.stairs) { box(g, t.x1 - t.x0, t.y, t.z1 - t.z0, M.plinth, (t.x0 + t.x1) / 2, t.y / 2, (t.z0 + t.z1) / 2);
      // the gold nosing on every tread's outer edge (Environment Bible v1.0, his ruling)
      const n = 0.03, ox = t.side === 'e' ? t.x1 - n / 2 : t.side === 'w' ? t.x0 + n / 2 : (t.x0 + t.x1) / 2, oz = t.side === 's' ? t.z1 - n / 2 : t.side === 'n' ? t.z0 + n / 2 : (t.z0 + t.z1) / 2;
      const ew = t.side === 'e' || t.side === 'w'; box(g, ew ? n : t.x1 - t.x0, 0.02, ew ? t.z1 - t.z0 : n, M.gilt, ox, t.y + 0.005, oz); }
    // a door hall shows its door: two lattice leaves swung in at the open bay; a gate hall shows a passage: a plaque over the
    // opening and a paved way that runs up to it and out the back (so door and gate halls differ from the front, Sage (f))
    const [gx0, gx1] = L.gate, gw = gx1 - gx0, dz = L.size.d / 2 - 0.22, top = BASE + L.size.ph;
    if (L.opening === 'door') for (const sgn of [-1, 1]) { const leaf = new THREE.Mesh(new THREE.BoxGeometry(gw / 2, top - BASE - 0.5, 0.05), M.door);
      const hinge = new THREE.Group(); hinge.position.set(sgn < 0 ? gx0 : gx1, BASE + (top - BASE - 0.5) / 2 + 0.05, dz); hinge.rotation.y = sgn * -1.15;
      leaf.position.x = -sgn * gw / 4; leaf.castShadow = true; hinge.add(leaf); g.add(hinge); }
    if (L.opening === 'through') { box(g, gw * 0.7, 0.42, 0.06, M.brkG, (gx0 + gx1) / 2, top - 0.62, L.size.d / 2 - 0.08); box(g, gw * 0.6, 0.3, 0.07, M.door, (gx0 + gx1) / 2, top - 0.62, L.size.d / 2 - 0.06);
      const r = L.reach; for (const [z0, z1] of [[r.z1, r.z1 + 2.6], [r.z0 - 2.6, r.z0]]) box(g, gw + 0.2, 0.03, z1 - z0, M.paving, (gx0 + gx1) / 2, 0.015, (z0 + z1) / 2); }
    const [sx, sy, sz] = L.spots.find(s => s.id === 'reading-sill').at;                       // the sill the plan derived: a shelf stands on it
    box(g, 0.9, 0.05, 0.42, M.wood, sx, sy - 0.04, sz); const lh = sy - 0.065 - BASE;
    box(g, 0.06, lh, 0.34, M.wood, sx - 0.4, BASE + lh / 2, sz); box(g, 0.06, lh, 0.34, M.wood, sx + 0.4, BASE + lh / 2, sz);
  }
  g.position.set(plot.x, 0, plot.z); g.rotation.y = DOOR_YAW[params.door];
  g.userData = { plot: plot.id, params: { ...params }, stage };
  return g;
}

/** The paper lantern, hung at the beam hook (a point light inside it). Local to the hall's frame. */
export function buildLantern(L) {
  const g = new THREE.Group(), at = L.spots.find(s => s.id === 'beam-hook').at;
  const paper = new THREE.MeshStandardMaterial({ color: 0xf0a050, emissive: 0xf0a050, emissiveIntensity: 1.1, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), paper); body.scale.y = 1.25; g.add(body);
  const rim = new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.7 });
  for (const y of [0.27, -0.27]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 12), rim); c.position.y = y; g.add(c); }
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 6), rim); cord.position.y = 0.75; g.add(cord);
  const light = new THREE.PointLight(0xffb866, 5, 9, 2); g.add(light);
  g.position.set(at[0], at[1], at[2]); g.userData.kind = 'lantern';
  return g;
}

/** Rope and four stakes round what a hall with these parameters would cover (the stair included); green when it fits the plot. */
export function buildStakes(plot, params, fits) {
  const L = layout(params), r = L.reach, g = new THREE.Group();
  const col = fits ? 0xe8d9a0 : 0xc0392b, m = new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.8 }), rope = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 });
  const c = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
  c.forEach(([x, z], i) => { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), m); s.position.set(x, 0.45, z); s.castShadow = true; g.add(s);
    const [x2, z2] = c[(i + 1) % 4], len = Math.hypot(x2 - x, z2 - z), seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.03), rope);
    seg.position.set((x + x2) / 2, 0.75, (z + z2) / 2); seg.rotation.y = -Math.atan2(z2 - z, x2 - x); g.add(seg); });
  g.position.set(plot.x, 0, plot.z); g.rotation.y = DOOR_YAW[params.door];
  return g;
}

export const FLOOR_Y = BASE + 0.02;
