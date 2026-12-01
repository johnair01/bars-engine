// The First Hearth's builder: turns layout(params) into meshes. It reads hearth.js's layout and kit.js's hall() and adds only
// what layout() derived on top (stair treads, the reading sill's shelf, the lantern). Nothing here decides a rule.
import * as THREE from 'three';
import { materials, hall, box } from '/sect/heaven/kit.js';
import { layout, DOOR_YAW, BASE } from './hearth.js';

let MAT = null; export const mats = () => MAT || (MAT = materials());

/** One hall at a plot: a group in the hall's own frame, turned by its door's yaw. stage: plinth | frame | half | full. */
export function buildHall(plot, params, stage = 'full') {
  const M = mats(), L = layout(params), g = new THREE.Group();
  const H = hall(M, { ...L.hall, stage }); g.add(H);
  if (stage === 'full') {
    for (const t of L.stair) box(g, t.x1 - t.x0, t.y, t.z1 - t.z0, M.plinth, (t.x0 + t.x1) / 2, t.y / 2, (t.z0 + t.z1) / 2);
    const [sx, sy, sz] = L.spots.find(s => s.id === 'reading-sill').at;                       // the sill the plan derived: a shelf stands on it
    box(g, 0.9, 0.05, 0.42, M.wood, sx, sy - 0.04, sz);
    box(g, 0.06, 0.12, 0.34, M.wood, sx - 0.4, sy - 0.1, sz); box(g, 0.06, 0.12, 0.34, M.wood, sx + 0.4, sy - 0.1, sz);
  }
  g.position.set(plot.x, 0, plot.z); g.rotation.y = DOOR_YAW[params.door];
  g.userData = { plot: plot.id, params: { ...params } };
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
