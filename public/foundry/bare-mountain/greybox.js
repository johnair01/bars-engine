// Bare Mountain Proving Grounds greybox: code-native geometry generated from map.json and nothing else.
// One mesh per solid (slab, disc, ramp, blocker), a ring per anchor, an outline and a label per zone, a 1 m grid on the
// ground. Colour says level and role, never material: this is the map made solid, not the finished scene (Map Before Scene).
import * as THREE from 'three';

const LEVEL = [[3, 0xd8ccb2], [9, 0xb9c6a6], [Infinity, 0xa9b6c8]]; // L0 sand, L6 sage, L12 slate, picked by the top height
const ROLE = { parapet: 0x6e5c4a, wall: 0x7a6a5a, gate_post: 0x8a3a30, lantern: 0xe2b23e, tree_trunk: 0x5a4030, obstacle: 0xd08a3a, ramp: 0xcdb487, plinth: 0xefe6d2, arena_floor: 0xe4d6b8 };
const ANCHOR = { spawn: 0xa3322a, orient: 0xa3322a, display: 0x2f6f6a, inspect: 0x2f6f6a, lane_start: 0x2b6fb0, lane_end: 0x2b6fb0, practice: 0x8a4fb0, partner: 0x8a4fb0, sit: 0x3f8f5a, vista: 0xe2b23e, test: 0xd08a3a, rest: 0x2b6fb0 };
const levelColour = top => LEVEL.find(([lim]) => top < lim)[1];
const mats = new Map();
const mat = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0, ...o })); return mats.get(k); };

function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#d8ccb2'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(70,55,40,.22)'; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function label(text, size = 1) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), fs = 64; g.font = `700 ${fs}px system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 40; c.width = w; c.height = fs + 30;
  g.font = `700 ${fs}px system-ui, sans-serif`; g.fillStyle = 'rgba(243,234,214,.9)'; g.beginPath(); g.roundRect(0, 0, w, fs + 30, 24); g.fill();
  g.fillStyle = '#2b2118'; g.textBaseline = 'middle'; g.fillText(text, 20, (fs + 30) / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, sizeAttenuation: false }));
  s.scale.set(size * w / (fs + 30), size, 1); s.renderOrder = 10; s.userData.text = text; return s;
}

// a wedge: a box whose top rises from ya to yb along axis
function rampGeometry(s) {
  const w = s.x1 - s.x0, d = s.z1 - s.z0, g = new THREE.BoxGeometry(w, 1, d), p = g.attributes.position;
  const h = (x, z) => { const t = { '+x': (x - s.x0) / w, '-x': (s.x1 - x) / w, '+z': (z - s.z0) / d, '-z': (s.z1 - z) / d }[s.axis]; return s.ya + (s.yb - s.ya) * t; };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + (s.x0 + s.x1) / 2, z = p.getZ(i) + (s.z0 + s.z1) / 2;
    p.setY(i, p.getY(i) > 0 ? h(x, z) : s.y0);
    p.setX(i, x); p.setZ(i, z);
  }
  g.computeVertexNormals(); return g;
}

export function buildGreybox(map, groundAt) {
  const root = new THREE.Group(); root.name = 'greybox';
  const labels = [];
  // the ground: a plane with a 1 m grid, so every distance on screen can be counted
  const B = map.bounds, gw = B.x1 - B.x0, gd = B.z1 - B.z0, tex = gridTexture(); tex.repeat.set(gw, gd);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set((B.x0 + B.x1) / 2, 0, (B.z0 + B.z1) / 2); ground.receiveShadow = true; root.add(ground);
  let treadN = 0;
  for (const s of map.solids) {
    if (s.id === 'ground') continue;
    let m;
    if (s.kind === 'disc') {
      m = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r, Math.max(0.02, s.top - s.y0), 48), mat(ROLE[s.role] ?? levelColour(s.top)));
      m.position.set(s.x, (s.y0 + s.top) / 2, s.z);
    } else if (s.kind === 'ramp') {
      m = new THREE.Mesh(rampGeometry(s), mat(ROLE.ramp));
    } else {
      const top = s.kind === 'blocker' ? s.y1 : s.top, h = Math.max(0.02, top - s.y0);
      let c = ROLE[s.role] ?? levelColour(top); // a blocker has y1, not top (map 1.3.0 gate-altar has no ROLE colour)
      if (s.role === 'stair') { c = 0xdcd0b6; treadN++; } // one colour: alternating treads striped the flight's side wall
      const inset = s.role === 'floor' || s.role === 'terrace' ? 0 : 0.012; // drawn 12 mm inside its map footprint, so no face is coplanar with a terrace face; collision still reads the map
      m = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 - 2 * inset, h - inset, s.z1 - s.z0 - 2 * inset), mat(c));
      m.position.set((s.x0 + s.x1) / 2, s.y0 + inset + (h - inset) / 2, (s.z0 + s.z1) / 2);
    }
    m.castShadow = m.receiveShadow = true; m.name = s.id; m.userData.solid = s; root.add(m);
  }
  // zones: a thin outline at the zone's level, and its name over the middle
  const lvl = Object.fromEntries(map.levels.map(l => [l.id, l.y]));
  for (const z of map.zones) {
    const [x0, z0, x1, z1] = z.bounds, y = (lvl[z.level] ?? 0) + 0.03;
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]].map(([x, q]) => new THREE.Vector3(x, y, q));
    root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2b2118, transparent: true, opacity: 0.45 })));
    const l = label(z.name, 0.045); l.position.set((x0 + x1) / 2, y + 3.2, (z0 + z1) / 2); root.add(l); labels.push(l);
  }
  // anchors: a ring of the anchor's radius and a pointer along its facing (0 north = -z, 90 east = +x)
  for (const a of map.anchors) {
    const c = ANCHOR[a.kind] ?? 0x2b2118, y = groundAt(a.x, a.z) + 0.03, g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.1, a.radius_m - 0.12), a.radius_m, 40), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; g.add(ring);
    const f = a.facing_deg * Math.PI / 180, tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 12), new THREE.MeshBasicMaterial({ color: c }));
    tip.rotation.set(-Math.PI / 2, 0, 0); const holder = new THREE.Group(); holder.add(tip); tip.position.z = -(a.radius_m + 0.25); holder.rotation.y = -f; g.add(holder);
    g.position.set(a.x, y, a.z); g.name = a.id; g.userData.anchor = a; root.add(g);
  }
  return { root, labels };
}
