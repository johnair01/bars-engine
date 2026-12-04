// Bare Mountain Proving Grounds, the first dressed scene (Environment Foundry Experiment 001, stage 4).
// Bible step 5, architectural and material expression: this file only changes how the map looks. Nothing here adds ground,
// a wall or a route; collision and the walk still read map.json through nav.js, and every added piece sits inside a
// solid's footprint, on a map anchor, or outside the map bounds. The page shows the greybox again with ?grey=1.
//
// Material grammar (Bible 1C): stone for the terraces, steps and ground, plaster for walls and parapets, timber for the
// gate, lacquer for its posts, metal for the lantern. Roughly 60% broad stone, 30% plaster and timber, 10% accents (the
// vermilion posts, the lantern light, the bronze plinth rings). Every texture is drawn here from a seed.
// Decor that can hide something from a camera carries userData.decor, so bare_mountain_cams.mjs counts it as an occluder.
import * as THREE from 'three';

const rng = seed => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const tex = (draw, size = 256, repeat = 1) => {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size, rng(size * 7 + 3));
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.repeat.set(repeat, repeat); return t;
};
const speckle = (g, n, r, base, amt, size, rand) => { for (let i = 0; i < n; i++) { const v = (rand() - 0.5) * amt; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 250 : 0},${v > 0 ? 235 : 0},${Math.abs(v) / 255})`; g.fillRect(rand() * size, rand() * size, 1 + rand() * r, 1 + rand() * r); } };

// ---- the textures: one tile is TILE metres on a side, so a block course reads at the same size everywhere ----------------
const TILE = 2;
function blocks(base, mortar, rows, seed, dark = 0) { // ashlar courses, offset each row
  return tex((g, S, R) => {
    g.fillStyle = mortar; g.fillRect(0, 0, S, S); const h = S / rows;
    for (let r = 0; r < rows; r++) {
      const n = 2 + (r % 2), w = S / n, off = (r % 2) * w * 0.5;
      for (let i = -1; i < n + 1; i++) {
        const v = (R() - 0.5) * 26 - dark; g.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v * 0.9})`;
        g.fillRect(i * w + off + 2, r * h + 2, w - 4, h - 4);
      }
    }
    speckle(g, 900, 2, 0, 60, S, R);
  }, 256, 1);
}
const T = {};
function slabs(base, joint, rows, seed) { // flagstones: rows of uneven height, slabs of uneven width, thin joints, faint veining
  return tex((g, S, R) => {
    g.fillStyle = joint; g.fillRect(0, 0, S, S); let y = 0;
    while (y < S - 4) {
      const h = Math.min(S - y, S / rows * (0.7 + R() * 0.6)); let x = -R() * 60;
      while (x < S) { const w = 50 + R() * 110, v = (R() - 0.5) * 16; g.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`; g.fillRect(x + 1.5, y + 1.5, w - 3, h - 3);
        g.strokeStyle = `rgba(150,140,160,${0.08 + R() * 0.08})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x + R() * w, y); g.lineTo(x + R() * w, y + h); g.stroke(); x += w; }
      y += h;
    }
    speckle(g, 2500, 1.5, 0, 26, S, R);
  }, 512, 1);
}
function textures() {
  if (T.ready) return T; T.ready = true;
  T.limestone = blocks([204, 196, 206], '#8f8798', 4, 11);
  T.slate = blocks([200, 192, 200], '#9d94a3', 3, 23); T.slate.repeat.set(0.5, 0.5); // round 5: pale cut blocks, 1.3 m courses
  T.flag = slabs([214, 206, 212], '#a89fac', 5, 13); T.flag.repeat.set(0.25, 0.25); // round 5: big irregular slabs, one tile per 8 m
  T.plaster = blocks([214, 207, 213], '#a69dab', 2, 29); T.plaster.repeat.set(0.5, 0.5); T.plaster0 = tex((g, S, R) => { g.fillStyle = '#dcd5dc'; g.fillRect(0, 0, S, S); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(130,120,140,${0.03 + R() * 0.04})`; g.beginPath(); g.ellipse(R() * S, R() * S, 20 + R() * 40, 8 + R() * 18, R() * 3, 0, 7); g.fill(); } speckle(g, 1500, 1.5, 0, 40, S, R); });
  T.gravel = tex((g, S, R) => { g.fillStyle = '#b9ab8c'; g.fillRect(0, 0, S, S); for (let i = 0; i < 2600; i++) { const v = 170 + R() * 40; g.fillStyle = `rgb(${v},${v - 10},${v - 34})`; g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 2.5); } for (let i = 0; i < 22; i++) { g.strokeStyle = 'rgba(90,76,56,.12)'; g.lineWidth = 1; g.beginPath(); const y = R() * S; g.moveTo(0, y); g.bezierCurveTo(S * 0.3, y + 6, S * 0.7, y - 6, S, y); g.stroke(); } }, 256);
  T.moss = tex((g, S, R) => { g.fillStyle = '#5d7046'; g.fillRect(0, 0, S, S); for (let i = 0; i < 3200; i++) { const v = (R() - 0.5) * 60; g.fillStyle = `rgba(${90 + v},${120 + v},${70 + v * 0.6},.7)`; g.fillRect(R() * S, R() * S, 2 + R() * 3, 2 + R() * 3); } });
  T.timber = tex((g, S, R) => { g.fillStyle = '#6b4a30'; g.fillRect(0, 0, S, S); for (let i = 0; i < 90; i++) { const v = (R() - 0.5) * 40; g.strokeStyle = `rgba(${40 + v},${25 + v * 0.6},${15},.4)`; g.lineWidth = 1 + R() * 2; g.beginPath(); const x = R() * S; g.moveTo(x, 0); g.bezierCurveTo(x + 8, S * 0.3, x - 8, S * 0.7, x + 3, S); g.stroke(); } });
  T.lacquer = tex((g, S, R) => { g.fillStyle = '#a3322a'; g.fillRect(0, 0, S, S); speckle(g, 500, 2, 0, 30, S, R); }, 64);
  T.roof = tex((g, S, R) => { g.fillStyle = '#2f3a3d'; g.fillRect(0, 0, S, S); for (let i = 0; i < 8; i++) { g.fillStyle = `rgb(${52 + R() * 18},${64 + R() * 18},${68 + R() * 18})`; g.fillRect(i * 32 + 1, 0, 30, S); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * 32, 0, 2, S); } });
  T.arena = tex((g, S, R) => { // a circular cap: concentric rings and a cardinal cross, drawn on the disc's own 0..1 UVs
    g.fillStyle = '#d6d0da'; g.fillRect(0, 0, S, S); const c = S / 2;
    for (const [r, w, col] of [[0.98, 7, '#c9a24a'], [0.9, 3, '#c9a24a'], [0.72, 22, '#a7aac8'], [0.55, 4, '#c9a24a'], [0.2, 5, '#c9a24a']]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, c, r * c, 0, 7); g.stroke(); }
    g.strokeStyle = '#c9a24a'; g.lineWidth = 3; g.beginPath(); g.moveTo(c, 6); g.lineTo(c, S - 6); g.moveTo(6, c); g.lineTo(S - 6, c); g.stroke(); speckle(g, 2000, 2, 0, 50, S, R);
  }, 512);
  T.marble = tex((g, S, R) => { g.fillStyle = '#efe8d8'; g.fillRect(0, 0, S, S); for (let i = 0; i < 24; i++) { g.strokeStyle = `rgba(120,115,110,${0.1 + R() * 0.15})`; g.lineWidth = 1; g.beginPath(); g.moveTo(R() * S, R() * S); g.bezierCurveTo(R() * S, R() * S, R() * S, R() * S, R() * S, R() * S); g.stroke(); } }, 128);
  T.bark = tex((g, S, R) => { g.fillStyle = '#4b3626'; g.fillRect(0, 0, S, S); for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(20,12,6,${0.2 + R() * 0.3})`; g.lineWidth = 2; const x = R() * S; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (R() - 0.5) * 10, S); g.stroke(); } }, 128);
  return T;
}
const M = {};
const mat = (key, map, o = {}) => (M[key] = M[key] || new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0, ...o }));

// scale a BoxGeometry's UVs to metres so one texture tile covers TILE metres whatever the slab's size
function metreUV(g, w, h, d) {
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / TILE, uv.getY(i) * dims[f][1] / TILE); }
  uv.needsUpdate = true;
}
function planarUV(g, ox, oz) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i)) / TILE, (p.getZ(i)) / TILE); uv.needsUpdate = true; }

// ---- re-skin every greybox solid by role; geometry is kept, only materials and UVs change ------------------------------
function reskin(grey) {
  const t = textures();
  const skin = {
    terrace: [mat('t-side', t.slate), mat('t-side', t.slate), mat('t-top', t.flag)], // a terrace: rough slate walls, flagstone top
    stair: [mat('stair', t.limestone)], landing: [mat('landing', t.flag)], causeway: [mat('landing', t.flag)],
    ramp: [mat('ramp', t.flag)], parapet: [mat('plaster', t.plaster)], kerb: [mat('kerb', t.limestone, { color: 0xe6dfe3 })], kerb_post: [mat('kpost', t.limestone, { color: 0xf0eaee })], wall: [mat('plaster', t.plaster)],
    obstacle: [mat('obst', t.limestone, { color: 0xf2ecef })], plinth: [mat('marble', t.marble)], arena_floor: [mat('arena', t.arena)],
    gate_post: [mat('gpost', t.limestone, { color: 0xeee6ea })], lantern: [mat('lantern', t.limestone)], tree_trunk: [mat('bark', t.bark)],
  };
  for (const m of grey.children) {
    const s = m.userData.solid; if (!s) continue; const set = skin[s.role]; if (!set) continue;
    if (s.kind === 'disc') {
      // a cylinder's materials are [side, top, bottom]; the arena's ring pattern wants the top's own UVs
      m.material = s.role === 'arena_floor' || s.role === 'plinth' ? [mat('side-' + s.role, t.limestone), set[0], set[0]] : set[0];
    } else if (s.kind === 'ramp') { planarUV(m.geometry); m.material = set[0]; }
    else {
      const w = s.x1 - s.x0, d = s.z1 - s.z0, h = (s.kind === 'blocker' ? s.y1 : s.top) - s.y0;
      m.geometry = m.geometry.clone(); metreUV(m.geometry, w, h, d);
      m.material = set.length === 3 ? [set[0], set[0], set[2], set[0], set[0], set[0]] : set[0]; // box faces: +x -x +y -y +z -z
    }
  }
}

// ---- the ground, the sky and the hills ----------------------------------------------------------------------------------
function ground(map, grey) {
  const t = textures(), B = map.bounds, gw = B.x1 - B.x0, gd = B.z1 - B.z0;
  const old = grey.children.find(o => o.isMesh && o.geometry.type === 'PlaneGeometry'); if (old) {
    const g = t.flag.clone(); g.needsUpdate = true; g.repeat.set(gw / 8, gd / 8); old.material = new THREE.MeshStandardMaterial({ map: g, roughness: 1 });
  }
  const isl = new THREE.Group(), IX = 72, IZ = 56, m = t.flag.clone(); m.needsUpdate = true; m.repeat.set(IX * 2 / 8, IZ * 2 / 8);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(IX * 2, IZ * 2), new THREE.MeshStandardMaterial({ map: m, color: 0xe4dde2, roughness: 1 })); // round 5: pale stone, no green field
  top.rotation.x = -Math.PI / 2; top.position.y = -0.04; top.receiveShadow = true; isl.add(top);
  const rock = new THREE.MeshStandardMaterial({ color: 0xa9a1b4, roughness: 1, flatShading: true });
  for (const [x, z, w, d] of [[0, IZ, IX * 2, 0.5], [0, -IZ, IX * 2, 0.5], [IX, 0, 0.5, IZ * 2], [-IX, 0, 0.5, IZ * 2]]) { // the island's cliff skirt, a faceted wall down to the cloud sea
    const g = new THREE.BoxGeometry(w, 46, d, Math.max(1, Math.round(w / 6)), 6, Math.max(1, Math.round(d / 6))), p = g.attributes.position, r = rng(Math.abs(x * 3 + z) + 3);
    for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) + (r() - 0.5) * 2.4); p.setZ(i, p.getZ(i) + (r() - 0.5) * 2.4); } g.computeVertexNormals();
    const w2 = new THREE.Mesh(g, rock); w2.position.set(x, -23, z); isl.add(w2);
  }
  const cloud = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshBasicMaterial({ map: cloudTex(), fog: false })); cloud.rotation.x = -Math.PI / 2; cloud.position.y = -22; isl.add(cloud);
  return isl;
}
function cloudTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), R = rng(8); g.fillStyle = '#f1f0f4'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) { const x = R() * 512, y = R() * 512, r = 20 + R() * 60, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${0.5 + R() * 0.3})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < 60; i++) { const x = R() * 512, y = R() * 512, r = 30 + R() * 50, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(170,176,200,.22)'); gr.addColorStop(1, 'rgba(170,176,200,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function sky(scene) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7fa6d8'); gr.addColorStop(0.42, '#b3c8e8'); gr.addColorStop(0.7, '#dcdcef'); gr.addColorStop(1, '#ece6ee'); g.fillStyle = gr; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; scene.fog = new THREE.Fog(0xd6d6ea, 55, 300); // round 5: lavender haze from 55 m
}
function hills(map) {
  const R = rng(5), grp = new THREE.Group(), rockMat = new THREE.MeshStandardMaterial({ emissive: 0x383c56, color: 0x7f85a2, roughness: 1, flatShading: true, fog: false }), snow = new THREE.MeshStandardMaterial({ color: 0xf2f5fb, emissive: 0x4a4e58, roughness: 1, flatShading: true, fog: false }); // round 9 loop: rock a step darker and snow brighter, so the cap reads as snow against rock as 1E.1C paints it // round 6 loop: the far range is out of the haze, as 1E.1C paints it clear
  const pillarMats = [0xa59db4, 0x968fa8, 0xb3aabd, 0x8c869f].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  for (let i = 0; i < 46; i++) { // round 5: near cliff pillars, the reference's stacked columns with flat tops and gold trees
    const a = (i / 46) * Math.PI * 2 + R() * 0.12, d = 92 + R() * 60, h = 30 + R() * 55 * (0.6 + 0.4 * Math.max(0, -Math.cos(a))), r = 7 + R() * 9;
    const x = Math.sin(a) * d * 1.15, z = Math.cos(a) * d, pm = pillarMats[Math.floor(R() * pillarMats.length)];
    let y0 = -22, rr = r; const tiers = 2 + Math.floor(R() * 3);
    for (let t = 0; t < tiers; t++) { // stacked columns: each tier narrower, offset, with a ledge where it meets the one below
      const th = (h / tiers) * (0.8 + R() * 0.4), g = new THREE.CylinderGeometry(rr * (0.82 + R() * 0.12), rr, th, 5 + Math.floor(R() * 3), 3), p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const f = 0.8 + R() * 0.4; p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); }
      g.computeVertexNormals(); const m = new THREE.Mesh(g, pm), ox = t ? (R() - 0.5) * rr * 0.4 : 0, oz = t ? (R() - 0.5) * rr * 0.4 : 0;
      m.position.set(x + ox, y0 + th / 2, z + oz); m.rotation.y = R() * 6; grp.add(m); y0 += th; rr *= 0.7 + R() * 0.15;
    }
    if (R() < 0.6) grp.add(bonsai(x, y0, z, 2.2 + R() * 1.5));
  }
  for (let i = 0; i < 22; i++) { // massifs rising out of the cloud sea, taller to the north, the far ones snow-capped
    const a = (i / 22) * Math.PI * 2 + R() * 0.25, dist = 240 + R() * 90, h = 90 + R() * 150 * (0.4 + 0.6 * Math.max(0, -Math.cos(a))), w = 42 + R() * 40;
    const g = new THREE.ConeGeometry(w, h, 6, 3), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) + (R() - 0.5) * 9), p.setZ(k, p.getZ(k) + (R() - 0.5) * 9); g.computeVertexNormals();
    const m = new THREE.Mesh(g, rockMat), x = Math.sin(a) * dist * 1.2, z = Math.cos(a) * dist; m.position.set(x, h / 2 - 22, z); grp.add(m);
    if (h > 110) { const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.5, h * 0.46, 6, 1), snow); cap.position.set(x, h - 22 - h * 0.23 + 0.6, z); cap.rotation.y = m.rotation.y; grp.add(cap); }
  }
  for (let i = 0; i < 14; i++) { const a = R() * 6.28, d = 100 + R() * 80, c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.85, fog: false })); c.scale.set(60 + R() * 60, 20 + R() * 14, 1); c.position.set(Math.sin(a) * d * 1.2, -4 + R() * 26, Math.cos(a) * d); grp.add(c); }
  for (let i = 0; i < 18; i++) { const a = R() * 6.28, d = 200 + R() * 60, c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.9, fog: false })); c.scale.set(90 + R() * 80, 30 + R() * 20, 1); c.position.set(Math.sin(a) * d, 60 + R() * 70, Math.cos(a) * d); grp.add(c); }
  // round 6 loop: two hero peaks, snow on their upper half, where 1E.1C and 1E.1A put a summit above the walls
  for (const [x, z, h, w, rot] of [[128, -272, 250, 120, 0.3], [-120, -310, 270, 135, 1.1], [-150, -260, 200, 100, 0.7], [190, -230, 150, 80, 2.0]]) {
    const g = new THREE.ConeGeometry(w, h, 10, 7).toNonIndexed(), pp = g.attributes.position, jit = new Map(); for (let k = 0; k < pp.count; k++) { const yy = pp.getY(k); if (yy < h / 2 - 1) { const key = `${pp.getX(k).toFixed(2)},${yy.toFixed(2)},${pp.getZ(k).toFixed(2)}`; if (!jit.has(key)) jit.set(key, [(R() - 0.5) * w * 0.34, (R() - 0.5) * h * 0.06, (R() - 0.5) * w * 0.34]); const j = jit.get(key); pp.setXYZ(k, pp.getX(k) + j[0], yy + j[1], pp.getZ(k) + j[2]); } } g.computeVertexNormals(); // round 7: craggier, as 1E.1C paints its summit
    const m = new THREE.Mesh(g, rockMat); m.position.set(x, h / 2 - 30, z); m.rotation.y = rot; grp.add(m);
    const cg = new THREE.ConeGeometry(w * 0.34, h * 0.34, 7, 2), cp = cg.attributes.position; for (let k = 0; k < cp.count; k++) { if (cp.getY(k) < 0) { cp.setX(k, cp.getX(k) * (0.85 + R() * 0.3)); cp.setY(k, cp.getY(k) - R() * h * 0.08); cp.setZ(k, cp.getZ(k) * (0.85 + R() * 0.3)); } } cg.computeVertexNormals();
    const cap = new THREE.Mesh(cg, snow); cap.position.set(x, h - 30 - h * 0.17 + 0.8, z); cap.rotation.y = rot; grp.add(cap);
  }
  for (const [x, y, z, w] of [[-60, 70, -190, 110], [40, 95, -220, 130], [120, 60, -200, 90], [-20, 120, -260, 150], [160, 110, -240, 120], [0, 30, -150, 150], [-20, 48, -170, 120], [16, 14, -120, 90]]) { const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.9, fog: false })); c.scale.set(w, w * 0.32, 1); c.position.set(x, y, z); grp.add(c); } // round 6 loop: clouds in the northern sky round the summits
  for (let i = 0; i < 44; i++) { const a = (i / 44) * 6.28 + R() * 0.1, d = 170 + R() * 50, c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.95, fog: false })); c.scale.set(80 + R() * 50, 22 + R() * 12, 1); c.position.set(Math.sin(a) * d * 1.15, 6 + R() * 22, Math.cos(a) * d); grp.add(c); } // round 6 loop: a cloud bank round the island at the massifs' feet
  return grp;
}
let puff; function cloudPuff() { if (puff) return puff; const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d'), R = rng(3); for (let i = 0; i < 26; i++) { const x = 30 + R() * 196, y = 40 + R() * 24, r = 16 + R() * 26, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } return (puff = new THREE.CanvasTexture(c)); }

// ---- scatter outside the map bounds only: pines and rocks, instanced -------------------------------------------------
function scatter(map) {
  const R = rng(9), B = map.bounds, grp = new THREE.Group(), N = 40, M0 = 3;
  const inside = (x, z, pad) => x > B.x0 - pad && x < B.x1 + pad && z > B.z0 - pad && z < B.z1 + pad;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3, 6), mat('bark', textures().bark), N);
  const cone = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.2, 0), new THREE.MeshStandardMaterial({ color: 0xdcae42, roughness: 0.9, flatShading: true }), N); // round 5: gold crowns, no green pines
  const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xb4acbb, roughness: 1, flatShading: true }), 90);
  const o = new THREE.Object3D(); let n = 0, r = 0;
  while (n < N) {
    const x = (R() - 0.5) * 136, z = (R() - 0.5) * 104; if (inside(x, z, 6)) continue; const s = 0.8 + R() * 1.1;
    o.position.set(x, 1.5 * s, z); o.scale.set(s, s, s); o.rotation.set(0, R() * 6, 0); o.updateMatrix(); trunk.setMatrixAt(n, o.matrix);
    o.position.set(x, 3.4 * s, z); o.scale.set(s * 1.3, s * 0.6, s * 1.3); o.updateMatrix(); cone.setMatrixAt(n, o.matrix); n++;
  }
  while (r < 90) {
    const x = (R() - 0.5) * 136, z = (R() - 0.5) * 104; if (inside(x, z, 3)) continue; const s = 0.4 + R() * 1.6;
    o.position.set(x, s * 0.4, z); o.scale.set(s * 1.3, s * 0.8, s); o.rotation.set(R(), R() * 6, R()); o.updateMatrix(); rock.setMatrixAt(r++, o.matrix);
  }
  for (const m of [trunk, cone, rock]) { m.castShadow = true; m.receiveShadow = true; grp.add(m); }
  return grp;
}

// ---- the Temple of Precision accents: the entrance gate, the plinth rings, the lantern, the stillness tree, the lane marks --
function accents(map, groundAt) {
  const t = textures(), grp = new THREE.Group(), solid = id => map.solids.find(s => s.id === id), anchor = id => map.anchors.find(a => a.id === id);
  const box = (w, h, d, m, x, y, z, decor = false) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; if (decor) o.userData.decor = true; grp.add(o); return o; };
  // the gate: a lintel (kasagi) and tie beam (nuki) across the two posts, and a tiled roof with up-turned eaves
  const gw = solid('gate-w'), ge = solid('gate-e');
  if (gw && ge) {
    const cx = (gw.x0 + ge.x1) / 2, cz = (gw.z0 + gw.z1) / 2, span = ge.x1 - gw.x0, top = gw.y1;
    box(span - 2.2, 0.28, 0.5, mat('cope', t.limestone, { color: 0xf4eef2 }), cx, top - 0.5, cz, true); // tie beam between the posts
    box(span + 1.4, 0.36, 0.9, GOLD(), cx, top + 0.2, cz, true); // lintel, gold on stone (round 5)
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1, 1, 4, 1), mat('roof5', null, { color: 0xa39bb0, flatShading: true, side: THREE.DoubleSide })); // a four-sided hip roof, stone (round 5)
    roof.scale.set((span + 2.6) * 0.72, 1.0, 1.7); roof.rotation.y = Math.PI / 4; roof.position.set(cx, top + 0.75, cz); roof.castShadow = true; roof.userData.decor = true; roof.scale.y = 1.0; grp.add(roof);
    box(0.5, 0.5, 0.5, mat('bronze', null, { color: 0xb08a3c, metalness: 0.8, roughness: 0.4 }), cx, top + 1.45, cz, true); // the finial
  }
  // plinths: a bronze ring around each
  for (const s of map.solids.filter(q => q.role === 'plinth')) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(s.r + 0.05, 0.05, 8, 40), mat('bronze', null, { color: 0xb08a3c, metalness: 0.8, roughness: 0.4 }));
    ring.rotation.x = Math.PI / 2; ring.position.set(s.x, s.top + 0.04, s.z); grp.add(ring);
  }
  // the lantern on the stillness terrace: a stone post (already a solid), a lit cage on top, and one warm light
  const lan = solid('lantern-still');
  if (lan) {
    const cx = (lan.x0 + lan.x1) / 2, cz = (lan.z0 + lan.z1) / 2;
    box(0.5, 0.44, 0.5, new THREE.MeshStandardMaterial({ color: 0xf0c27a, emissive: 0xff9a3c, emissiveIntensity: 0.7 }), cx, lan.y1 + 0.22, cz);
    box(0.7, 0.1, 0.7, mat('slate-cap', t.slate), cx, lan.y1 + 0.5, cz); const l = new THREE.PointLight(0xffb55a, 22, 14, 2); l.position.set(cx, lan.y1 + 0.3, cz); grp.add(l);
  }
  // the tree on the stillness terrace: layered pine boughs over the trunk solid
  const tr = solid('tree-still');
  if (tr) {
    const cx = (tr.x0 + tr.x1) / 2, cz = (tr.z0 + tr.z1) / 2, pine = new THREE.MeshStandardMaterial({ color: 0xd9a93c, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4 - i * 0.5, 0), pine); c.scale.y = 0.55; c.position.set(cx + (i - 1) * 0.5, tr.y1 + 0.3 + i * 0.9, cz); c.castShadow = true; c.userData.decor = true; grp.add(c); }
  }
  // sitting stones on the three sit anchors, and a flat inlay disc under each of the partner and form marks in the arena
  for (const a of map.anchors) {
    const g = groundAt(a.x, a.z);
    if (a.kind === 'sit') { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.18, 14), mat('sit', t.slate)); m.position.set(a.x, g + 0.09, a.z); m.receiveShadow = m.castShadow = true; grp.add(m); }
    if (a.kind === 'partner' || a.kind === 'practice') { const m = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20), new THREE.MeshStandardMaterial({ color: a.kind === 'partner' ? 0x8a6a4a : 0xa59470, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.x = -Math.PI / 2; m.position.set(a.x, g + 0.006, a.z); grp.add(m); }
    if (a.kind === 'lane_start' || a.kind === 'lane_end') { // a bronze line across the lane, 2.7 m wide as the Bible's narrowest lane
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 2.7), new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.6, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2; m.position.set(a.x, g + 0.006, a.z); grp.add(m);
    }
    if (a.kind === 'spawn') { const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshStandardMaterial({ color: 0xa3322a, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.x = -Math.PI / 2; m.position.set(a.x, g + 0.006, a.z); grp.add(m); }
  }
  return grp;
}

// ---- second layer: carved panels on the plaster, moss on the stone, water outside the grounds -------------------------------
function carved() { // a lattice-and-border relief drawn as a darker plaster panel
  return tex((g, S, R) => {
    g.fillStyle = '#d8cbae'; g.fillRect(0, 0, S, S); g.strokeStyle = '#8f7f62'; g.lineWidth = 6; g.strokeRect(8, 8, S - 16, S - 16); g.lineWidth = 2; g.strokeRect(22, 22, S - 44, S - 44);
    g.lineWidth = 3; const c = S / 2; for (let i = 1; i <= 4; i++) { g.beginPath(); g.moveTo(c, 40 + i * 12); g.lineTo(S - 40 - i * 12, c); g.lineTo(c, S - 40 - i * 12); g.lineTo(40 + i * 12, c); g.closePath(); g.stroke(); }
    g.fillStyle = '#a3322a'; g.beginPath(); g.arc(c, c, 9, 0, 7); g.fill(); speckle(g, 500, 1.5, 0, 40, S, R);
  }, 128);
}
function mossTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), R = rng(41);
  for (let i = 0; i < 260; i++) { const x = 64 + (R() - 0.5) * 110 * Math.sqrt(R()), y = 64 + (R() - 0.5) * 110 * Math.sqrt(R()), d = Math.hypot(x - 64, y - 64); g.fillStyle = `rgba(${70 + R() * 30},${110 + R() * 40},${60},${Math.max(0.1, 0.9 - d / 70)})`; g.beginPath(); g.arc(x, y, 2 + R() * 4, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function accents2(map, groundAt) {
  const grp = new THREE.Group(), R = rng(77), panelTex = carved(), moss = new THREE.MeshStandardMaterial({ map: mossTex(), transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const panel = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.95 });
  // a carved panel every 3 m along each parapet and the middle wall, on both faces, one terrace-step above the floor it stands on
  for (const s of map.solids.filter(q => q.role === 'parapet' || q.role === 'wall')) {
    const w = s.x1 - s.x0, d = s.z1 - s.z0, alongX = w > d, len = alongX ? w : d, th = alongX ? d : w, n = Math.floor(len / 3); if (n < 1) continue;
    const base = s.role === 'wall' ? 3.0 : s.y1 - 0.5; // the wall W-mid is 6 m tall: its panels sit at mid height; a parapet's sit on its visible metre
    const ph = s.role === 'wall' ? 1.6 : 0.6, pw = Math.min(1.4, 3 * 0.55);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n; for (const side of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), panel); m.receiveShadow = true;
        if (alongX) { m.position.set(s.x0 + t * len, base, (side < 0 ? s.z0 - 0.012 : s.z1 + 0.012)); m.rotation.y = side < 0 ? Math.PI : 0; }
        else { m.position.set(side < 0 ? s.x0 - 0.012 : s.x1 + 0.012, base, s.z0 + t * len); m.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2; }
        grp.add(m);
      }
    }
  }
  // moss: soft patches on flagstone terrace tops near their edges and on the lower stair treads' shaded corners
  for (const s of map.solids.filter(q => (q.role === 'terrace' || q.role === 'landing') && !q.dais)) { // round 10: never on the dais, which V-1A stands below (1E.1A's stand is clean stone)
    const w = s.x1 - s.x0, d = s.z1 - s.z0, k = Math.round(w * d / 60); const tops = s.top;
    for (let i = 0; i < k; i++) {
      const edge = R() < 0.5, x = edge ? (R() < 0.5 ? s.x0 + 0.8 : s.x1 - 0.8) : s.x0 + R() * w, z = edge ? s.z0 + R() * d : (R() < 0.5 ? s.z0 + 0.8 : s.z1 - 0.8), r = 0.7 + R() * 1.3;
      if (Math.abs(groundAt(x, z) - tops) > 0.05) continue; // only where this terrace's own top is the ground, never on a stair or a ramp
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), moss); m.rotation.set(-Math.PI / 2, 0, R() * 6); m.position.set(x, tops + 0.012, z); grp.add(m);
    }
  }
  // water: two still ponds and a stream outside the 84 x 60 m grounds, so the map gains no ground
  const water = new THREE.MeshStandardMaterial({ color: 0x4f7f95, metalness: 0.55, roughness: 0.12, transparent: true, opacity: 0.88 });
  for (const [x, z, a, b] of [[-62, 42, 14, 7], [58, 40, 11, 6]]) { const p = new THREE.Mesh(new THREE.CircleGeometry(1, 40), water); p.scale.set(a, b, 1); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.02, z); grp.add(p); }
  const stream = new THREE.Mesh(new THREE.PlaneGeometry(4, 90), water); stream.rotation.x = -Math.PI / 2; stream.position.set(-62, 0.015, -4); grp.add(stream);
  const rocks = new THREE.MeshStandardMaterial({ color: 0x8f8a7c, roughness: 1, flatShading: true });
  for (let i = 0; i < 30; i++) { const a = R() * 6.28, rr = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + R() * 0.5, 0), rocks), pnd = i % 2 ? [-62, 42, 14, 7] : [58, 40, 11, 6]; rr.position.set(pnd[0] + Math.cos(a) * (pnd[2] + 0.4), 0.15, pnd[1] + Math.sin(a) * (pnd[3] + 0.4)); rr.castShadow = true; grp.add(rr); }
  return grp;
}

// ---- third layer, toward the 1E.1 reference: a monumental gate and guardians behind the north terrace, banners and stone
// lanterns on the parapets, pavilions on rock plinths, waterfalls over the island's cliff, gold inlay rings, gold bonsai.
// Everything stands outside the map bounds or on a parapet top or face, so the map gains no ground and no route.
const GOLD = () => mat('gold', null, { color: 0xb8913f, metalness: 0.6, roughness: 0.45 });
const STONE = () => mat('stone3', null, { color: 0xb4aebd, roughness: 0.95, flatShading: true });
function bannerTex() {
  return tex((g, S) => { g.fillStyle = '#ece3d2'; g.fillRect(0, 0, S, S * 2); g.strokeStyle = '#c29a48'; g.lineWidth = 6; g.strokeRect(10, 10, S - 20, S * 2 - 20);
    g.fillStyle = '#c29a48'; g.beginPath(); g.moveTo(S / 2, S * 0.55); g.lineTo(S * 0.78, S); g.lineTo(S / 2, S * 1.45); g.lineTo(S * 0.22, S); g.closePath(); g.fill();
    g.fillStyle = '#ece3d2'; g.beginPath(); g.moveTo(S / 2, S * 0.75); g.lineTo(S * 0.62, S); g.lineTo(S / 2, S * 1.25); g.lineTo(S * 0.38, S); g.closePath(); g.fill(); }, 128);
}
function faceted(w, h, d, seed, mat0) { // a box with jittered vertices: the reference's cut-stone look
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2), p = g.attributes.position, r = rng(seed);
  for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) + (r() - 0.5) * 0.35); p.setY(i, p.getY(i) + (r() - 0.5) * 0.25); p.setZ(i, p.getZ(i) + (r() - 0.5) * 0.35); }
  g.computeVertexNormals(); const m = new THREE.Mesh(g, mat0 || STONE()); m.castShadow = m.receiveShadow = true; return m;
}
const NT = 18 * 6 / 35; // map 1.4.0: the north terrace's top, 18 risers (bare_mountain_map.py NT)
function gateBackdrop() { // round 6, toward 1E.1A (gaps-round6.md 1 and 2): a stair between cheek blocks up to a thick stepped portal
  const grp = new THREE.Group(), gx = 0, gz = -42.8, base = 2.5, t = textures(), cut = mat('cut6', t.limestone, { color: 0xdfe0ea });
  const blk = (w, h, d, x, y, z, m = cut) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); metreUV(o.geometry, w, h, d); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; grp.add(o); return o; };
  // round 7 (his A on efx-dressed-look-8): the gate sits on the north terrace, its stair foot at the terrace's back edge (z -30)
  // so the gate stair carries on where S5 lands; a foundation fills the 6 m under it down to the ground
  blk(34, NT / 1.6, 17.5, gx, -NT / 3.2, gz - 0.75); blk(34.3, 0.12, 17.8, gx, 0.02, gz - 0.75, GOLD()); // T-gate, z -30..-58, from the ground up to the north terrace (map 1.4.0: L3)
  // the platform: two cheek blocks either side of the stair and a deck behind it, all cut stone with a gold line under the coping
  for (const sx of [-1, 1]) { blk(10, base, 16, gx + sx * 12, base / 2, gz); blk(10.3, 0.4, 16.3, gx + sx * 12, base + 0.2, gz); blk(10.32, 0.1, 16.32, gx + sx * 12, base - 0.15, gz, GOLD()); }
  blk(14, base, 8.5, gx, base / 2, gz - 3.75);
  // map 1.3.0: the gate stair is the map's S8 (24 Bible risers), drawn by the greybox and reskin; this decor stair is off
  const N = 0; for (let i = 0; i < N; i++) { const h = base / N, d = 6.5 / N; blk(14, h * (i + 1), d, gx, h * (i + 1) / 2, gz + 8 - d * (i + 0.5)); blk(14, 0.04, 0.06, gx, h * (i + 1) + 0.02, gz + 8 - d * i - 0.03, GOLD()); }
  // the portal: an outer stepped jamb behind a thick chamfered ring, a double gold frame, a glowing crystal over an altar
  const ring = (o, i) => { const sh = new THREE.Shape(); sh.moveTo(-o[0], 0); sh.lineTo(-o[0], o[1]); sh.lineTo(-o[0] * 0.45, o[2]); sh.lineTo(0, o[3]); sh.lineTo(o[0] * 0.45, o[2]); sh.lineTo(o[0], o[1]); sh.lineTo(o[0], 0); sh.lineTo(-o[0], 0);
    const h = new THREE.Path(); h.moveTo(-i[0], 0); h.lineTo(-i[0], i[1]); h.lineTo(-i[0] * 0.45, i[2]); h.lineTo(0, i[3]); h.lineTo(i[0] * 0.45, i[2]); h.lineTo(i[0], i[1]); h.lineTo(i[0], 0); h.lineTo(-i[0], 0); sh.holes.push(h); return sh; };
  const O = [7.4, 10, 15, 16.2], I = [3.3, 8.4, 11.6, 12.4], ptx = t.limestone.clone(); ptx.repeat.set(0.075, 0.075); ptx.needsUpdate = true; // round 6 loop: block joints on the portal, as 1E.1A cuts it
  const portalM = new THREE.MeshStandardMaterial({ map: ptx, color: 0xdcdeea, roughness: 0.9, flatShading: true });
  const outer = new THREE.Mesh(new THREE.ExtrudeGeometry(ring([8.6, 10.2, 16, 17.4], [7, 9.6, 14.6, 15.6]), { depth: 2.4, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 1 }), portalM); outer.position.set(gx, base, gz - 3.4); outer.castShadow = true; grp.add(outer);
  const arch = new THREE.Mesh(new THREE.ExtrudeGeometry(ring(O, I), { depth: 4.0, bevelEnabled: true, bevelSize: 0.9, bevelThickness: 0.9, bevelSegments: 1 }), portalM); arch.position.set(gx, base, gz - 2); arch.castShadow = true; grp.add(arch);
  const goldM = new THREE.MeshStandardMaterial({ color: 0xe8c070, metalness: 0.6, roughness: 0.35, emissive: 0x8a6420, emissiveIntensity: 0.35 });
  for (const [o, i] of [[[4.5, 8.9, 12.4, 13.4], [3.9, 8.6, 12, 12.9]], [[6.6, 9.8, 14.4, 15.5], [6.1, 9.5, 14, 15.0]]]) { const f = new THREE.Mesh(new THREE.ExtrudeGeometry(ring(o, i), { depth: 0.2, bevelEnabled: false }), goldM); f.position.set(gx, base, gz + 2.95); grp.add(f); }
  blk(5, 1.2, 2.4, gx, base + 0.6, gz - 6); for (const sx of [-1, 1]) { const fin = faceted(1.2, 5, 3.4, 60 + sx); fin.position.set(gx + sx * 4.2, base + 2.5, gz - 8); grp.add(fin); }
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc860, emissiveIntensity: 1.4 })); crystal.scale.y = 2.0; crystal.position.set(gx, base + 6.5, gz); grp.add(crystal);
  const glow = new THREE.PointLight(0xffc870, 60, 40, 2); glow.position.set(gx, base + 4.2, gz + 2); grp.add(glow);
  // two tall pillars either side of the portal, gold-capped, each carrying a cream banner on a gold bracket
  const bt = bannerTex(), cloth = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.8, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    const px = gx + sx * 10.5, pil = faceted(2.2, 15, 2.2, 70 + sx); pil.position.set(px, base + 7.5, gz + 1.5); grp.add(pil);
    blk(2.8, 0.5, 2.8, px, base + 15.25, gz + 1.5, GOLD()); blk(2.6, 1.2, 2.6, px, base + 16.1, gz + 1.5);
    blk(3.2, 0.25, 0.25, px, base + 12.6, gz + 2.9, GOLD()); const ban = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6), cloth); ban.position.set(px, base + 9.5, gz + 3.0); grp.add(ban);
    grp.add(bonsai(gx + sx * 14.5, base + 0.4, gz + 5.5, 1.3));
    grp.add(bigLantern(gx + sx * 7.6, 0, gz + 8.6, 1.6));
  }
  grp.scale.setScalar(1.6); grp.position.set(gx * (1 - 1.6), NT, gz * (1 - 1.6)); // on the north terrace (map 1.4.0: L3, his B on efx-dressed-look-10) // the gate stands larger than the first round drew it
  return grp;
}
function bigLantern(x, y, z, k = 1) { // round 6 (gaps-round6.md 4): a chunky stone lantern, a lit box under a stone hat, knee to waist high
  const g = new THREE.Group(), st = STONE(), lit = new THREE.MeshStandardMaterial({ color: 0xffe6b0, emissive: 0xffa43c, emissiveIntensity: 1.3 });
  const add = (geo, m, yy, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.y = yy; o.rotation.y = ry; o.castShadow = true; g.add(o); };
  add(new THREE.BoxGeometry(0.55, 0.5, 0.55), st, 0.25); add(new THREE.BoxGeometry(0.3, 0.25, 0.3), st, 0.62);
  add(new THREE.BoxGeometry(0.5, 0.45, 0.5), lit, 0.97); add(new THREE.BoxGeometry(0.56, 0.05, 0.56), GOLD(), 0.74); add(new THREE.BoxGeometry(0.56, 0.05, 0.56), GOLD(), 1.2);
  add(new THREE.ConeGeometry(0.5, 0.35, 4), st, 1.4, Math.PI / 4);
  g.scale.setScalar(k); g.position.set(x, y, z); return g;
}
function seated(x, y, z, sx) { // a throne block, a robed body seated on it, a head with a crown, forearms resting on the knees
  const g = new THREE.Group(), st = STONE(), gold = GOLD();
  const throne = faceted(3.4, 1.6, 3.2, 77 + sx); throne.position.y = 0.8; g.add(throne);
  const back = faceted(3.0, 4.2, 0.7, 79 + sx); back.position.set(0, 3.0, -1.2); g.add(back);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.25, 2.4, 7), st); body.position.set(0, 2.8, 0); g.add(body);
  const lap = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.7), st); lap.position.set(0, 1.95, 0.5); g.add(lap);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), st); head.position.set(0, 4.5, 0.1); g.add(head);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.55, 5), gold); crown.position.set(0, 5.1, 0.1); g.add(crown);
  for (const ax of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 1.6, 6), st); arm.position.set(ax * 0.95, 2.6, 0.55); arm.rotation.x = 1.0; g.add(arm); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.position.set(x, y, z); g.rotation.y = -sx * 0.25; return g;
}
function bonsai(x, y, z, k = 1) {
  const g = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xdcae42, roughness: 0.9, flatShading: true });
  const t = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * k, 0.2 * k, 2 * k, 6), mat('bark', textures().bark)); t.position.y = k; t.rotation.z = 0.12; g.add(t);
  for (const [dx, dy, r] of [[0, 2.2, 1.3], [-0.9, 1.8, 0.9], [1, 1.7, 0.95]]) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(r * k, 0), gold); c.scale.y = 0.55; c.position.set(dx * k, dy * k, 0); c.castShadow = true; g.add(c); }
  g.position.set(x, y, z); return g;
}
function banners(map) {
  const grp = new THREE.Group(), tx = bannerTex(), face = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8, side: THREE.DoubleSide }), id = i => map.solids.find(s => s.id === i);
  // [parapet id, x positions, side]: banners hang down the terrace wall on the arena side, from the parapet's top
  const rows = [['p-north-s1', [-13, -8], 1], ['p-north-s2', [8, 13], 1], ['p-still-s1', [-38, -33, -28], 1], ['p-trav-s1', [19, 25], 1], ['p-S2-s', [-12, -8], 1], ['p-S3-s', [8, 12], 1]];
  for (const [pid, xs, side] of rows) {
    const s = id(pid); if (!s) continue; const isKerb = s.role === 'kerb', sy1 = s.y1 ?? s.top; const z = side > 0 ? s.z1 + 0.03 : s.z0 - 0.03, top = sy1 - (isKerb ? 0 : 0.3);
    for (const x of xs) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.3), face); m.position.set(x, top - 1.15, z); if (side < 0) m.rotation.y = Math.PI; m.userData.decor = true; grp.add(m); }
    // stone lanterns on the parapet's top (on its coping), one between each pair of banners
    for (let i = 0; i < xs.length && !isKerb; i++) { const x = xs[i] + (i + 1 < xs.length ? (xs[i + 1] - xs[i]) / 2 : 2.5), zc = (s.z0 + s.z1) / 2; if (x < s.x0 + 0.4 || x > s.x1 - 0.4) continue;
      const L = bigLantern(x, sy1 + 0.22, zc, 1.1); L.userData.decor = true; grp.add(L); } // round 6 (gap 4): chunky lanterns, knee to waist high
  }
  return grp;
}
function pavilion(x, z, rot) {
  const g = new THREE.Group(), t = textures(), base = 3.2;
  const plat = faceted(12, base, 9, Math.abs(x) + 2); plat.position.y = base / 2 - 0.2; g.add(plat);
  const post = STONE(); for (const [px, pz] of [[-4.5, -3.2], [4.5, -3.2], [-4.5, 3.2], [4.5, 3.2]]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4, 0.9), post); c.position.set(px, base + 1.8, pz); c.castShadow = true; g.add(c); }
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1, 1, 4, 1), mat('roof5', null, { color: 0xa39bb0, flatShading: true, side: THREE.DoubleSide })); roof.scale.set(7.4, 2.2, 5.8); roof.rotation.y = Math.PI / 4; roof.position.set(0, base + 4.0 + 1.5, 0); roof.castShadow = true; g.add(roof);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), GOLD()); ridge.position.set(0, base + 5.8, 0); g.add(ridge);
  const win = new THREE.MeshStandardMaterial({ color: 0xffe9b0, emissive: 0xffa43c, emissiveIntensity: 1.5, side: THREE.DoubleSide });
  for (const [wx, wz, wr] of [[0, -3.2, 0], [-4.5, 0, Math.PI / 2], [4.5, 0, Math.PI / 2]]) for (const k of [-1, 1]) { // lit lattice windows between the posts, back and sides
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.2), win); w.position.set(wx + (wr ? 0 : k * 2.1), base + 1.9, wz + (wr ? k * 2.1 : 0)); w.rotation.y = wr; g.add(w); }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffa43c, emissiveIntensity: 1.3 })); lamp.position.set(0, base + 2.2, 0); g.add(lamp);
  g.position.set(x, 0, z); g.rotation.y = rot; return g;
}
function waterfalls() {
  const grp = new THREE.Group(), c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d'), R = rng(12);
  g.fillStyle = '#9fd0e6'; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + R() * 0.5})`; g.fillRect(R() * 64, R() * 256, 1 + R() * 3, 10 + R() * 40); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.9 });
  for (const [x, z, w, ry] of [[72.6, -18, 6, Math.PI / 2], [-72.6, 12, 5, -Math.PI / 2], [-30, -56.6, 7, Math.PI]]) { // sheets pouring over the island's cliff to the cloud sea
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, 44), m); f.position.set(x, -22, z); f.rotation.y = ry; grp.add(f);
    const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.8, fog: false })); mist.scale.set(w * 3.5, 9, 1); mist.position.set(x, -22, z); grp.add(mist);
  }
  const tick = () => { t.offset.y -= 0.012; requestAnimationFrame(tick); }; tick(); return grp;
}
function layer3(map, groundAt) {
  const grp = new THREE.Group();
  grp.add(gateBackdrop(), banners(map), waterfalls(), pavilion(-60, -14, Math.PI / 2), pavilion(60, -12, -Math.PI / 2));
  // gold inlay: two rings round the arena and the compass lines of the Temple's floor, flat on the ground
  for (const r of [13.1, 13.6]) { const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.12, 96), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.7, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 })); ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.012, -2); grp.add(ring); }
  for (const [x, z] of [[-52, -30], [-50, 30], [52, 28], [50, -34], [-20, 46], [20, 46]]) grp.add(bonsai(x, 0, z, 1.6));
  return grp;
}

// ---- fourth layer: the gaps the third round's score left open. Gold nosing on every stair tread, waterfalls in view behind the
// gate, and practitioners at stance on the arena floor. Nothing here is solid; the map and the walk are unchanged.
function stairTrim(map) {
  const treads = map.solids.filter(s => s.role === 'stair'), by = {}; for (const t of treads) (by[t.stair] = by[t.stair] || []).push(t);
  // round 9: a matte gold, since GOLD()'s metalness has no environment to reflect and read as dark brown bars across 1E.1A's foreground stair
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat('nosing', null, { color: 0xd9b866, metalness: 0.15, roughness: 0.55 }), treads.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(); let n = 0;
  for (const list of Object.values(by)) {
    const a = list[0], b = list[1] || list[0], narrowZ = (a.z1 - a.z0) < (a.x1 - a.x0), cen = s => narrowZ ? (s.z0 + s.z1) / 2 : (s.x0 + s.x1) / 2, d = Math.sign(cen(b) - cen(a)) || 1;
    for (const t of list) { // the nosing sits on the tread's low edge, the one facing the foot of the stair
      const top = t.top + 0.02;
      if (narrowZ) { ps.set((t.x0 + t.x1) / 2, top, d > 0 ? t.z0 + 0.03 : t.z1 - 0.03); sc.set(t.x1 - t.x0, 0.025, 0.05); } else { ps.set(d > 0 ? t.x0 + 0.03 : t.x1 - 0.03, top, (t.z0 + t.z1) / 2); sc.set(0.05, 0.025, t.z1 - t.z0); }
      m4.compose(ps, q, sc); inst.setMatrixAt(n++, m4);
    }
  }
  inst.count = n; inst.instanceMatrix.needsUpdate = true; return inst;
}
function fallsBehindGate() { // round 6 (gaps-round6.md 5): stacked cliff pillars either side of the gate, a stone aqueduct arching from
  // each cliff toward the gate platform, and a sheet of water pouring from each aqueduct's end, as 1E.1A frames its gate
  const grp = new THREE.Group(), c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d'), R = rng(31);
  g.fillStyle = '#b8e0f0'; g.fillRect(0, 0, 64, 256); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.5})`; g.fillRect(R() * 64, R() * 256, 1 + R() * 3, 10 + R() * 40); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 2); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.92 }), tx = textures(), cut = mat('aq6', tx.limestone, { color: 0xe4dce2 });
  const arches = (n, span, h, pier) => { // a wall pierced by n round-headed openings, extruded into a deck
    const w = n * span + pier, sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.lineTo(-w / 2, 0);
    const r = (span - pier) / 2; for (let i = 0; i < n; i++) { const cx = -w / 2 + pier + r + i * span, hp = new THREE.Path(); hp.moveTo(cx - r, 0); hp.lineTo(cx - r, h - r - 1.6); hp.absarc(cx, h - r - 1.6, r, Math.PI, 0, true); hp.lineTo(cx + r, 0); hp.lineTo(cx - r, 0); sh.holes.push(hp); }
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 3, bevelEnabled: false }); geo.translate(0, 0, -1.5); return geo; };
  for (const sx of [-1, 1]) {
    // the cliff: stacked faceted pillars, each a little narrower and set back, with gold trees on the ledges
    const stack = [[16, 24, 14, 0, 12, 0], [13, 18, 12, -1.5, 33, -1], [10, 13, 10, 1, 48.5, -2], [7, 8, 7, -0.5, 59, -2.5]]; // tall enough to rise over the gate's pillars from the entrance
    stack.forEach(([w, h, d, ox, y, oz], i) => { const b = faceted(w, h, d, 90 + sx * 7 + i); b.position.set(sx * (26 + ox), y, -84 + oz); grp.add(b);
      grp.add(bonsai(sx * (26 + ox) - sx * (w / 2 - 1.5), y + h / 2, -84 + oz + d / 2 - 1.5, 1.6 + 0.4 * (i % 2))); });
    const pier = faceted(6, 40, 7, 95 + sx); pier.position.set(sx * 42, 14, -74); grp.add(pier);
    // the aqueduct: three arches on the cliff's shoulder reaching in over the gate, a deck with a gold line
    const aq = new THREE.Mesh(arches(3, 6, 12, 1.4), cut); aq.position.set(sx * 13, 41, -82); aq.castShadow = aq.receiveShadow = true; grp.add(aq);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.8, 3.6), cut); deck.position.set(sx * 13, 53.4, -82); deck.castShadow = true; grp.add(deck);
    const band = new THREE.Mesh(new THREE.BoxGeometry(20.9, 0.14, 3.7), GOLD()); band.position.set(sx * 13, 52.95, -82); grp.add(band);
    const leg = faceted(4, 41, 4, 97 + sx); leg.position.set(sx * 11, 20.5, -82); grp.add(leg);
    // the falls: one sheet down the cliff face, one from the aqueduct's outer end
    const f = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 60), m); f.position.set(sx * 26, 30, -76.8); grp.add(f);
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 52), m); f2.position.set(sx * 20, 24, -80.2); grp.add(f2);
    for (const [x, sc] of [[sx * 26, 26], [sx * 20, 14]]) { const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudPuff(), transparent: true, opacity: 0.85, fog: false })); mist.scale.set(sc, sc * 0.35, 1); mist.position.set(x, -4, -78); grp.add(mist); }
  }
  grp.position.y = NT - 6; // map 1.4.0: the cliffs and aqueducts drop with the gate, so they frame it as they did at L6
  const tick = () => { t.offset.y -= 0.012; requestAnimationFrame(tick); }; tick(); return grp;
}
function practitioners() { // eight robed figures at stance round the arena's gold ring, facing the centre, each with a raised forearm
  const grp = new THREE.Group(), cols = [0xd9d0cc, 0xcfc6c8, 0xe0d8d2, 0xd4ccd0], skin = new THREE.MeshStandardMaterial({ color: 0xd6cdc8, roughness: 0.8 }); // round 5: pale stone, as the references
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2, r = 9.4, f = new THREE.Group(), robe = new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.2, 8), robe); body.position.y = 0.6; const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 8), GOLD()); sash.position.y = 0.95;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.5, 8), robe); torso.position.y = 1.3; const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), skin); head.position.y = 1.7;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.6, 6), robe); arm.position.set(0.32, 1.35, 0.12); arm.rotation.set(-1.0, 0, -0.4);
    f.add(body, sash, torso, head, arm); f.traverse(o => { if (o.isMesh) o.castShadow = true; });
    f.position.set(Math.sin(a) * r, 0.18, -2 + Math.cos(a) * r); f.rotation.y = a + Math.PI; grp.add(f);
  }
  return grp;
}

// ---- fifth layer (round 5, after his 40% on round 4): a coping course with a gold strip on every parapet and wall, so the
// retaining walls read as cut stone with gold edging (gaps-round5.md, gap 5). Decor only; collision still reads the map.
const GATE_HIDDEN = /^gate-(cheek|jamb|fin|altar)-/; // map 1.3.0 collision that gateBackdrop() draws
function coping(map) {
  const grp = new THREE.Group(), st = mat('cope', textures().limestone, { color: 0xf4eef2 }), gold = GOLD();
  for (const s of map.solids.filter(q => (q.role === 'parapet' || q.role === 'wall') && !GATE_HIDDEN.test(q.id))) { // the gate's hidden collision boxes get no cap (a 35 m jamb left gold slabs in the sky)
    const w = s.x1 - s.x0, d = s.z1 - s.z0, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.22, d + 0.24), st); cap.position.set(cx, s.y1 + 0.11, cz); cap.castShadow = cap.receiveShadow = true; grp.add(cap); // not decor: it caps its own parapet, and the check would read it as hiding that parapet
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.07, d + 0.08), gold); band.position.set(cx, s.y1 - 0.06, cz); grp.add(band);
  }
  for (const s of map.solids.filter(q => q.role === 'terrace')) { // a gold line along each terrace wall's top edge
    const w = s.x1 - s.x0, d = s.z1 - s.z0, band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.08, d + 0.06), gold); band.position.set((s.x0 + s.x1) / 2, s.top - 0.12, (s.z0 + s.z1) / 2); grp.add(band);
  }
  return grp;
}

// round 5: gold inlay on the floor as 1E.1A draws it: a path line from the entrance to the arena, a compass star at the arena
// centre, and diamond lozenges either side of the path. Flat on the ground, nothing to walk into.
function inlay() {
  const grp = new THREE.Group(), g = new THREE.MeshStandardMaterial({ color: 0xc9a050, metalness: 0.3, roughness: 0.5, emissive: 0x6a4a14, emissiveIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  const flat = (geo, x, z, ry = 0, y = 0.008, mm = g) => { const m = new THREE.Mesh(geo, mm); m.rotation.set(-Math.PI / 2, 0, ry); m.position.set(x, y, z); m.receiveShadow = true; grp.add(m); };
  for (const dx of [-1.6, 1.6]) flat(new THREE.PlaneGeometry(0.14, 15), dx, 18.5); // two lines from the spawn to the arena's edge
  const star = s => { const sh = new THREE.Shape(); for (let i = 0; i < 8; i++) { const r = i % 2 ? s * 0.28 : s, a = i * Math.PI / 4; sh[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); } return new THREE.ShapeGeometry(sh); };
  flat(star(5.5), 0, -2, Math.PI / 4, 0.18); // round 6 (gap 6): a large compass star on the arena disc's top, as 1E.1A draws it
  flat(star(5.1), 0, -2, Math.PI / 4, 0.2, new THREE.MeshStandardMaterial({ color: 0xd2ccd8, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -4 })); // stone fill: 1E.1A's star is stone edged in gold
  const dia = (o, i) => { const sh = new THREE.Shape(); sh.moveTo(0, o); sh.lineTo(o, 0); sh.lineTo(0, -o); sh.lineTo(-o, 0); sh.lineTo(0, o); const h = new THREE.Path(); h.moveTo(0, i); h.lineTo(i, 0); h.lineTo(0, -i); h.lineTo(-i, 0); h.lineTo(0, i); sh.holes.push(h); return new THREE.ShapeGeometry(sh); };
  flat(dia(3.6, 3.3), 0, -2, 0, 0.21); // the inner diamond round the star's heart
  const loz = () => { const sh = new THREE.Shape(); sh.moveTo(0, 1.4); sh.lineTo(0.7, 0); sh.lineTo(0, -1.4); sh.lineTo(-0.7, 0); sh.lineTo(0, 1.4); const h = new THREE.Path(); h.moveTo(0, 1.1); h.lineTo(0.5, 0); h.lineTo(0, -1.1); h.lineTo(-0.5, 0); h.lineTo(0, 1.1); sh.holes.push(h); return new THREE.ShapeGeometry(sh); };
  for (const z of [22, 16]) for (const dx of [-5, 5]) flat(loz(), dx, z);
  for (const dx of [-9, 9]) flat(new THREE.PlaneGeometry(0.14, 12), dx, 20); // the forecourt's side lines
  return grp;
}

// round 6 loop: the terrace walls as 1E.1A cuts them: big chamfered blocks standing proud of the wall face, in offset courses,
// each a slightly different grey. They hug their own wall (not decor), so the camera check reads them as that wall.
function ashlar(map) {
  const R = rng(61), sh = new THREE.Shape(), W0 = 1, H0 = 1; sh.moveTo(-0.5, -0.5); sh.lineTo(0.5, -0.5); sh.lineTo(0.5, 0.5); sh.lineTo(-0.5, 0.5); sh.lineTo(-0.5, -0.5);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.1, bevelSegments: 1 });
  const mt = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true }), faces = [], id = i => map.solids.find(q => q.id === i);
  const add = (s, axis, at, a0, a1, y0, y1, out) => s && faces.push({ axis, at, a0, a1, y0, y1, out });
  const st = id('T-still'), nw = id('T-north-w'), ne = id('T-north-e'), nc = id('T-north-c'), tr = id('T-trav'), su = id('T-summit');
  add(st, 'z', st.z1, st.x0, st.x1, 0, st.top, 1); add(st, 'x', st.x1, nw.z1, st.z1, 0, st.top, 1);
  add(nw, 'z', nw.z1, nw.x0, nw.x1 - 0.3, 0, nw.top, 1); add(ne, 'z', ne.z1, ne.x0 + 0.3, ne.x1, 0, ne.top, 1); // map 1.2.0: the wings either side of the gate stair
  add(tr, 'z', tr.z1, tr.x0, tr.x1, 0, tr.top, 1); add(tr, 'x', tr.x0, nw.z1, tr.z1, 0, tr.top, -1);
  // map 1.4.0: stillness and traversal stand 17 risers over the lowered north terrace; their walls above it get the same courses
  const l6 = id('L6x'); add(st, 'x', st.x1, st.z0, nw.z1, nw.top, st.top, 1); add(tr, 'x', tr.x0, tr.z0, nw.z1, nw.top, tr.top, -1); add(l6, 'x', l6.x0, l6.z0, l6.z1, nw.top, l6.top, -1);
  add(su, 'z', su.z1, su.x0, su.x1, tr.top, su.top, 1); add(su, 'x', su.x0, su.z0, su.z1, tr.top, su.top, -1);
  const list = [];
  for (const f of faces) { const rows = Math.round((f.y1 - f.y0) / 1.25), rh = (f.y1 - f.y0) / rows;
    for (let r = 0; r < rows; r++) { let a = f.a0 - (r % 2) * 1.1; while (a < f.a1) { const w = 1.8 + R() * 1.6, b0 = Math.max(a, f.a0), b1 = Math.min(a + w, f.a1); if (b1 - b0 > 0.4) list.push([f, (b0 + b1) / 2, b1 - b0, f.y0 + rh * (r + 0.5), rh]); a += w; } } }
  const inst = new THREE.InstancedMesh(geo, mt, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  list.forEach(([f, a, w, y, h], i) => { const ry = f.axis === 'z' ? (f.out > 0 ? 0 : Math.PI) : (f.out > 0 ? Math.PI / 2 : -Math.PI / 2);
    const pos = f.axis === 'z' ? new THREE.Vector3(a, y, f.at + f.out * 0.02) : new THREE.Vector3(f.at + f.out * 0.02, y, a);
    q.setFromAxisAngle(up, ry); m4.compose(pos, q, new THREE.Vector3(w - 0.22, h - 0.2, 1)); inst.setMatrixAt(i, m4);
    const k = 0.86 + R() * 0.12; c.setRGB(0.80 * k, 0.79 * k, 0.84 * k); inst.setColorAt(i, c); });
  inst.castShadow = inst.receiveShadow = true; inst.instanceMatrix.needsUpdate = true; return inst;
}

// ---- entry point: the page calls this after buildGreybox ---------------------------------------------------------------
export function dress(map, groundAt, grey, scene, lights) {
  reskin(grey);
  // map 1.3.0: the gate's cheeks, jambs, fins and altar are collision for the portal gateBackdrop() draws; their plain boxes stood
  // over the portal ring (the jambs are 35 m tall), so the greybox copies hide and the map keeps them as solids for the walk
  for (const o of grey.children) if (GATE_HIDDEN.test(o.userData.solid?.id || '')) o.visible = false;
  const root = new THREE.Group(); root.name = 'dress';
  root.add(ground(map, grey), hills(map), scatter(map), accents(map, groundAt), accents2(map, groundAt), layer3(map, groundAt), stairTrim(map), fallsBehindGate(), coping(map), inlay(), ashlar(map)); scene.add(root); // round 5: practitioners() gave way to stone Tripo figures (page.js makeStatues)
  sky(scene);
  // evening-gold light: a lower, warmer sun and a cooler sky fill
  // round 5: a low warm sun from the west raking across the floor, a lavender sky fill, filmic tone mapping (gaps-round5.md, gap 1)
  // round 6: the reference's stone reads cool grey-lavender in the light and warm only at its sunlit edges, so the sun is paler and the bounce cooler
  lights.hemi.color.set(0xb4c0ea); lights.hemi.groundColor.set(0xa4a2b6); lights.hemi.intensity = 0.9; lights.ambient.intensity = 0.15;
  lights.sun.color.set(0xffe4c8); lights.sun.intensity = 3.2; lights.sun.position.set(-55, 30, 30);
  if (lights.renderer) { lights.renderer.toneMapping = THREE.ACESFilmicToneMapping; lights.renderer.toneMappingExposure = 1.0; }
  // the greybox's own marks go away: anchor rings and zone outlines (?marks=1 brings them back). The anchors themselves stay in map.json.
  const marks = new URLSearchParams(location.search).get('marks');
  if (!marks) for (const o of grey.children) if (o.userData.anchor || o.isLine) o.visible = false;
  return root;
}
