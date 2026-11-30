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
function textures() {
  if (T.ready) return T; T.ready = true;
  T.limestone = blocks([226, 214, 188], '#9c8f78', 4, 11);
  T.slate = blocks([112, 120, 126], '#3c4247', 6, 23);
  T.flag = tex((g, S, R) => { g.fillStyle = '#7d725e'; g.fillRect(0, 0, S, S); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = (R() - 0.5) * 30; g.fillStyle = `rgb(${214 + v},${202 + v},${176 + v})`; g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); } speckle(g, 1200, 2, 0, 70, S, R); });
  T.plaster = tex((g, S, R) => { g.fillStyle = '#e9dfc8'; g.fillRect(0, 0, S, S); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(150,130,100,${0.03 + R() * 0.04})`; g.beginPath(); g.ellipse(R() * S, R() * S, 20 + R() * 40, 8 + R() * 18, R() * 3, 0, 7); g.fill(); } speckle(g, 1500, 1.5, 0, 40, S, R); });
  T.gravel = tex((g, S, R) => { g.fillStyle = '#b9ab8c'; g.fillRect(0, 0, S, S); for (let i = 0; i < 2600; i++) { const v = 170 + R() * 40; g.fillStyle = `rgb(${v},${v - 10},${v - 34})`; g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 2.5); } for (let i = 0; i < 22; i++) { g.strokeStyle = 'rgba(90,76,56,.12)'; g.lineWidth = 1; g.beginPath(); const y = R() * S; g.moveTo(0, y); g.bezierCurveTo(S * 0.3, y + 6, S * 0.7, y - 6, S, y); g.stroke(); } }, 256);
  T.moss = tex((g, S, R) => { g.fillStyle = '#5d7046'; g.fillRect(0, 0, S, S); for (let i = 0; i < 3200; i++) { const v = (R() - 0.5) * 60; g.fillStyle = `rgba(${90 + v},${120 + v},${70 + v * 0.6},.7)`; g.fillRect(R() * S, R() * S, 2 + R() * 3, 2 + R() * 3); } });
  T.timber = tex((g, S, R) => { g.fillStyle = '#6b4a30'; g.fillRect(0, 0, S, S); for (let i = 0; i < 90; i++) { const v = (R() - 0.5) * 40; g.strokeStyle = `rgba(${40 + v},${25 + v * 0.6},${15},.4)`; g.lineWidth = 1 + R() * 2; g.beginPath(); const x = R() * S; g.moveTo(x, 0); g.bezierCurveTo(x + 8, S * 0.3, x - 8, S * 0.7, x + 3, S); g.stroke(); } });
  T.lacquer = tex((g, S, R) => { g.fillStyle = '#a3322a'; g.fillRect(0, 0, S, S); speckle(g, 500, 2, 0, 30, S, R); }, 64);
  T.roof = tex((g, S, R) => { g.fillStyle = '#2f3a3d'; g.fillRect(0, 0, S, S); for (let i = 0; i < 8; i++) { g.fillStyle = `rgb(${52 + R() * 18},${64 + R() * 18},${68 + R() * 18})`; g.fillRect(i * 32 + 1, 0, 30, S); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * 32, 0, 2, S); } });
  T.arena = tex((g, S, R) => { // a circular cap: concentric rings and a cardinal cross, drawn on the disc's own 0..1 UVs
    g.fillStyle = '#e6d9ba'; g.fillRect(0, 0, S, S); const c = S / 2;
    for (const [r, w, col] of [[0.98, 6, '#8a7a5e'], [0.9, 2, '#b3a384'], [0.55, 3, '#b3a384'], [0.2, 4, '#8a7a5e']]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, c, r * c, 0, 7); g.stroke(); }
    g.strokeStyle = '#b3a384'; g.lineWidth = 2; g.beginPath(); g.moveTo(c, 6); g.lineTo(c, S - 6); g.moveTo(6, c); g.lineTo(S - 6, c); g.stroke(); speckle(g, 2000, 2, 0, 50, S, R);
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
    ramp: [mat('ramp', t.flag)], parapet: [mat('plaster', t.plaster)], wall: [mat('plaster', t.plaster)],
    obstacle: [mat('obst', t.plaster, { color: 0xe0a86a })], plinth: [mat('marble', t.marble)], arena_floor: [mat('arena', t.arena)],
    gate_post: [mat('lacquer', t.lacquer, { roughness: 0.5 })], lantern: [mat('lantern', t.slate)], tree_trunk: [mat('bark', t.bark)],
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
    const g = t.gravel.clone(); g.needsUpdate = true; g.repeat.set(gw / 3, gd / 3); old.material = new THREE.MeshStandardMaterial({ map: g, roughness: 1 });
  }
  const m = t.moss.clone(); m.needsUpdate = true; m.repeat.set(60, 60);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: m, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.04; outer.receiveShadow = true; return outer;
}
function sky(scene) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5f8fb8'); gr.addColorStop(0.55, '#b9d0dc'); gr.addColorStop(0.78, '#efe3c8'); gr.addColorStop(1, '#efe3c8'); g.fillStyle = gr; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; scene.fog = new THREE.Fog(0xe4dcc6, 70, 260);
}
function hills(map) {
  const R = rng(5), grp = new THREE.Group(), B = map.bounds, rockMat = new THREE.MeshStandardMaterial({ color: 0x7c8590, roughness: 1, flatShading: true });
  for (let i = 0; i < 26; i++) { // a ring of faceted hills well outside the grounds, taller to the north
    const a = (i / 26) * Math.PI * 2 + R() * 0.2, dist = 120 + R() * 50, h = 28 + R() * 40 * (0.5 + 0.5 * Math.max(0, -Math.cos(a))), w = 30 + R() * 30;
    const g = new THREE.ConeGeometry(w, h, 7, 2); const p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) + (R() - 0.5) * 6), p.setZ(k, p.getZ(k) + (R() - 0.5) * 6); g.computeVertexNormals();
    const m = new THREE.Mesh(g, rockMat); m.position.set(Math.sin(a) * dist * 1.25, h / 2 - 2, Math.cos(a) * dist); m.castShadow = false; grp.add(m);
  }
  return grp;
}

// ---- scatter outside the map bounds only: pines and rocks, instanced -------------------------------------------------
function scatter(map) {
  const R = rng(9), B = map.bounds, grp = new THREE.Group(), N = 150, M0 = 3;
  const inside = (x, z, pad) => x > B.x0 - pad && x < B.x1 + pad && z > B.z0 - pad && z < B.z1 + pad;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3, 6), mat('bark', textures().bark), N);
  const cone = new THREE.InstancedMesh(new THREE.ConeGeometry(1.8, 6, 8), new THREE.MeshStandardMaterial({ color: 0x35553d, roughness: 1, flatShading: true }), N);
  const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x8f8a7c, roughness: 1, flatShading: true }), 90);
  const o = new THREE.Object3D(); let n = 0, r = 0;
  while (n < N) {
    const x = (R() - 0.5) * 220, z = (R() - 0.5) * 170; if (inside(x, z, 6)) continue; const s = 0.8 + R() * 1.1;
    o.position.set(x, 1.5 * s, z); o.scale.set(s, s, s); o.rotation.set(0, R() * 6, 0); o.updateMatrix(); trunk.setMatrixAt(n, o.matrix);
    o.position.set(x, 3 * s + 3 * s, z); o.updateMatrix(); cone.setMatrixAt(n, o.matrix); n++;
  }
  while (r < 90) {
    const x = (R() - 0.5) * 200, z = (R() - 0.5) * 150; if (inside(x, z, 3)) continue; const s = 0.4 + R() * 1.6;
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
    box(span - 2.2, 0.28, 0.5, mat('timber', t.timber), cx, top - 0.5, cz, true); // tie beam between the posts
    box(span + 1.4, 0.36, 0.9, mat('lacquer', t.lacquer, { roughness: 0.5 }), cx, top + 0.2, cz, true); // lintel
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1, 1, 4, 1), mat('roof', t.roof, { side: THREE.DoubleSide })); // a four-sided hip roof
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
    const cx = (tr.x0 + tr.x1) / 2, cz = (tr.z0 + tr.z1) / 2, pine = new THREE.MeshStandardMaterial({ color: 0x3a5b3f, roughness: 1, flatShading: true });
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(2.6 - i * 0.5, 2.2, 8), pine); c.position.set(cx, tr.y1 + 0.4 + i * 1.2, cz); c.castShadow = true; c.userData.decor = true; grp.add(c); }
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
  for (const s of map.solids.filter(q => q.role === 'terrace' || q.role === 'landing')) {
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

// ---- entry point: the page calls this after buildGreybox ---------------------------------------------------------------
export function dress(map, groundAt, grey, scene, lights) {
  reskin(grey);
  const root = new THREE.Group(); root.name = 'dress';
  root.add(ground(map, grey), hills(map), scatter(map), accents(map, groundAt), accents2(map, groundAt)); scene.add(root);
  sky(scene);
  // evening-gold light: a lower, warmer sun and a cooler sky fill
  lights.hemi.color.set(0xcfe0ee); lights.hemi.groundColor.set(0x8d7a5a); lights.hemi.intensity = 1.25; lights.ambient.intensity = 0.35;
  lights.sun.color.set(0xffe2b0); lights.sun.intensity = 2.6; lights.sun.position.set(-40, 48, 34);
  // the greybox's own marks go away: anchor rings and zone outlines (?marks=1 brings them back). The anchors themselves stay in map.json.
  const marks = new URLSearchParams(location.search).get('marks');
  if (!marks) for (const o of grey.children) if (o.userData.anchor || o.isLine) o.visible = false;
  return root;
}
