// Foundry Proving Grounds: a code-generated test environment (Experiment 003, Priority 2). Simple geometry, the Heaven
// sect's restrained palette. It makes no art: five areas to test a character in, and one function, groundAt, that the
// walker (and any later environment adapter) asks for the floor height. Nothing here loads a file.
import * as THREE from 'three';

const PAL = { ground: '#d8ccb0', lane: '#e9dfc6', ink: '#2b2118', red: '#a3322a', teal: '#2f6f6a', stone: '#8d8573', sand: '#e7d9b5', dark: '#6f685a', wood: '#7a5a3a' };
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0, ...o });

function label(text, x, y, z, scale = 1) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = 'rgba(243,234,214,.92)'; g.beginPath(); g.roundRect(4, 8, 504, 80, 24); g.fill();
  g.fillStyle = PAL.ink; g.font = '600 38px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false, toneMapped: false })); s.scale.set(3.2 * scale, 0.6 * scale, 1); s.position.set(x, y, z); return s;
}

export const AREAS = {
  compare: { name: 'Comparison', x: -14, z: -2 },
  lane: { name: 'Locomotion lane', x: 6, z: 9 },
  ring: { name: 'Martial ring', x: 14, z: -8 },
  still: { name: 'Stillness', x: 0, z: -14 },
  steps: { name: 'Stairs, slopes, obstacles', x: -10, z: 8 },
};
export const SPAWN = { x: 0, z: 2 };
export const BOUNDS = { x: 28, z: 24 };

export function buildGrounds(scene) {
  const root = new THREE.Group(); root.name = 'foundry-proving-grounds'; scene.add(root);
  const surfaces = []; // {kind:'box'|'disc'|'ramp', ...}: the floor under the feet
  const add = (m, x, y, z, parent = root) => { m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const box = (w, h, d, c, x, z, base = 0, top = true) => { const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)), x, base + h / 2, z); if (top) surfaces.push({ kind: 'box', x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: base + h }); return m; };

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(BOUNDS.x * 2 + 6, BOUNDS.z * 2 + 6), mat(PAL.ground)); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  const grid = new THREE.GridHelper(BOUNDS.x * 2, BOUNDS.x, '#bfb294', '#cdc1a3'); grid.position.y = 0.003; root.add(grid); // a 2 m grid: every character is judged against the same ground

  // 1. Comparison: three plinths on a ring, each facing the viewer at +z
  const C = AREAS.compare; const cr = new THREE.Mesh(new THREE.RingGeometry(4.1, 4.3, 64), mat(PAL.red)); cr.rotation.x = -Math.PI / 2; add(cr, C.x, 0.01, C.z).castShadow = false;
  const plinths = [-2.4, 0, 2.4].map(dx => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.08, 40), mat(PAL.stone)); add(p, C.x + dx, 0.04, C.z); return { x: C.x + dx, z: C.z }; });
  root.add(label('1  Comparison', C.x, 3.3, C.z - 1.2));

  // 2. Locomotion lane: 24 m flat strip, a tick every 2 m
  const L = AREAS.lane; const lane = new THREE.Mesh(new THREE.PlaneGeometry(24, 3.4), mat(PAL.lane)); lane.rotation.x = -Math.PI / 2; lane.receiveShadow = true; root.add(lane); lane.position.set(L.x, 0.006, L.z);
  for (let i = 0; i <= 12; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.01, i % 5 === 0 ? 3.4 : 0.9), mat(i % 5 === 0 ? PAL.red : PAL.ink)); t.position.set(L.x - 12 + i * 2, 0.012, L.z + (i % 5 === 0 ? 0 : 1.25)); root.add(t); }
  root.add(label('2  Locomotion lane · 24 m', L.x - 8, 1.1, L.z - 2.2, 0.8));

  // 3. Martial ring: a low sand disc with four posts
  const R = AREAS.ring; const disc = add(new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.12, 56), mat(PAL.sand)), R.x, 0.06, R.z); surfaces.push({ kind: 'disc', x: R.x, z: R.z, r: 4.2, top: 0.12 });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.3, 12), mat(PAL.red)), R.x + Math.cos(a) * 4.1, 0.77, R.z + Math.sin(a) * 4.1); }
  const rope = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.03, 8, 64), mat(PAL.ink)); rope.rotation.x = Math.PI / 2; add(rope, R.x, 1.0, R.z).castShadow = false;
  root.add(label('3  Martial ring', R.x, 2.4, R.z - 4.6));

  // 4. Stillness: a dark stone disc, three standing stones, a low lantern
  const S = AREAS.still; add(new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.5, 0.06, 48), mat(PAL.dark)), S.x, 0.03, S.z);
  [[-2.2, 0.8, 1.1], [2.0, -0.6, 0.8], [0.2, -2.4, 1.4]].forEach(([dx, dz, h]) => add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, h, 7), mat(PAL.stone)), S.x + dx, 0.06 + h / 2, S.z + dz));
  add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.5, 0.35), new THREE.MeshStandardMaterial({ color: '#f2d9a0', emissive: '#e9b45a', emissiveIntensity: 0.9 })), S.x + 0.2, 0.3, S.z + 2.1);
  root.add(label('4  Stillness', S.x, 2.0, S.z - 3.2));

  // 5. Stairs, a slope and obstacles
  const P = AREAS.steps; const sx = P.x - 4; // stairs rise along +x: six 0.18 m treads, then a landing, then a ramp down at 15 degrees
  for (let i = 0; i < 6; i++) box(0.5, 0.18 * (i + 1), 3, PAL.stone, sx + 0.25 + i * 0.5, P.z, 0);
  box(1.5, 1.08, 3, PAL.stone, sx + 3 + 0.75, P.z, 0);
  const rl = 4, rh = 1.08; const ramp = new THREE.Mesh(new THREE.BoxGeometry(rl, 0.1, 3), mat(PAL.sand)); // a tilted slab: its top edge meets the landing
  const ang = Math.atan2(rh, rl); ramp.rotation.z = -ang; add(ramp, sx + 4.5 + rl / 2, rh / 2 - 0.05, P.z); surfaces.push({ kind: 'ramp', x0: sx + 4.5, x1: sx + 4.5 + rl, z0: P.z - 1.5, z1: P.z + 1.5, y0: rh, y1: 0 });
  box(0.7, 0.9, 0.7, PAL.wood, P.x - 1, P.z + 5);      // a pillar: blocks
  box(1.6, 0.5, 0.6, PAL.wood, P.x + 2.4, P.z + 4.4);  // a low wall: blocks (above a 0.35 m step)
  box(1.2, 0.25, 1.2, PAL.wood, P.x + 0.6, P.z + 6.4); // a kerb: can be stepped up
  root.add(label('5  Stairs · slope · obstacles', P.x + 1, 2.6, P.z - 2.4));

  // light: the sun that casts the shadows, a hemisphere for the rest
  scene.add(new THREE.HemisphereLight('#f4ecd8', '#6b5d48', 1.0));
  const sun = new THREE.DirectionalLight('#ffe2b8', 2.2); sun.position.set(14, 22, 12); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, near: 1, far: 80 }); sun.shadow.bias = -0.0005; scene.add(sun);

  function groundAt(x, z) {
    let y = 0;
    for (const s of surfaces) {
      if (s.kind === 'box' && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) y = Math.max(y, s.top);
      else if (s.kind === 'disc' && Math.hypot(x - s.x, z - s.z) <= s.r) y = Math.max(y, s.top);
      else if (s.kind === 'ramp' && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) y = Math.max(y, s.y0 + (s.y1 - s.y0) * (x - s.x0) / (s.x1 - s.x0));
    }
    return y;
  }
  return { root, groundAt, plinths, areas: AREAS, spawn: SPAWN, bounds: BOUNDS };
}
