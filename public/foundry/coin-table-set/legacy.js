/* FROZEN COPY of the Nook's table, coins and cushion as they stood at b77d6a99 (public/between/coin-table.js lines 112-127 and 138-144), kept only so the harness can prove the factory draws the same things. Do not use in product code. */
import * as THREE from "three";
const TY = 0.32, TR = 0.34; const V = (x, y, z) => new THREE.Vector3(x, y, z);
export function legacySet(T, seat, seatYaw) {
  const group = new THREE.Group(), coins = [];
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5032, roughness: 0.85 }), darkWood = new THREE.MeshStandardMaterial({ color: 0x4f321e, roughness: 0.9 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0xa8743a, roughness: 0.5, metalness: 0.3, emissive: 0x5a300c, emissiveIntensity: 0.3 });
  const heads = new THREE.MeshStandardMaterial({ color: 0x5e3a18, roughness: 0.6, metalness: 0.2 });
  let coinGeo = null;
  function coinMesh() {
    if (!coinGeo) {
      const s = new THREE.Shape(); s.absarc(0, 0, 0.06, 0, Math.PI * 2, false);
      const h = new THREE.Path(), q = 0.016; h.moveTo(-q, -q); h.lineTo(-q, q); h.lineTo(q, q); h.lineTo(q, -q); h.closePath(); s.holes.push(h);
      coinGeo = new THREE.ExtrudeGeometry(s, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 28 });
      coinGeo.rotateX(-Math.PI / 2); coinGeo.translate(0, -0.0035, 0);
    }
    const g = new THREE.Group(), m = new THREE.Mesh(coinGeo, bronze);
    // the heads side carries a darker ring, so a coin that lands reads as heads (3) or tails (2) from the cushion
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.028, 0.05, 24), heads); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.0062;
    g.add(m, ring); return g;
  }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(TR, TR + 0.03, 0.06, 28), wood); top.position.copy(T).setY(TY - 0.03); group.add(top);
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.4, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, TY - 0.06, 6), darkWood); leg.position.set(T.x + Math.cos(a) * TR * 0.65, (TY - 0.06) / 2, T.z + Math.sin(a) * TR * 0.65); group.add(leg); }
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.14, 20), new THREE.MeshStandardMaterial({ color: 0x8a3a70, roughness: 0.95 }));
  cushion.position.copy(seat).setY(0.07); cushion.rotation.y = seatYaw; group.add(cushion);
  [[-0.1, 0.05, 0.4], [0.06, 0.12, 1.1], [0.12, -0.06, 2.2]].forEach(([dx, dz, ry]) => { const c = coinMesh(); c.position.copy(T).add(V(dx, TY + 0.005, dz)); c.rotation.y = ry; group.add(c); coins.push({ m: c, rest: c.position.clone(), home: c.position.clone(), ry }); });
  return { group, coins, table: top, cushion, wood, darkWood };
}
