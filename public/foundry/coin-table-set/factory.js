/* The coin table set factory (Nook Asset Decomposition 002, Decompose Creation on the second object set): the low table, the
   three bronze coins and the cushion of the Nook's coin table, recovered from public/between/coin-table.js at the source commit
   below and made callable on their own. Geometry, material colours and sizes are copied unchanged. What stayed with the Nook:
   where the table stands (placeFor), the seat distance, the hearth glow, the marks laid on the table, the toss animation, the
   hit-testing and every casting rule. Intrinsic frame: metres, origin on the floor under the centre of the object, y up.
   The table top is at TABLE.height; a coin lies with its middle at y = 0 of its own group, so a caller sets it at
   table.height + COIN_REST on the table. No DOM, no room, no state outside what the caller passes in. */
import * as THREE from "three";

export const RECIPE = Object.freeze({
  id: "coin-table-set",
  sourceCommit: "b77d6a9953872b420ef1e2b0287425aabf913b71",
  sourceFile: "public/between/coin-table.js",
  sourceLines: "112-127 coinMesh, 138-142 table top, legs, cushion (build)",
  table: { height: 0.32, radius: 0.34, topThickness: 0.06, topFlare: 0.03, topSegments: 28, legs: 3, legTop: 0.035, legBottom: 0.045, legSegments: 6, legPhase: 0.4, legRing: 0.65, wood: 0x7a5032, woodRoughness: 0.85, darkWood: 0x4f321e, darkWoodRoughness: 0.9 },
  coin: { radius: 0.06, hole: 0.016, depth: 0.007, bevel: 0.0015, segments: 28, bronze: 0xa8743a, roughness: 0.5, metalness: 0.3, emissive: 0x5a300c, emissiveIntensity: 0.3, headsColor: 0x5e3a18, headsRoughness: 0.6, headsMetalness: 0.2, ring: [0.028, 0.05, 24], ringY: 0.0062 },
  cushion: { radiusTop: 0.27, radiusBottom: 0.29, height: 0.14, segments: 20, color: 0x8a3a70, roughness: 0.95 },
});
export const COIN_REST = 0.005; // how far a coin's middle sits above the table top, as the Nook lays it

/* where the Nook lays the three coins on the table (offsets from the table centre, and each coin's yaw): the Nook's own placement */
export const NOOK_COIN_LAYOUT = Object.freeze([[-0.1, 0.05, 0.4], [0.06, 0.12, 1.1], [0.12, -0.06, 2.2]]);

export function woodMaterials() {
  const T = RECIPE.table;
  return { wood: new THREE.MeshStandardMaterial({ color: T.wood, roughness: T.woodRoughness }), darkWood: new THREE.MeshStandardMaterial({ color: T.darkWood, roughness: T.darkWoodRoughness }) };
}
export function coinMaterials() {
  const C = RECIPE.coin;
  return { bronze: new THREE.MeshStandardMaterial({ color: C.bronze, roughness: C.roughness, metalness: C.metalness, emissive: C.emissive, emissiveIntensity: C.emissiveIntensity }),
    heads: new THREE.MeshStandardMaterial({ color: C.headsColor, roughness: C.headsRoughness, metalness: C.headsMetalness }) };
}
export function coinGeometry() {
  const C = RECIPE.coin, s = new THREE.Shape(); s.absarc(0, 0, C.radius, 0, Math.PI * 2, false);
  const h = new THREE.Path(), q = C.hole; h.moveTo(-q, -q); h.lineTo(-q, q); h.lineTo(q, q); h.lineTo(q, -q); h.closePath(); s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: C.depth, bevelEnabled: true, bevelThickness: C.bevel, bevelSize: C.bevel, bevelSegments: 1, curveSegments: C.segments });
  g.rotateX(-Math.PI / 2); g.translate(0, -C.depth / 2, 0); return g;
}

/* one coin: a bronze ring-and-square-hole disc with a darker ring on the heads side. Pass geo and mats to share them between coins, as the Nook does. */
export function makeCoin(opts = {}) {
  const C = RECIPE.coin, geo = opts.geo || coinGeometry(), mats = opts.mats || coinMaterials();
  const g = new THREE.Group(), m = new THREE.Mesh(geo, mats.bronze); g.name = "Coin";
  const ring = new THREE.Mesh(new THREE.RingGeometry(...C.ring), mats.heads); ring.rotation.x = -Math.PI / 2; ring.position.y = C.ringY;
  g.add(m, ring); return g;
}

/* the low table: a flared round top on three legs; origin on the floor under the centre; userData.top is the top mesh */
export function makeLowTable(opts = {}) {
  const T = RECIPE.table, mats = opts.mats || woodMaterials(), g = new THREE.Group(); g.name = "LowTable";
  const top = new THREE.Mesh(new THREE.CylinderGeometry(T.radius, T.radius + T.topFlare, T.topThickness, T.topSegments), mats.wood); top.position.y = T.height - T.topThickness / 2; g.add(top);
  for (let k = 0; k < T.legs; k++) { const a = k / T.legs * Math.PI * 2 + T.legPhase, leg = new THREE.Mesh(new THREE.CylinderGeometry(T.legTop, T.legBottom, T.height - T.topThickness, T.legSegments), mats.darkWood);
    leg.position.set(Math.cos(a) * T.radius * T.legRing, (T.height - T.topThickness) / 2, Math.sin(a) * T.radius * T.legRing); g.add(leg); }
  g.userData.top = top; return g;
}

/* the seat cushion: a round plum cushion; origin on the floor under the centre */
export function makeCushion(opts = {}) {
  const C = RECIPE.cushion, g = new THREE.Group(); g.name = "Cushion";
  const m = new THREE.Mesh(new THREE.CylinderGeometry(C.radiusTop, C.radiusBottom, C.height, C.segments), opts.mat || new THREE.MeshStandardMaterial({ color: C.color, roughness: C.roughness }));
  m.position.y = C.height / 2; g.add(m); g.userData.body = m; return g;
}
