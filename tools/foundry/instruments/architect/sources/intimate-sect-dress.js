// Intimate Sect courtyards, the first dressed round (Bible v1.1, step 5, toward 1E.1D: the recommended answer on
// efx-sect-reference-q-1). This file only changes how the map looks. Nothing here adds ground, a wall or a route: the walk
// still reads map.json through nav.js, solids are only re-skinned, and the fall guards (draw false) are never drawn.
// Added pieces sit on a solid (lanterns on posts, vines on wall tops, a teapot on a table), up out of reach (the
// pavilion roof, the blossom canopy), flat on the floor (rings, petals, cushions), or outside the map bounds (cliffs, sky).
//
// The sect's look, read from 1E.1D (Bible v1.1, "The Intimate Sect's look"): warm cream-pink carved stone with round
// arches and gold line inlay; pale flagstones with petals; concentric gold rings on the practice floor; rose-maroon
// banners with a gold emblem; warm box lanterns; a pink blossom canopy and flowering vines; a timber pavilion with a
// ribbed roof; a golden low sun, a lavender-pink sky, and cliffs with waterfalls in haze. Every texture is drawn here.
// Decor that can hide something from a camera carries userData.decor, so place_cams.mjs counts it as an occluder.
import * as THREE from 'three';

const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const toTex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const speckle = (g, n, r, amt, S, R, H = S) => { for (let i = 0; i < n; i++) { const v = (R() - 0.5) * amt; g.fillStyle = `rgba(${v > 0 ? '255,248,240' : '60,30,30'},${Math.abs(v) / 255})`; g.fillRect(R() * S, R() * H, 1 + R() * r, 1 + R() * r); } };

// ---- palette: one place for every colour this round reads from 1E.1D ---------------------------------------------------
const C = {
  stone: [234, 220, 208], stoneDeep: [212, 190, 178], mortar: '#b89c94', gold: '#d9b25a', goldGlow: '#f0c56a',
  flag: [238, 228, 220], joint: '#bfa9a2', petal: ['#f2a7b8', '#e98ba3', '#f7c4cf'],
  banner: '#8e3a46', bannerDeep: '#6e2a36', timber: '#8a5a3a', timberDeep: '#5e3c26', cushion: 0xb5545f,
  leaf: [92, 128, 72], blossom: [0xf0a6bb, 0xe98aa4, 0xf6c2cf, 0xdc7f98],
};

// ---- textures --------------------------------------------------------------------------------------------------------
const T = {};
function carvedStone(S = 256) { // soft-edged courses of warm cream-pink stone, thin mortar, faint veining: one tile is 2 m
  const [c, g] = canvas(S), R = rng(11), rows = 3, h = S / rows; g.fillStyle = C.mortar; g.fillRect(0, 0, S, S);
  for (let r = 0; r < rows; r++) {
    const n = 2 + (r % 2), w = S / n, off = (r % 2) * w * 0.5;
    for (let i = -1; i <= n; i++) {
      const v = (R() - 0.5) * 16, [a, b, d] = C.stone; g.fillStyle = `rgb(${a + v},${b + v},${d + v})`;
      g.beginPath(); g.roundRect(i * w + off + 2, r * h + 2, w - 4, h - 4, 7); g.fill();
      const gr = g.createLinearGradient(0, r * h, 0, r * h + h); gr.addColorStop(0, 'rgba(255,245,235,.25)'); gr.addColorStop(1, 'rgba(120,80,70,.12)'); g.fillStyle = gr; g.beginPath(); g.roundRect(i * w + off + 2, r * h + 2, w - 4, h - 4, 7); g.fill();
    }
  }
  speckle(g, 1400, 1.5, 34, S, R); return toTex(c);
}
function flagstones(S = 512) { // pale irregular slabs, thin low-contrast joints, pink petals: one tile is 8 m
  const [c, g] = canvas(S), R = rng(13); g.fillStyle = C.joint; g.fillRect(0, 0, S, S); let y = 0;
  while (y < S - 4) {
    const h = Math.min(S - y, 22 + R() * 26); let x = -R() * 50; // round 3: smaller setts, nearer 1E.1D's paving
    while (x < S) { const w = 26 + R() * 46, v = (R() - 0.5) * 14, [a, b, d] = C.flag; g.fillStyle = `rgb(${a + v},${b + v - 2},${d + v - 3})`; g.beginPath(); g.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 5); g.fill(); x += w; }
    y += h;
  }
  speckle(g, 2600, 1.4, 22, S, R);
  for (let i = 0; i < 240; i++) { g.fillStyle = C.petal[i % 3]; g.save(); g.translate(R() * S, R() * S); g.rotate(R() * 6); g.beginPath(); g.ellipse(0, 0, 3 + R() * 2.5, 1.6 + R(), 0, 0, 7); g.fill(); g.restore(); }
  return toTex(c);
}
// a façade of round arches, one arch per tile; lit: the opening glows warm (a lived-in arcade), else a shallow blind arch
function arcade(lit, S = 256) {
  const [c, g] = canvas(S), [e, ge] = canvas(S), R = rng(lit ? 31 : 37);
  g.fillStyle = C.mortar; g.fillRect(0, 0, S, S);
  const rows = 4, h = S / rows; for (let r = 0; r < rows; r++) for (let i = -1; i < 3; i++) { const w = S / 2, v = (R() - 0.5) * 14, [a, b, d] = C.stone; g.fillStyle = `rgb(${a + v},${b + v},${d + v})`; g.beginPath(); g.roundRect(i * w + (r % 2) * w / 2 + 2, r * h + 2, w - 4, h - 4, 6); g.fill(); }
  speckle(g, 900, 1.5, 30, S, R);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S);
  const cx = S / 2, top = S * 0.16, half = S * (lit ? 0.3 : 0.27), spring = top + half; // canvas y grows down: the arch's crown is at `top`
  const archPath = (k = 0) => { g.beginPath(); g.moveTo(cx - half - k, S); g.lineTo(cx - half - k, spring); g.arc(cx, spring, half + k, Math.PI, 0); g.lineTo(cx + half + k, S); };
  archPath(10); g.fillStyle = `rgb(${C.stoneDeep.join(',')})`; g.fill(); // the voussoir ring, a step deeper
  if (lit) {
    archPath(); const gr = g.createLinearGradient(0, top, 0, S); gr.addColorStop(0, '#5a3426'); gr.addColorStop(0.55, '#8a5232'); gr.addColorStop(1, '#e0a25a'); g.fillStyle = gr; g.fill();
    ge.beginPath(); ge.moveTo(cx - half, S); ge.lineTo(cx - half, spring); ge.arc(cx, spring, half, Math.PI, 0); ge.lineTo(cx + half, S); const ee = ge.createLinearGradient(0, top, 0, S); ee.addColorStop(0, '#1a0c04'); ee.addColorStop(1, '#a8601e'); ge.fillStyle = ee; ge.fill();
  } else { archPath(); g.fillStyle = 'rgba(150,110,100,.38)'; g.fill(); }
  for (const [ctx, col, lw] of [[g, C.gold, 3], [ge, '#6a4a10', 3]]) { // the gold line round the arch and the band under the coping
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(cx - half - 16, S); ctx.lineTo(cx - half - 16, spring); ctx.arc(cx, spring, half + 16, Math.PI, 0); ctx.lineTo(cx + half + 16, S); ctx.stroke();
    ctx.fillStyle = col; ctx.fillRect(0, S * 0.045, S, 3);
  }
  return { map: toTex(c), emissiveMap: toTex(e) };
}
function rings(S = 512) { // the practice floor: pale stone with concentric gold rings and four short spokes, on the disc's own UVs
  const [c, g] = canvas(S), R = rng(17), m = S / 2; g.fillStyle = `rgb(${C.flag.join(',')})`; g.fillRect(0, 0, S, S); speckle(g, 3000, 1.6, 24, S, R);
  for (const [r, w] of [[0.97, 7], [0.86, 3], [0.66, 4], [0.47, 3], [0.28, 3], [0.1, 3]]) { g.strokeStyle = C.gold; g.lineWidth = w; g.beginPath(); g.arc(m, m, r * m, 0, 7); g.stroke(); }
  g.lineWidth = 2; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.moveTo(m + Math.cos(a) * 0.47 * m, m + Math.sin(a) * 0.47 * m); g.lineTo(m + Math.cos(a) * 0.66 * m, m + Math.sin(a) * 0.66 * m); g.stroke(); }
  for (let i = 0; i < 26; i++) { g.fillStyle = C.petal[i % 3]; g.beginPath(); g.ellipse(R() * S, R() * S, 4, 2, R() * 3, 0, 7); g.fill(); }
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
function bannerTex() { // rose-maroon cloth, a gold border and a gold emblem (a circle over a three-stroke flame)
  const [c, g] = canvas(64, 192); g.fillStyle = C.banner; g.fillRect(0, 0, 64, 192); g.fillStyle = C.bannerDeep; g.fillRect(0, 170, 64, 22);
  g.strokeStyle = C.gold; g.lineWidth = 3; g.strokeRect(5, 4, 54, 160); g.lineWidth = 3; g.beginPath(); g.arc(32, 62, 13, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(32, 80); g.lineTo(32, 128); g.moveTo(22, 96); g.quadraticCurveTo(32, 110, 42, 96); g.moveTo(24, 122); g.lineTo(40, 122); g.stroke();
  g.fillStyle = C.gold; g.beginPath(); g.moveTo(0, 192); g.lineTo(32, 172); g.lineTo(64, 192); g.fill(); return toTex(c);
}
function timberTex() { const [c, g] = canvas(64, 256), R = rng(19); g.fillStyle = C.timber; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(60,34,18,${0.15 + R() * 0.25})`; g.lineWidth = 1 + R() * 2; const x = R() * 64; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 4, 90, x - 4, 170, x + 2, 256); g.stroke(); } return toTex(c); }
function shelfTex() { // a lit bookcase: timber frame, rows of warm spines
  const [c, g] = canvas(256, 128), R = rng(23); g.fillStyle = C.timberDeep; g.fillRect(0, 0, 256, 128);
  for (let r = 0; r < 4; r++) { let x = 6; const y = 6 + r * 30; g.fillStyle = '#3a2416'; g.fillRect(4, y, 248, 26); while (x < 246) { const w = 4 + R() * 7, h = 16 + R() * 8; g.fillStyle = ['#8e3a46', '#c99a52', '#6d7a52', '#e2d0c4', '#5a4a6a'][Math.floor(R() * 5)]; g.fillRect(x, y + 26 - h, w, h); x += w + 1; } }
  return toTex(c);
}
function veins() { // stone figures: pale stone with glowing gold veins
  const [c, g] = canvas(256), R = rng(29); g.fillStyle = '#e8dcd2'; g.fillRect(0, 0, 256, 256); speckle(g, 900, 2, 30, 256, R);
  g.strokeStyle = C.goldGlow; for (let i = 0; i < 26; i++) { g.lineWidth = 1 + R() * 2; g.beginPath(); let x = R() * 256, y = R() * 256; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 70; y += (R() - 0.5) * 70; g.lineTo(x, y); } g.stroke(); }
  return toTex(c);
}
function textures() {
  if (T.ready) return T; T.ready = true;
  T.stone = carvedStone(); T.flag = flagstones(); T.lit = arcade(true); T.blind = arcade(false); T.rings = rings();
  T.banner = bannerTex(); T.timber = timberTex(); T.shelf = shelfTex(); T.veins = veins();
  return T;
}
const M = {};
const mat = (key, o) => (M[key] = M[key] || new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, ...o }));
const GOLD = () => mat('gold', { color: 0xdcb866, metalness: 0.2, roughness: 0.5, emissive: 0x4a3008, emissiveIntensity: 0.6 }); // matte gold (Bible: gold with nothing to reflect reads brown)
const LIT = () => mat('lit', { color: 0xffe2a8, emissive: 0xffa848, emissiveIntensity: 1.6 });
export const veinStone = () => mat('veins', { map: textures().veins, roughness: 0.55, emissive: 0x2a1a06, emissiveIntensity: 0.4 });

// UVs in metres: vertical faces repeat every `span` metres along their length and run 0..1 up the face; tops tile every 2 m
function faceUV(g, w, h, d, span = 2, vh = h) {
  const uv = g.attributes.uv, dims = [[d, vh], [d, vh], [w / 2, d / 2], [w / 2, d / 2], [w, vh], [w, vh]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k, [a, b] = dims[f], vert = f < 2 || f > 3; uv.setXY(i, uv.getX(i) * (vert ? a / span : a), uv.getY(i) * (vert ? b / vh : b)); }
  uv.needsUpdate = true;
}
function planarUV(g, tile = 8) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile); uv.needsUpdate = true; }

// ---- re-skin every greybox solid by role; geometry and position are kept -------------------------------------------------
function reskin(grey) {
  const t = textures();
  const stone = mat('stone', { map: t.stone }), flag = mat('flag', { map: t.flag }), top = mat('top', { map: t.flag, color: 0xf4ece6 });
  const lit = mat('arcade', { map: t.lit.map, emissiveMap: t.lit.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.1 });
  const blind = mat('blind', { map: t.blind.map, emissiveMap: t.blind.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.5 });
  const timber = mat('timber', { map: t.timber }), shelf = mat('shelf', { map: t.shelf, emissive: 0x3a2008, emissiveIntensity: 0.5 });
  const water = mat('water', { color: 0x8fb8c4, roughness: 0.15, metalness: 0.1 });
  for (const m of grey.children) if (m.isMesh && m.geometry.type === 'PlaneGeometry') { // the greybox's ground plane: flagstones, one tile per 8 m
    m.geometry = m.geometry.clone(); const p = m.geometry.attributes.position, uv = m.geometry.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 8, p.getY(i) / 8); uv.needsUpdate = true; m.material = mat('floor', { map: t.flag, color: 0xfff6f0 });
  }
  for (const m of grey.children) {
    const s = m.userData.solid; if (!s) continue;
    if (s.draw === false) { m.visible = false; continue; } // a fall guard is collision for the body, never drawn (Bible v1.1)
    if (s.kind === 'disc') { m.material = [stone, mat('rings', { map: t.rings }), stone]; continue; }
    if (s.kind === 'ramp') { planarUV(m.geometry, 8); m.material = flag; continue; }
    if (s.role === 'floor') { m.geometry = m.geometry.clone(); planarUV(m.geometry, 8); m.material = flag; continue; }
    const w = s.x1 - s.x0, d = s.z1 - s.z0, h = (s.kind === 'blocker' ? s.y1 : s.top) - s.y0;
    m.geometry = m.geometry.clone();
    if (s.role === 'terrace') { // the pavilion terrace's face to the court is a lit arcade, one arch in 3.1 m; the shrine's a blind one
      faceUV(m.geometry, w, h, d, s.level === 'L3' ? 3.1 : 2.6); const face = s.level === 'L3' ? lit : blind;
      m.material = [face, face, top, top, face, face];
    } else if (s.role === 'wall') { faceUV(m.geometry, w, h, d, 4.2); m.material = [blind, blind, stone, stone, blind, blind]; }
    else if (s.role === 'kerb') { faceUV(m.geometry, w, h, d, 3.1); m.material = [lit, lit, top, top, lit, lit]; } // the kerb stands on the arcade's line, so it wears it
    else if (s.role === 'shelf') { faceUV(m.geometry, w, h, d, w, h); m.material = [timber, timber, timber, timber, shelf, timber]; }
    else if (s.role === 'upper_storey') { faceUV(m.geometry, w, h, d, 2.6); m.material = [lit, lit, top, stone, lit, lit]; } // map 1.4.0: lit arched windows a storey up, as 1E.1D's left wing
    else if (s.role === 'pier' || s.role === 'balcony') { faceUV(m.geometry, w, h, d, 1.4); m.material = stone; }
    else if (s.role === 'balcony_rail' || s.role === 'balustrade') { m.visible = false; } // drawn as rails and balusters by upper(), inside the box
    else if (s.role === 'bridge') { m.visible = false; } // drawn as an arched span by upper()
    else if (s.role === 'cliff' || s.role === 'falls') { m.visible = false; } // drawn by gorge()
    else if (s.role === 'water' && s.y1 < 0) { m.material = mat('river', { color: 0x9cc6cc, roughness: 0.2, metalness: 0.1, emissive: 0x1a2a2c, emissiveIntensity: 0.4 }); }
    else if (s.role === 'water') { faceUV(m.geometry, w, h, d); m.material = [stone, stone, water, stone, stone, stone]; }
    else if (s.role === 'table' && /^tea-table/.test(s.id)) { m.visible = false; } // round 3: drawn round by teaTable(), inside its box, as 1E.1D's tea tables
    else if (s.role === 'table') { faceUV(m.geometry, w, h, d, 1.4); m.material = [stone, stone, top, top, stone, stone]; } // map 1.3.0 round: carved stone, as 1E.1D's tea tables (the timber box read as a crate beside the reference)
    else if (s.role === 'tree_trunk') { m.visible = false; } // drawn by blossomTree()
    else if (s.role === 'post' && s.y0 > 1) { m.material = timber; } // the pavilion's posts
    else if (s.role === 'stair') { faceUV(m.geometry, w, h, d); m.material = [stone, stone, top, stone, stone, stone]; }
    else { faceUV(m.geometry, w, h, d); m.material = stone; }
  }
}

// ---- trims: gold nosings, gold copings, rings and petals ---------------------------------------------------------------------
function inst(geo, material, list) { const o = new THREE.InstancedMesh(geo, material, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(); list.forEach(([p, s, r], i) => { q.setFromEuler(new THREE.Euler(0, r || 0, 0)); m4.compose(p, q, s); o.setMatrixAt(i, m4); }); o.castShadow = true; return o; }
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function trims(map) {
  const out = [];
  // every tread keeps a flush matte gold nosing on the edge that faces the foot of its stair (his ruling, efx-bible-v1-nosing-q-2)
  const by = {}; for (const t of map.solids.filter(s => s.role === 'stair')) (by[t.stair] = by[t.stair] || []).push(t);
  const nose = [];
  for (const list of Object.values(by)) {
    const a = list[0], b = list[1] || a, alongZ = (a.z1 - a.z0) < (a.x1 - a.x0), cen = s => alongZ ? (s.z0 + s.z1) / 2 : (s.x0 + s.x1) / 2, dir = Math.sign(cen(b) - cen(a)) || 1;
    for (const t of list) nose.push(alongZ ? [V((t.x0 + t.x1) / 2, t.top + 0.004, dir > 0 ? t.z0 + 0.03 : t.z1 - 0.03), V(t.x1 - t.x0 - 0.03, 0.012, 0.06)] : [V(dir > 0 ? t.x0 + 0.03 : t.x1 - 0.03, t.top + 0.004, (t.z0 + t.z1) / 2), V(0.06, 0.012, t.z1 - t.z0 - 0.03)]);
  }
  out.push(inst(new THREE.BoxGeometry(1, 1, 1), GOLD(), nose));
  // a gold coping on every wall, parapet, kerb and seat wall: the cap 1E.1D outlines its stone with
  const cap = [];
  for (const s of map.solids) if (s.kind === 'blocker' && /^(wall|parapet|kerb|seat_wall)$/.test(s.role) && s.draw !== false) cap.push([V((s.x0 + s.x1) / 2, s.y1 + 0.03, (s.z0 + s.z1) / 2), V(s.x1 - s.x0 + 0.06, 0.06, s.z1 - s.z0 + 0.06)]);
  out.push(inst(new THREE.BoxGeometry(1, 1, 1), GOLD(), cap));
  return out;
}

// ---- lanterns, banners, cushions ----------------------------------------------------------------------------------------
function lantern(x, y, z, k = 1, hang = false) { // a warm box lantern: a lit box in a dark timber frame under a small roof
  const g = new THREE.Group(), fr = mat('frame', { color: 0x4a2e1c }), add = (geo, m, yy) => { const o = new THREE.Mesh(geo, m); o.position.y = yy; g.add(o); return o; };
  add(new THREE.BoxGeometry(0.34, 0.42, 0.34), LIT(), 0.25); for (const yy of [0.04, 0.47]) add(new THREE.BoxGeometry(0.4, 0.05, 0.4), fr, yy);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = add(new THREE.BoxGeometry(0.04, 0.44, 0.04), fr, 0.25); p.position.x = dx * 0.18; p.position.z = dz * 0.18; }
  add(new THREE.ConeGeometry(0.33, 0.16, 4), GOLD(), 0.56).rotation.y = Math.PI / 4;
  if (hang) add(new THREE.CylinderGeometry(0.01, 0.01, 0.3), fr, 0.75);
  g.scale.setScalar(k); g.position.set(x, y, z); return g;
}
function banner(x, y, z, ry, w = 0.9, h = 2.6) { const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat('banner', { map: textures().banner, side: THREE.DoubleSide })); b.position.set(x, y - h / 2, z); b.rotation.y = ry; const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, w + 0.2), GOLD()); rod.rotation.z = Math.PI / 2; rod.position.set(0, h / 2, 0.02); b.add(rod); return b; }
// ---- a tea table as 1E.1D paints it: a round carved stone top on a drum, a runner over it, a teapot, cups, a plate of sweets
// and a glowing lotus lamp. It stands inside the table's box in the map (the box stays the collision; its corners are open air).
function lathe(pts, m, seg = 20) { return new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), m); }
function lotus(k = 1) { // a lamp shaped as an open lotus: three rings of pointed petals leaning out from a lit heart
  const g = new THREE.Group(), petal = mat('lotus', { color: 0xffc870, emissive: 0xff9a30, emissiveIntensity: 1.0, side: THREE.DoubleSide }), pg = new THREE.SphereGeometry(1, 10, 8);
  for (const [n, tilt, L, off] of [[10, 1.05, 0.13, 0], [8, 0.62, 0.15, 0.3], [6, 0.25, 0.14, 0.1]]) for (let i = 0; i < n; i++) {
    const pv = new THREE.Group(), m = new THREE.Mesh(pg, petal); m.scale.set(0.045, L / 2, 0.016); m.position.y = L / 2; pv.add(m);
    pv.rotation.set(tilt, (i + off) / n * Math.PI * 2, 0, 'YXZ'); pv.position.y = 0.02; g.add(pv); }
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat('lotusheart', { color: 0xfff0c0, emissive: 0xffc060, emissiveIntensity: 2 })); heart.position.y = 0.06; g.add(heart);
  const L = new THREE.PointLight(0xffb060, 1.2, 3.5, 1.8); L.position.y = 0.45; g.add(L);
  g.scale.setScalar(k); return g;
}
function teaTable(s) {
  const g = new THREE.Group(), cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, y0 = s.y0 > 0.5 ? s.y0 : s.y1 - 0.75, y = s.y1, R = Math.min(s.x1 - s.x0, s.z1 - s.z0) / 2 + 0.1;
  const stone = mat('tstone', { map: textures().stone, color: 0xfff4ee }), top = mat('top', {});
  const drum = lathe([[0, 0], [R * 0.55, 0], [R * 0.5, 0.08], [R * 0.38, 0.2], [R * 0.36, y - y0 - 0.2], [R * 0.6, y - y0 - 0.12], [0, y - y0 - 0.12]], stone, 28); drum.position.set(cx, y0, cz);
  const slab = lathe([[0, -0.12], [R - 0.06, -0.12], [R, -0.08], [R + 0.02, -0.03], [R - 0.02, 0], [0, 0]], top, 40); slab.position.set(cx, y, cz);
  drum.castShadow = slab.castShadow = true; slab.receiveShadow = true; g.add(drum, slab);
  const run = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.008, 2 * R + 0.02), mat('banner', { map: textures().banner, side: THREE.DoubleSide })); run.position.set(cx, y + 0.005, cz); g.add(run);
  for (const k of [-1, 1]) { const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.42), mat('banner', {})); flap.position.set(cx, y - 0.21, cz + k * (R + 0.025)); flap.rotation.y = k < 0 ? Math.PI : 0; g.add(flap); }
  const clay = mat('teapot', { color: 0x7a4a30, roughness: 0.35, metalness: 0.1 });
  const pot = lathe([[0, 0], [0.07, 0], [0.12, 0.05], [0.13, 0.1], [0.1, 0.16], [0.05, 0.18], [0.0, 0.18]], clay); pot.position.set(cx - 0.18, y, cz - 0.12);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), clay); knob.position.set(0, 0.2, 0); pot.add(knob);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.14, 8), clay); spout.position.set(0.14, 0.11, 0); spout.rotation.z = -0.9; pot.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.013, 6, 12, Math.PI * 1.2), clay); handle.position.set(-0.13, 0.1, 0); handle.rotation.z = Math.PI * 0.4; pot.add(handle); g.add(pot);
  const cupM = mat('teacup', { color: 0xa0683e, roughness: 0.4 });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4, c = lathe([[0, 0], [0.035, 0], [0.05, 0.06], [0.045, 0.065], [0, 0.065]], cupM, 12); c.position.set(cx + Math.cos(a) * R * 0.62, y, cz + Math.sin(a) * R * 0.62); g.add(c); }
  const plate = lathe([[0, 0], [0.13, 0.005], [0.16, 0.025], [0, 0.02]], mat('plate', { color: 0xe8d8c8 }), 20); plate.position.set(cx + 0.22, y, cz + 0.2); g.add(plate);
  const bun = mat('bun', { color: 0xd89a58, roughness: 0.7 });
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), bun); b.scale.y = 0.7; b.position.set(cx + 0.22 + Math.cos(i * 1.3) * 0.07 * (i ? 1 : 0), y + 0.04, cz + 0.2 + Math.sin(i * 1.3) * 0.07 * (i ? 1 : 0)); g.add(b); }
  const lamp = lotus(1.3); lamp.position.set(cx + 0.05, y + 0.02, cz - 0.32); g.add(lamp);
  return g;
}
// a teacup for a hand (round 7: 1E.1D's drinkers hold their cups), the same clay cup the tables carry
export function teacup(k = 1) { const c = lathe([[0, 0], [0.035, 0], [0.05, 0.06], [0.045, 0.065], [0, 0.065]], mat('teacup', { color: 0xa0683e, roughness: 0.4 }), 12); c.scale.setScalar(k); c.castShadow = true; return c; }
// a stone seat block with a cushion, drawn under a seated figure (decor: no solid, as the figure)
export function seatBlock(x, y, z, ry, h = 0.42) {
  const g = new THREE.Group(), b = new THREE.Mesh(new THREE.BoxGeometry(0.62, h - 0.06, 0.5), mat('seat', { map: textures().stone })), c = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.46), mat('cushion', { color: C.cushion, roughness: 0.95 }));
  b.position.y = (h - 0.06) / 2; c.position.y = h - 0.03; b.castShadow = c.castShadow = true; g.add(b, c); g.position.set(x, y, z); g.rotation.y = ry; return g;
}
function props(map, groundAt) {
  const grp = new THREE.Group(), S = id => map.solids.find(s => s.id === id);
  // lanterns: on the kerb posts over the court, at the foot of each stair, on the seat walls and on every table
  for (const s of map.solids.filter(s => s.role === 'post' && s.y0 < 1)) grp.add(lantern((s.x0 + s.x1) / 2, s.y1 + 0.02, (s.z0 + s.z1) / 2, 0.9));
  for (const id of ['p-S1-w0', 'p-S1-e0', 'p-S2-e', 'p-R1-e0', 'p-R0-w1', 'p-R0-e1']) { const s = S(id); if (s) grp.add(lantern((s.x0 + s.x1) / 2, s.y1 + 0.02, s.z1 - 0.2, 0.85)); }
  for (const s of map.solids.filter(s => s.role === 'seat_wall')) { const along = s.x1 - s.x0 > s.z1 - s.z0; for (const end of [0, 1]) grp.add(lantern(along ? (end ? s.x1 - 0.3 : s.x0 + 0.3) : (s.x0 + s.x1) / 2, s.y1 + 0.02, along ? (s.z0 + s.z1) / 2 : (end ? s.z1 - 0.3 : s.z0 + 0.3), 0.7)); }
  for (const s of map.solids.filter(s => s.role === 'table')) {
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, y = s.y1;
    if (/^tea-table/.test(s.id)) { grp.add(teaTable(s)); continue; }
    grp.add(lantern(cx + 0.3, y, cz - 0.3, 0.55));
    const runner = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 + 0.3, 0.01, 0.5), mat('banner', { map: textures().banner, side: THREE.DoubleSide })); runner.position.set(cx, y + 0.006, cz); grp.add(runner);
  }
  // cushions on the floor at the shrine's seats (flat: a figure walks over them); the tea and pavilion seats get a seat block under
  // their seated figure (page.js seatFigures)
  for (const a of map.anchors.filter(a => a.kind === 'sit' && a.zone === 'shrine')) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.62), mat('cushion', { color: C.cushion, roughness: 0.95 })); c.position.set(a.x, groundAt(a.x, a.z) + 0.06, a.z); c.rotation.y = a.facing_deg * Math.PI / 180; c.castShadow = true; grp.add(c); }
  for (const k of map.solids.filter(s => s.role === 'kerb')) { const rail = new THREE.Mesh(new THREE.BoxGeometry(k.x1 - k.x0, 0.1, 0.12), mat('timber', {})); rail.position.set((k.x0 + k.x1) / 2, k.y1 + 0.57, (k.z0 + k.z1) / 2); grp.add(rail);
    const bal = []; for (let x = k.x0 + 0.3; x < k.x1 - 0.2; x += 0.45) bal.push([V(x, k.y1 + 0.29, (k.z0 + k.z1) / 2), V(0.06, 0.56, 0.06)]); grp.add(inst(new THREE.BoxGeometry(1, 1, 1), mat('timber', {}), bal)); }
  // banners: on the arcade between the kerb posts, and on the shrine's east wall and the court walls
  // map 1.3.0: read from the map (the arcade face is the pavilion terrace's south edge), no longer fixed to map 1.2.0's numbers
  const kerbSolids = map.solids.filter(s => s.role === 'kerb'), L3 = map.levels.find(l => l.id === 'L3').y, LC = (map.levels.find(l => l.id === 'LC') || { y: 0 }).y;
  const kerbPosts = map.solids.filter(s => s.role === 'post' && s.y0 < 1).map(s => (s.x0 + s.x1) / 2).sort((a, b) => a - b), faceZ = kerbSolids.length ? Math.max(...kerbSolids.map(k => k.z1)) + 0.03 : 0;
  for (let i = 0; i + 1 < kerbPosts.length; i++) { const mid = (kerbPosts[i] + kerbPosts[i + 1]) / 2; // round 3: 1E.1D hangs a banner or a lantern in every bay of the arcade
    if (i % 2 === 0) grp.add(banner(mid, L3 - 0.15, faceZ, 0, 0.8, 1.9)); else grp.add(lantern(mid, L3 - 1.0, faceZ + 0.28, 0.85, true)); }
  for (const [x, y, z, ry, w, h] of [[-6.03, L3 + 1.1, -6.6, -Math.PI / 2, 0.9, 2.2], [-6.03, L3 + 1.1, -9.6, -Math.PI / 2, 0.9, 2.2], [-11.97, LC + 4.0, 6, Math.PI / 2], [-11.97, LC + 4.0, 9.6, Math.PI / 2], [12.97, L3 + 2.0, -8, -Math.PI / 2, 0.9, 1.9], [-9.4, 4.9, -11.57, 0, 0.9, 2.6], [8.5, L3 + 2.2, -11.57, 0, 0.9, 2.0], [11.0, L3 + 2.2, -11.57, 0, 0.9, 2.0]]) grp.add(banner(x, y, z, ry, w, h));
  return grp;
}

// ---- round 3: carved round arches standing proud of the arcade face (1E.1D's arches are deep and soft, not painted lines). Each
// is a cream moulding with a gold line and a keystone, 6 cm proud of the face, on the arch the arcade texture draws in each bay.
function archivolts(map) {
  const g = new THREE.Group(), cream = mat('pavcream', { color: 0xf2e4d6, roughness: 0.7, emissive: 0x2a1a0c, emissiveIntensity: 0.2 });
  for (const s of map.solids.filter(s => s.role === 'terrace' && s.level === 'L3')) {
    const h = s.top - s.y0, span = 3.1, crown = s.top - 0.16 * h, spring = s.top - 0.46 * h, ry = 0.3 * h + 0.06, rx = 0.3 * span + 0.07, LC = (map.levels.find(l => l.id === 'LC') || { y: 0 }).y;
    for (let x = s.x0 + span / 2; x < s.x1; x += span) {
      const pts = []; pts.push(V(-rx, LC, 0), V(-rx, spring, 0)); for (let k = 1; k < 16; k++) { const a = Math.PI - k / 16 * Math.PI; pts.push(V(Math.cos(a) * rx, spring + Math.sin(a) * (crown - spring + 0.06), 0)); } pts.push(V(rx, spring, 0), V(rx, LC, 0));
      const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), m = new THREE.Mesh(new THREE.TubeGeometry(c, 60, 0.085, 8), cream); m.position.set(x, 0, s.z1 + 0.02); m.castShadow = true; g.add(m);
      const gl = new THREE.Mesh(new THREE.TubeGeometry(c, 60, 0.03, 6), GOLD()); gl.position.set(x, 0, s.z1 + 0.1); g.add(gl);
      const key = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.14), cream); key.position.set(x, crown + 0.08, s.z1 + 0.05); g.add(key);
    }
  }
  return g;
}

// ---- green: the blossom canopy, vines along the wall tops, potted plants on the seat walls --------------------------------------
function blossomTree(x, y, z, k = 1, lean = 0) {
  const g = new THREE.Group(), bark = mat('bark', { color: 0x5a3a2a, roughness: 1 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * k, 0.4 * k, 3.4 * k, 7), bark); trunk.position.y = 1.7 * k; trunk.rotation.z = lean; g.add(trunk);
  const R = rng(Math.round(x * 13 + z * 7) + 5), pinks = C.blossom.map((c, i) => mat('bl' + i, { color: c, roughness: 0.95, flatShading: true, emissive: 0x3a1018, emissiveIntensity: 0.25 }));
  for (let i = 0; i < 60; i++) { // clumps over a wide, low dome, the outer ones drooping (round 3: more and smaller, softer)
    const a = R() * 6.28, r = R() * 4.2 * k, h = (3.4 + 1.6 * (1 - r / (4.2 * k)) - (r / (4.2 * k)) ** 2 * 0.9 + (R() - 0.5) * 0.8) * k;
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry((0.55 + R() * 0.5) * k, 2), pinks[i % pinks.length]); c.scale.y = 0.62; c.position.set(Math.cos(a) * r + Math.sin(lean) * -2 * k, h, Math.sin(a) * r); c.castShadow = true; c.userData.decor = true; g.add(c);
  }
  for (let i = 0; i < 5; i++) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * k, 0.12 * k, 2.6 * k, 5), bark); const a = i * 1.26; br.position.set(Math.cos(a) * 1.1 * k, 3.6 * k, Math.sin(a) * 1.1 * k); br.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); g.add(br); }
  g.position.set(x, y, z); return g;
}
function vines(map) { // flowering vines: green mounds along the wall tops with white and pink flowers, and strands hanging down the faces
  const leaf = [], flower = [], pink = [], R = rng(41);
  for (const s of map.solids.filter(s => s.kind === 'blocker' && (s.role === 'wall' || s.role === 'parapet') && s.y1 > 2.2)) { // none on the shrine's 1.86 m parapets: a mound there filled CAM-05's corner
    const along = s.x1 - s.x0 > s.z1 - s.z0, len = along ? s.x1 - s.x0 : s.z1 - s.z0; if (s.role === 'wall' && /gate/.test(s.id) === false && R() < 0.1) continue;
    for (let d = 0.4; d < len - 0.3; d += 0.7 + R() * 1.1) {
      if (R() < 0.2) continue;
      const x = along ? s.x0 + d : (s.x0 + s.x1) / 2, z = along ? (s.z0 + s.z1) / 2 : s.z0 + d, sc = 0.28 + R() * 0.3;
      for (let k = 0; k < 3; k++) leaf.push([V(x + (R() - 0.5) * sc * 1.6, s.y1 + 0.1 + R() * 0.1, z + (R() - 0.5) * sc * 1.6), V(sc * 0.75, sc * 0.55, sc * 0.75)]);
      for (let k = 0; k < 7; k++) (R() < 0.6 ? flower : pink).push([V(x + (R() - 0.5) * sc * 2.4, s.y1 + 0.18 + R() * 0.3, z + (R() - 0.5) * sc * 2.4), V(0.13, 0.11, 0.13).multiplyScalar(0.8 + R() * 0.6)]);
      // round 3: strands down both faces, as long as 1E.1D's (a third to two thirds of the wall), flowering along their length
      for (const side of [-1, 1]) { if (R() < 0.35) continue; const t = (s.role === 'wall' ? 0.23 : 0.16), hang = (s.y1 - s.y0) * (0.25 + R() * 0.45), ox = (R() - 0.5) * 0.5;
        for (let y = 0; y < hang; y += 0.22) { const w = 1 - y / hang * 0.6, px = along ? x + ox + Math.sin(y * 3 + d) * 0.08 : x + side * t, pz = along ? z + side * t : z + ox + Math.sin(y * 3 + d) * 0.08;
          leaf.push([V(px, s.y1 - y, pz), V(along ? 0.2 * w : 0.06, 0.16, along ? 0.06 : 0.2 * w)]);
          if (R() < 0.55) (R() < 0.6 ? flower : pink).push([V(px + (along ? (R() - 0.5) * 0.3 : side * 0.05), s.y1 - y - 0.05, pz + (along ? side * 0.05 : (R() - 0.5) * 0.3)), V(0.1, 0.1, 0.1).multiplyScalar(0.8 + R() * 0.5)]); } }
    }
  }
  for (const s of map.solids.filter(s => s.role === 'terrace' && s.level === 'L1')) for (let x = s.x0 + 0.5; x < s.x1 - 0.3; x += 0.8 + R() * 0.9) { // round 3: vines down the shrine terrace's face to the court, as 1E.1D's left edge
    const hang = (s.top - s.y0) * (0.3 + R() * 0.5);
    for (let k = 0; k < 2; k++) leaf.push([V(x + (R() - 0.5) * 0.4, s.top + 0.06, s.z1 - 0.12), V(0.22, 0.16, 0.22)]);
    for (let y = 0; y < hang; y += 0.2) { const px = x + Math.sin(y * 3 + x) * 0.08; leaf.push([V(px, s.top - y, s.z1 + 0.05), V(0.2 * (1 - y / hang * 0.6), 0.15, 0.06)]); if (R() < 0.55) (R() < 0.6 ? flower : pink).push([V(px + (R() - 0.5) * 0.3, s.top - y - 0.05, s.z1 + 0.1), V(0.1, 0.1, 0.1)]); }
  }
  for (const s of map.solids.filter(s => s.role === 'balcony')) { // map 1.4.0: flowering strands spill from the balcony edges, as over 1E.1D's upper storey
    const along = s.x1 - s.x0 > s.z1 - s.z0, len = along ? s.x1 - s.x0 : s.z1 - s.z0;
    for (let d = 0.3; d < len - 0.2; d += 0.5 + R() * 0.9) { if (R() < 0.25) continue; const hang = 0.8 + R() * 1.9, x0 = along ? s.x0 + d : s.x0 - 0.06, z0 = along ? s.z1 + 0.06 : s.z0 + d;
      for (let k = 0; k < 2; k++) leaf.push([V(x0 + (along ? (R() - 0.5) * 0.4 : 0.1), s.y1 + 0.1, z0 + (along ? -0.1 : (R() - 0.5) * 0.4)), V(0.24, 0.16, 0.24)]);
      for (let y = 0; y < hang; y += 0.2) { const w = 1 - y / hang * 0.6, j = Math.sin(y * 3 + d) * 0.08, px = along ? x0 + j : x0, pz = along ? z0 : z0 + j;
        leaf.push([V(px, s.y1 - y, pz), V(along ? 0.2 * w : 0.06, 0.16, along ? 0.06 : 0.2 * w)]);
        if (R() < 0.6) (R() < 0.55 ? flower : pink).push([V(px + (along ? (R() - 0.5) * 0.3 : -0.05), s.y1 - y - 0.05, pz + (along ? 0.05 : (R() - 0.5) * 0.3)), V(0.1, 0.1, 0.1).multiplyScalar(0.8 + R() * 0.5)]); } }
  }
  const g = new THREE.Group();
  g.add(inst(new THREE.IcosahedronGeometry(1, 1), mat('leaf', { color: 0x7fa05e, roughness: 1, flatShading: true, emissive: 0x1a2410, emissiveIntensity: 0.4 }), leaf));
  for (const [list, key, col, em] of [[flower, 'flower', 0xfbeef0, 0x402028], [pink, 'flowerp', 0xf2a6bc, 0x401020]]) { const fl = inst(new THREE.IcosahedronGeometry(1, 1), mat(key, { color: col, emissive: em, emissiveIntensity: 0.35 }), list); fl.castShadow = false; g.add(fl); }
  return g;
}
function pots(map) { // potted plants and flower beds on the seat walls and at the stair cheeks
  const grp = new THREE.Group(), R = rng(43), pot = mat('potc', { color: 0xb46a4a, roughness: 0.9 }), leaf = mat('leaf', {}), fl = mat('flower', {});
  const put = (x, y, z, k = 1) => { const g = new THREE.Group(); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * k, 0.16 * k, 0.3 * k, 10), pot); p.position.y = 0.15 * k; g.add(p);
    for (let i = 0; i < 9; i++) { const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12 * k, 1), leaf); l.scale.y = 0.7; l.position.set((R() - 0.5) * 0.42 * k, 0.34 * k + R() * 0.16 * k, (R() - 0.5) * 0.42 * k); g.add(l); }
    for (let i = 0; i < 12; i++) { const f = new THREE.Mesh(new THREE.IcosahedronGeometry((0.06 + R() * 0.03) * k, 1), i % 3 ? fl : mat('flowerp', {})); f.position.set((R() - 0.5) * 0.45 * k, 0.42 * k + R() * 0.14 * k, (R() - 0.5) * 0.45 * k); g.add(f); }
    g.position.set(x, y, z); grp.add(g); };
  for (const s of map.solids.filter(s => s.role === 'seat_wall')) { const along = s.x1 - s.x0 > s.z1 - s.z0, len = along ? s.x1 - s.x0 : s.z1 - s.z0; for (const f of [0.35, 0.65]) put(along ? s.x0 + len * f : (s.x0 + s.x1) / 2, s.y1, along ? (s.z0 + s.z1) / 2 : s.z0 + len * f, 1.1); }
  for (const id of ['p-R1-e0', 'p-R1-e1']) { const s = map.solids.find(q => q.id === id); if (s) for (const f of [0.25, 0.75]) put((s.x0 + s.x1) / 2, s.y1, s.z0 + (s.z1 - s.z0) * f, 1.15); } // round 3: flowering bushes on the tea court's parapet, the blank face nearest V-1D
  for (const id of ['p-S1-w1', 'p-S1-e1', 'p-R0-w0', 'p-R0-e0', 'p-S2-e']) { const s = map.solids.find(q => q.id === id); if (s) put((s.x0 + s.x1) / 2, s.y1, (s.z0 + s.z1) / 2, 1); }
  return grp;
}

// ---- the pavilion: 1E.1D's pavilion, read beside it in round 3. A pale carved roof with swept, upturned eaves and a gold edge;
// two pointed stone hoops crossing over the peak; timber rafters under it; curved timber braces springing from each post up to
// the centre and arched braces between the posts; a lantern hanging from the crossing. Everything sits on the four posts or
// above head height, so no solid is added (Map Before Scene).
function pavilion(map) {
  const posts = map.solids.filter(s => s.id.startsWith('pav-post')); if (!posts.length) return new THREE.Group();
  const x0 = Math.min(...posts.map(s => s.x0)), x1 = Math.max(...posts.map(s => s.x1)), z0 = Math.min(...posts.map(s => s.z0)), z1 = Math.max(...posts.map(s => s.z1)), top = posts[0].y1;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2, g = new THREE.Group(), tm = mat('timber', {});
  const roofM = mat('pavroof', { color: 0xf0e0d0, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x3a2410, emissiveIntensity: 0.25 });
  const under = mat('pavunder', { color: 0xd8b088, roughness: 0.9, side: THREE.BackSide });
  const cream = mat('pavcream', { color: 0xf2e4d6, roughness: 0.7, emissive: 0x2a1a0c, emissiveIntensity: 0.2 });
  // the beams on the post heads
  for (const k of [-1, 1]) { const bx = new THREE.Mesh(new THREE.BoxGeometry(2 * hx + 0.5, 0.28, 0.26), tm); bx.position.set(cx, top - 0.14, cz + k * (hz - 0.2)); g.add(bx);
    const bz = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 2 * hz + 0.5), tm); bz.position.set(cx + k * (hx - 0.2), top - 0.14, cz); g.add(bz); }
  // the roof: a square plan swept concave from the eaves to a point, the corners lifted (u = 0 at the eave, 1 at the peak)
  const OV = 1.35, rise = 2.3, eaveY = top + 0.05, NA = 64, NU = 14, pos = [], idx = [], uvs = [];
  const sq = a => 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
  const pt = (a, u) => { const r = (1 - u) ** 1.45, lift = 0.6 * (1 - u) ** 3 * Math.abs(Math.sin(2 * a)) ** 6; // the corners curl up
    return [cx + Math.cos(a) * sq(a) * (hx + OV) * r, eaveY + rise * (1 - (1 - u) ** 1.6) + lift, cz + Math.sin(a) * sq(a) * (hz + OV) * r]; };
  for (let j = 0; j <= NU; j++) for (let i = 0; i <= NA; i++) { const a = i / NA * Math.PI * 2, u = j / NU; pos.push(...pt(a, u)); uvs.push(i / NA * 8, u * 2); }
  for (let j = 0; j < NU; j++) for (let i = 0; i < NA; i++) { const A = j * (NA + 1) + i, B = A + NA + 1; idx.push(A, B, A + 1, A + 1, B, B + 1); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); rg.setIndex(idx); rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, roofM); roof.castShadow = true; roof.userData.decor = true; g.add(roof);
  const roofU = new THREE.Mesh(rg, under); roofU.position.y = -0.06; g.add(roofU); // the timber soffit seen from below
  // a gold edge and a thick cream fascia along the eaves, gold hip lines from each corner to the peak
  const eave = new THREE.CatmullRomCurve3(Array.from({ length: NA }, (_, i) => V(...pt(i / NA * Math.PI * 2, 0))), true);
  const edge = new THREE.Mesh(new THREE.TubeGeometry(eave, 160, 0.05, 6, true), GOLD()); edge.position.y = 0.1; g.add(new THREE.Mesh(new THREE.TubeGeometry(eave, 160, 0.11, 6, true), cream), edge);
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, c = new THREE.CatmullRomCurve3([0, 0.2, 0.45, 0.7, 0.92].map(u => V(...pt(a, u)).add(V(0, 0.07, 0))));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 20, 0.08, 6), cream)); }
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, c = new THREE.CatmullRomCurve3([0.02, 0.3, 0.6, 0.85].map(u => V(...pt(a, u)).add(V(0, -0.12, 0))));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.05, 5), tm)); } // rafters under the roof
  // two pointed hoops crossing over the peak, standing on the roof
  const peakY = eaveY + rise;
  for (const ry of [0, Math.PI / 2]) { const w = (ry ? hz : hx) * 0.55, base = peakY - 0.9, apex = peakY + 1.5;
    const side = s => [V(s * w, base, 0), V(s * w * 0.95, base + 0.7, 0), V(s * w * 0.6, base + 1.6, 0), V(s * 0.12, apex - 0.05, 0)];
    const c = new THREE.CatmullRomCurve3([...side(-1), V(0, apex, 0), ...side(1).reverse()]);
    const hoop = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.16, 8), cream); hoop.position.set(cx, 0, cz); hoop.rotation.y = ry; hoop.castShadow = true; g.add(hoop);
    const gl = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.06, 6), GOLD()); gl.position.set(cx, 0.03, cz); gl.rotation.y = ry; gl.scale.set(1, 1, 1.9); g.add(gl); }
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5, 8), GOLD()); fin.position.set(cx, peakY + 1.65, cz); g.add(fin);
  // timber braces: from each post head sweeping up and in to the crossing, and an arched brace between each pair of posts
  const corners = [[x0 + 0.2, z0 + 0.2], [x1 - 0.2, z0 + 0.2], [x1 - 0.2, z1 - 0.2], [x0 + 0.2, z1 - 0.2]];
  for (const [px, pz] of corners) { const c = new THREE.CatmullRomCurve3([V(px, top - 1.3, pz), V(px, top - 0.2, pz), V(px + (cx - px) * 0.35, top + 0.55, pz + (cz - pz) * 0.35), V(cx, top + 1.0, cz)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 24, 0.1, 6), tm)); }
  for (let k = 0; k < 4; k++) { const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4], mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const c = new THREE.CatmullRomCurve3([V(ax, top - 1.4, az), V(ax + (mx - ax) * 0.35, top - 0.45, az + (mz - az) * 0.35), V(mx, top - 0.28, mz), V(bx + (mx - bx) * 0.35, top - 0.45, bz + (mz - bz) * 0.35), V(bx, top - 1.4, bz)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 30, 0.09, 6), tm)); }
  g.add(lantern(cx, top - 0.6, cz, 1.15, true));
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.2), mat('frame', { color: 0x4a2e1c })); chain.position.set(cx, top + 0.45, cz); g.add(chain);
  const glow = new THREE.PointLight(0xffb060, 5, 8, 1.6); glow.position.set(cx, top - 0.4, cz); g.add(glow);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 1.2, 0.04, z1 - z0 + 1.2), tm); deck.position.set(cx, posts[0].y0 + 0.02, cz); deck.receiveShadow = true; g.add(deck);
  return g;
}

// ---- beyond the walls: lavender-pink sky, warm haze, cliffs with waterfalls and stone arches -------------------------------------
function sky(scene) {
  const [c, g] = canvas(16, 256), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#d9c2c8'); gr.addColorStop(0.3, '#efcdbe'); gr.addColorStop(0.62, '#f8d9b4'); gr.addColorStop(0.82, '#fbe6c4'); gr.addColorStop(1, '#fcefd8'); g.fillStyle = gr; g.fillRect(0, 0, 16, 256); // a warm gold haze, as 1E.1D paints it (round 3's lavender read cool beside it)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; scene.fog = new THREE.Fog(0xf4dcc4, 42, 170);
}
function cliffs() {
  const grp = new THREE.Group(), R = rng(7), rock = [0xc8b8b4, 0xbaa8a6, 0xd4c4bc, 0xae9e9e].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  const green = new THREE.MeshStandardMaterial({ color: 0x7f9a6a, roughness: 1, flatShading: true });
  // a ring of tall faceted cliff pillars beyond the walls, tallest to the north and east (behind the pavilion in 1E.1D)
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + R() * 0.1, north = Math.max(0, -Math.cos(a)) * 0.6 + Math.max(0, Math.sin(a)) * 0.4, d = 70 + R() * 60, h = 26 + R() * 50 * (0.4 + north), r = 6 + R() * 8;
    const x = Math.sin(a) * d, z = Math.cos(a) * d * 1.05; let y0 = -6, rr = r; if (x > -20 && x < 70 && z < 0 && z > -100) continue; // map 1.4.0: the gorge's own cliffs stand here
    for (let t = 0, n = 2 + Math.floor(R() * 2); t < n; t++) { const th = h / n * (0.8 + R() * 0.4), geo = new THREE.CylinderGeometry(rr * 0.85, rr, th, 6, 3), pp = geo.attributes.position; for (let k = 0; k < pp.count; k++) { const f = 0.8 + R() * 0.4; pp.setX(k, pp.getX(k) * f); pp.setZ(k, pp.getZ(k) * f); } geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, rock[Math.floor(R() * rock.length)]); m.position.set(x + (R() - 0.5) * rr * 0.3, y0 + th / 2, z + (R() - 0.5) * rr * 0.3); m.rotation.y = R() * 6; grp.add(m); y0 += th; rr *= 0.75; }
    const cap = new THREE.Mesh(new THREE.IcosahedronGeometry(rr * 1.2, 1), green); cap.scale.y = 0.45; cap.position.set(x, y0, z); grp.add(cap);
  }
  // waterfalls down the north and north-east cliffs, and stone arches standing on the far ridges
  const [c, g] = canvas(64, 256), Rw = rng(12); g.fillStyle = '#d8e6ee'; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + Rw() * 0.5})`; g.fillRect(Rw() * 64, Rw() * 256, 1 + Rw() * 3, 10 + Rw() * 40); }
  const wt = toTex(c); wt.repeat.set(1, 3); const wm = new THREE.MeshBasicMaterial({ map: wt, transparent: true, opacity: 0.9, fog: false, color: 0xf4f0f4 }); // out of the haze, so the falls read as water behind the pavilion as 1E.1D paints them
  for (const [x, z, w, h] of [[-24, -76, 2.4, 30]]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wm); f.position.set(x, h / 2 - 4, z); f.lookAt(0, h / 2 - 4, 0); grp.add(f); } // map 1.4.0: the north-east falls are the gorge's, drawn by gorge()
  const tick = () => { wt.offset.y -= 0.01; requestAnimationFrame(tick); }; tick();
  for (const [x, y, z, s, ry] of [[30, 48, -88, 8, 0.4], [56, 42, -66, 6, 1.0], [-6, 52, -96, 7, 0.1]]) { const arch = new THREE.Mesh(new THREE.TorusGeometry(s, s * 0.18, 6, 18, Math.PI), rock[2]); arch.position.set(x, y, z); arch.rotation.y = ry; grp.add(arch); }
  // a floor of flagstone beyond the walls, so no edge of the world shows over a wall top
  const fl = textures().flag.clone(); fl.needsUpdate = true; fl.repeat.set(30, 30); const gm = new THREE.MeshStandardMaterial({ map: fl, color: 0xd8c4bc, roughness: 1 });
  for (const [x0, z0, x1, z1] of [[-120, -14.4, 120, 120], [-120, -120, -5.6, -14.4], [30, -120, 120, -14.4]]) { const gnd = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), gm); gnd.rotation.x = -Math.PI / 2; gnd.position.set((x0 + x1) / 2, -0.03, (z0 + z1) / 2); grp.add(gnd); } // map 1.4.0: open over the gorge
  return grp;
}

// ---- map 1.4.0: the upper storeys, balconies, the bridge, read from 1E.1D. Rails are timber over stone balusters; each upper storey
// wears a pale curved roof with a gold edge; lanterns hang under the balconies, banners hang from them, and pots stand on them.
function rail(s, m) { // a balustrade inside the blocker's box: a base, balusters every 0.35 m, a top rail; never larger than the box
  const g = new THREE.Group(), along = s.x1 - s.x0 > s.z1 - s.z0, len = along ? s.x1 - s.x0 : s.z1 - s.z0, th = Math.min(0.14, along ? s.z1 - s.z0 : s.x1 - s.x0), h = s.y1 - s.y0;
  const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, tm = mat('timber', {}), st = mat('pavcream', { color: 0xf2e4d6, roughness: 0.7, emissive: 0x2a1a0c, emissiveIntensity: 0.2 });
  const box = (w, hh, d, x, y, z, mm) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mm); o.position.set(x, y, z); o.castShadow = true; g.add(o); };
  box(along ? len : th, 0.12, along ? th : len, cx, s.y0 + 0.06, cz, st);
  box(along ? len : th + 0.04, 0.09, along ? th + 0.04 : len, cx, s.y0 + h - 0.045, cz, m || tm);
  const bal = new THREE.CylinderGeometry(0.035, 0.045, h - 0.2, 6);
  for (let t = 0.2; t < len - 0.1; t += 0.35) { const o = new THREE.Mesh(bal, m || tm); o.position.set(along ? s.x0 + t : cx, s.y0 + 0.12 + (h - 0.2) / 2, along ? cz : s.z0 + t); g.add(o); }
  return g;
}
function curvedRoof(x0, z0, x1, z1, y, rise = 1.3, ov = 0.6) { // a hipped roof whose faces sag concave, eaves lifted at the corners, a gold edge
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2 + ov, hz = (z1 - z0) / 2 + ov, ridge = Math.max(0, hx - hz), NA = 48, NU = 8, pos = [], idx = [];
  for (let i = 0; i <= NA; i++) { const a = i / NA * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), k = 1 / Math.max(Math.abs(c), Math.abs(sn));
    for (let j = 0; j <= NU; j++) { const u = j / NU, r = (1 - u) ** 1.4, lift = 0.35 * (1 - u) ** 3 * Math.abs(Math.sin(2 * a)) ** 6;
      const px = c * k * (hx - ridge) * r + Math.sign(c) * ridge * Math.min(1, Math.abs(c * k)) * 1, pz = sn * k * hz * r; pos.push(cx + px, y + rise * (1 - (1 - u) ** 1.6) + lift, cz + pz); } }
  for (let i = 0; i < NA; i++) for (let j = 0; j < NU; j++) { const a = i * (NU + 1) + j, b = a + NU + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const g = new THREE.Group(), roof = new THREE.Mesh(geo, mat('pavroof', { color: 0xf0e0d0, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x3a2410, emissiveIntensity: 0.25 })); roof.castShadow = true; g.add(roof);
  const edge = []; for (let i = 0; i <= NA; i++) edge.push(new THREE.Vector3(pos[i * (NU + 1) * 3], pos[i * (NU + 1) * 3 + 1], pos[i * (NU + 1) * 3 + 2]));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 120, 0.07, 6, true), GOLD()));
  return g;
}
function upper(map) {
  const grp = new THREE.Group(), S = r => map.solids.filter(s => s.role === r), st = mat('stone', {}), R = rng(91);
  for (const s of S('balcony_rail')) grp.add(rail(s));
  for (const s of S('balustrade')) grp.add(rail(s, mat('pavcream', {})));
  for (const s of S('upper_storey')) { // a roof, a cornice, and lanterns at the eaves
    grp.add(curvedRoof(s.x0, s.z0, s.x1, s.z1, s.y1 + 0.12, Math.min(1.8, 0.35 * Math.min(s.x1 - s.x0, s.z1 - s.z0) + 0.5)));
    const cor = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 + 0.3, 0.14, s.z1 - s.z0 + 0.3), GOLD()); cor.position.set((s.x0 + s.x1) / 2, s.y1 + 0.05, (s.z0 + s.z1) / 2); grp.add(cor);
  }
  for (const s of S('balcony')) { // lanterns hang under the deck's outer edge, a banner from its middle, pots on the deck
    const along = s.x1 - s.x0 > s.z1 - s.z0, len = along ? s.x1 - s.x0 : s.z1 - s.z0, n = Math.max(2, Math.round(len / 2.6));
    const outer = map.solids.find(q => q.role === 'balcony_rail' && q.id.startsWith(s.id)); const oz = outer ? (outer.z0 + outer.z1) / 2 : s.z1, ox = outer ? (outer.x0 + outer.x1) / 2 : s.x0;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; grp.add(lantern(along ? s.x0 + len * t : ox, s.y0 - 0.62, along ? oz : s.z0 + len * t, 0.75, true)); }
    if (len > 3) grp.add(banner(along ? (s.x0 + s.x1) / 2 + 0.6 : ox + Math.sign(ox - (s.x0 + s.x1) / 2 || -1) * 0.08, s.y0 - 0.02, along ? oz + 0.1 : (s.z0 + s.z1) / 2, along ? 0 : Math.PI / 2, 0.8, 2.2));
  }
  for (const s of S('pier')) { const cap = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 + 0.16, 0.16, s.z1 - s.z0 + 0.16), GOLD()); cap.position.set((s.x0 + s.x1) / 2, s.y1 - 0.4, (s.z0 + s.z1) / 2); grp.add(cap); }
  for (const s of S('bridge')) { // an arched span: a stone spandrel with a round arch under the deck, between the two upper storeys
    const L = s.x1 - s.x0, W = s.z1 - s.z0, dk = s.y1, sh = new THREE.Shape(), spring = dk - 3.4, crown = dk - 0.55, rx = L / 2;
    sh.moveTo(0, spring - 0.6); sh.lineTo(0, dk); sh.lineTo(L, dk); sh.lineTo(L, spring - 0.6); sh.lineTo(L - 0.05, spring - 0.6);
    for (let k = 0; k <= 32; k++) { const a = k / 32 * Math.PI; sh.lineTo(rx + Math.cos(a) * (rx - 0.05), spring + Math.sin(a) * (crown - spring)); }
    sh.lineTo(0.05, spring - 0.6);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: W - 0.2, bevelEnabled: false }); planarUVxy(geo, 2.4);
    const m = new THREE.Mesh(geo, mat('stone', {})); m.position.set(s.x0, 0, s.z0 + 0.1); m.castShadow = true; grp.add(m);
    for (const z of [s.z0 + 0.06, s.z1 - 0.06]) { const pts = []; for (let k = 0; k <= 32; k++) { const a = k / 32 * Math.PI; pts.push(V(s.x0 + rx + Math.cos(a) * rx, spring + Math.sin(a) * (crown - spring) - 0.02, z)); }
      grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.06, 6), GOLD())); }
    for (let i = 1; i < 4; i++) grp.add(lantern(s.x0 + L * i / 4, dk + 1.02, s.z1 - 0.1, 0.6));
  }
  return grp;
}
function planarUVxy(g, tile) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, p.getY(i) / 3.2); uv.needsUpdate = true; }

// ---- map 1.4.0: the gorge beyond the north wall: faceted warm rock round the map's cliff boxes, green on their tops, the falls
// as moving water down their faces with mist at their feet, the river on the floor
function gorge(map) {
  const grp = new THREE.Group(), R = rng(29), rock = [0xbcb0bc, 0xb0a4b2, 0xc6bac2, 0xa89ca8].map(c => mat('gr' + c, { color: c, roughness: 1, flatShading: true, emissive: 0x1c1420, emissiveIntensity: 0.3 })); // lavender-cream, as the far cliffs 1E.1D paints in haze
  const green = mat('grgreen', { color: 0x7f9a6a, roughness: 1, flatShading: true });
  for (const s of map.solids.filter(s => s.role === 'cliff')) {
    const w = s.x1 - s.x0, h = s.y1 - s.y0, d = s.z1 - s.z0, geo = new THREE.BoxGeometry(w, h, d, Math.max(2, Math.round(w / 3)), Math.max(2, Math.round(h / 3)), Math.max(2, Math.round(d / 3))), p = geo.attributes.position;
    const key = i => `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`, off = {};
    for (let i = 0; i < p.count; i++) { const k = key(i); if (!off[k]) { const top = p.getY(i) > h / 2 - 0.01; off[k] = [(R() - 0.5) * 2.4, top ? R() * 3 : (R() - 0.5) * 1.2, (R() - 0.5) * 2.4]; } }
    for (let i = 0; i < p.count; i++) { const o = off[key(i)], bot = p.getY(i) < -h / 2 + 0.01, edge = Math.abs(p.getZ(i)) > d / 2 - 0.01 && p.getZ(i) > 0; // the gorge-side faces keep their line within 0.6 m
      p.setXYZ(i, p.getX(i) + o[0] * (edge ? 0.25 : 1), p.getY(i) + (bot ? 0 : o[1]), p.getZ(i) + o[2] * (edge ? 0.25 : 1)); }
    const g2 = geo.toNonIndexed(); g2.computeVertexNormals();
    const m = new THREE.Mesh(g2, rock[Math.floor(R() * rock.length)]); m.position.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2); m.receiveShadow = true; grp.add(m);
    if (s.y1 > 4) for (let i = 0, band = () => s.y0 + h * (0.35 + 0.18 * Math.floor(R() * 4)); i < Math.round(w * h / 90); i++) { const by = band(); // green on the ledges of the gorge-side face, as 1E.1D's falls run between green ledges
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8 + R() * 1.4, 1), green); c.scale.set(1.3, 0.75, 1.1); // round 5: rounder and set into the face (flat discs read as floating) const gx = R() < 0.5;
      if (s.z1 < -40) c.position.set(s.x0 + R() * w, by, s.z1 - 0.2); else if (s.x0 > 20) { c.position.set(s.x0 + 0.2, by, s.z0 + R() * d); c.rotation.y = Math.PI / 2; } else if (s.x1 < 0) { c.position.set(s.x1 - 0.2, by, s.z0 + R() * d); c.rotation.y = Math.PI / 2; } else continue; grp.add(c); }
    if (s.y1 > 4) for (let i = 0; i < Math.round(w * d / 120); i++) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(2 + R() * 3, 1), green); c.scale.y = 0.45; c.position.set(s.x0 + R() * w, s.y1 + 0.5, s.z0 + R() * d); grp.add(c); }
  }
  const [c, g] = canvas(64, 256), Rw = rng(12); g.fillStyle = '#c4d6e0'; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(255,255,255,${0.55 + Rw() * 0.45})`; g.fillRect(Rw() * 60, 0, 3 + Rw() * 9, 256); } // broad white ropes of water over a blue-grey sheet, legible at 50 m
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(150,176,192,${0.3 + Rw() * 0.3})`; g.fillRect(Rw() * 64, Rw() * 256, 1 + Rw() * 2, 20 + Rw() * 50); }
  const wt = toTex(c), wm = new THREE.MeshBasicMaterial({ map: wt, transparent: true, opacity: 0.92, color: 0xf4f0f4, fog: false });
  const mist = mat('mist', { color: 0xffffff, transparent: true, opacity: 0.5, roughness: 1, depthWrite: false });
  for (const s of map.solids.filter(s => s.role === 'falls')) {
    const w = Math.max(s.x1 - s.x0, s.z1 - s.z0), h = s.y1 - s.y0, t = wt.clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, w / 3), h / 30); const m2 = wm.clone(); m2.map = t;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m2), alongX = s.x1 - s.x0 > s.z1 - s.z0; f.position.set(alongX ? (s.x0 + s.x1) / 2 : s.x0 - 0.5, (s.y0 + s.y1) / 2, alongX ? s.z1 + 0.5 : (s.z0 + s.z1) / 2); if (!alongX) f.rotation.y = -Math.PI / 2; grp.add(f);
    for (let i = 0; i < 16; i++) { const up = R() ** 2 * 7, b = new THREE.Mesh(new THREE.IcosahedronGeometry(w * (0.6 + R() * 0.7) * (1 - up / 14), 1), mist); b.scale.y = 0.6; b.position.set(f.position.x + (R() - 0.5) * w * 2.2, s.y0 + 0.6 + up, f.position.z + (alongX ? 1 : -1) * (0.6 + R() * 2.5)); grp.add(b); } // round 5 (both daemons): spray rising from the falls' feet
    const tick = () => { t.offset.y -= 0.012; requestAnimationFrame(tick); }; tick();
  }
  return grp;
}

// ---- the shrine: a glowing gold sigil in a lit arch over the altar ---------------------------------------------------------------
function shrine(map) {
  const a = map.solids.find(s => s.id === 'shrine-altar'), grp = new THREE.Group(); if (!a) return grp;
  const cx = (a.x0 + a.x1) / 2, [c, g] = canvas(256); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#ffd27a'; g.lineWidth = 7;
  g.beginPath(); g.arc(128, 110, 70, 0, 7); g.stroke(); g.beginPath(); g.arc(128, 110, 46, 0, 7); g.stroke(); g.beginPath(); g.moveTo(128, 40); g.lineTo(128, 230); g.moveTo(84, 196); g.quadraticCurveTo(128, 150, 172, 196); g.stroke();
  const sig = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: toTex(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  sig.position.set(cx, a.y0 + 2.75, a.z0 + 0.03); grp.add(sig);
  const glow = new THREE.PointLight(0xffb860, 6, 9, 1.6); glow.position.set(cx, a.y0 + 2.15, a.z0 + 2.1); grp.add(glow);
  grp.add(lantern(a.x0 + 0.3, a.y1, (a.z0 + a.z1) / 2, 0.6), lantern(a.x1 - 0.3, a.y1, (a.z0 + a.z1) / 2, 0.6));
  return grp;
}

export function dress(map, groundAt, grey, scene, lights) {
  reskin(grey);
  const root = new THREE.Group(); root.name = 'dress';
  const pav = map.solids.find(s => s.id === 'tree-shrine'), tea = map.solids.find(s => s.id === 'tree-tea');
  root.add(...trims(map), archivolts(map), props(map, groundAt), vines(map), pots(map), pavilion(map), cliffs(), shrine(map), upper(map), gorge(map));
  if (pav) root.add(blossomTree((pav.x0 + pav.x1) / 2, pav.y0, (pav.z0 + pav.z1) / 2, 0.9, -0.12)); // map 1.4.0: smaller, its canopy under the upper storey
  if (tea) root.add(blossomTree((tea.x0 + tea.x1) / 2, tea.y0, (tea.z0 + tea.z1) / 2, 1.2, 0.1));
  scene.add(root); sky(scene);
  // a golden low sun from the east over the pavilion, a warm lavender fill, warm lantern light at the arcade and the tables
  lights.hemi.color.set(0xf8dcc4); lights.hemi.groundColor.set(0xc8986e); lights.hemi.intensity = 0.7; lights.ambient.color?.set(0xffe6d4); lights.ambient.intensity = 0.15;
  lights.sun.color.set(0xffb468); lights.sun.intensity = 4.2; lights.sun.position.set(48, 20, 14);
  for (const [x, y, z, i] of [[0, 1.8, -3.6, 8], [-3.8, 1.8, -3.6, 6], [3.8, 1.8, -3.6, 6], [3.4, 5.0, -7.8, 6], [-7.9, 1.6, 3.6, 4], [-10.4, 1.6, 6.4, 4], [-8.8, 3.0, -8, 4], [8, 1.8, 3.9, 4]]) { const L = new THREE.PointLight(0xffb060, i, 10, 1.6); L.position.set(x, y, z); root.add(L); }
  if (lights.renderer) { lights.renderer.toneMapping = THREE.ACESFilmicToneMapping; lights.renderer.toneMappingExposure = 1.02; }
  const marks = new URLSearchParams(location.search).get('marks') === '1';
  if (!marks) for (const o of grey.children) if (o.userData.anchor || o.isLine) o.visible = false; // anchor rings and zone outlines are map aids
  return root;
}
