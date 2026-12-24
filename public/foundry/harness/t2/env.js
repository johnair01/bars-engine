// T2.2 environment: the T2.1 Gate approach (court, seven steps, landing, gate), supplied to the harness as geometry and nothing else.
// assembly.json is a byte copy of the canonical live T2.1 file https://bars-engine.vercel.app/live/tracing-foundry-t2/assembly.json
// (T1.3 mesh; new local dimensions authored for isolated proof). The ground and the gate-leg blockers are T2.1's own rules, read here
// so T2.1 and T2.2 agree on where a body can stand: ground = highest box under the point; the gate's two legs block, the opening does not.
const LEG = { x0: 1.45, x1: 5.1, z0: 3.65, z1: 5.4 }; // T2.1 blocked(): z 3.65..5.4 and |x| 1.45..5.1

export function makeEnv(P) {
  const groundAt = (x, z) => { let h = -Infinity; for (const b of P.boxes) if (x >= b.x1 && x <= b.x2 && z >= b.z1 && z <= b.z2) h = Math.max(h, b.y); return h; };
  // a body of radius r is blocked when its circle meets either leg, and the leg's top is above its feet (the gate deck is at y 1.2)
  const blocked = (x, z, y) => {
    if (y > 9.3) return false;
    for (const s of [1, -1]) {
      const x0 = Math.min(s * LEG.x0, s * LEG.x1), x1 = Math.max(s * LEG.x0, s * LEG.x1);
      const qx = Math.max(x0, Math.min(x1, x)), qz = Math.max(LEG.z0, Math.min(LEG.z1, z));
      if (Math.hypot(x - qx, z - qz) < P.character.radius) return true;
    }
    return false;
  };
  const camBoxes = [1, -1].map(s => ({ x: s * (LEG.x0 + LEG.x1) / 2, z: (LEG.z0 + LEG.z1) / 2, hw: (LEG.x1 - LEG.x0) / 2, hd: (LEG.z1 - LEG.z0) / 2, c: 1, s: 0, y0: 1.2, y1: 7.4 }))
    .concat(P.boxes.filter(b => b.y >= 1).map(b => ({ x: (b.x1 + b.x2) / 2, z: (b.z1 + b.z2) / 2, hw: (b.x2 - b.x1) / 2, hd: (b.z2 - b.z1) / 2, c: 1, s: 0, y0: -1, y1: b.y - 0.02 })));
  function build(THREE, scene) {
    const g = new THREE.Group(); g.name = 'T2.1 gate approach';
    const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true });
    for (const b of P.boxes) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.x2 - b.x1, b.y + 0.5, b.z2 - b.z1), mat(b.id === 'court' ? 0xb3b1a6 : 0x9c9d92));
      m.position.set((b.x1 + b.x2) / 2, (b.y - 0.5) / 2, (b.z1 + b.z2) / 2); m.receiveShadow = m.castShadow = true; g.add(m);
    }
    const pos = [], V = P.gate.vertices; for (const f of P.gate.faces) for (let i = 1; i < f.length - 1; i++) for (const k of [0, i, i + 1]) pos.push(...V[f[k]]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const gate = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8b6f5d, roughness: 0.85, flatShading: true, side: THREE.DoubleSide })); gate.castShadow = gate.receiveShadow = true; g.add(gate);
    scene.add(g);
  }
  return { id: 'tracing-foundry-t2.1', label: 'T2.1 Gate approach', bounds: { x0: P.bounds.x[0], x1: P.bounds.x[1], z0: P.bounds.z[0], z1: P.bounds.z[1] },
    spawn: { x: 0, z: -9, heading: 0 }, radius: P.character.radius, figureHeight: P.character.height, stepUp: 0.36, groundAt, blocked, camBoxes, build,
    landmarks: [{ id: 'Court', x: 0, z: -6, r: 5.5 }, { id: 'Stairs', x: 0, z: 0.98, r: 1.3 }, { id: 'Landing', x: 0, z: 3, r: 1.8 }, { id: 'Gate', x: 0, z: 4.6, r: 1.1 }, { id: 'Beyond the gate', x: 0, z: 6.2, r: 1 }] };
}
