// Embodied Harvest 001 environment: an isolated flat practice bay. Dimensions come from the measured rig and tool (page.js sets the
// stance), not from taste. Map: spawn south, one tree north, stance 1 m short of the trunk, a fall lane behind the tree, a pickup
// at the end of the lane and the house-plan station east. Greybox only: no dressing until the contact numbers hold.
export const BAY = Object.freeze({
  bounds: { x0: -7, x1: 7, z0: -6, z1: 11 }, spawn: { x: 0, z: -4.5, heading: 0 },
  tree: { x: 0, z: 3.5, radius: 0.25, height: 5.0 },
  fallLane: { halfWidth: 1.6, length: 5.6 },           // the trunk falls along +z from the tree: nothing and nobody stands in this strip
  station: { x: 5.0, z: 1.0, r: 1.4 },                 // the house plan (deposit)
})

export function makeEnv(extra = {}) {
  const B = BAY, groundAt = (x, z) => (x >= B.bounds.x0 && x <= B.bounds.x1 && z >= B.bounds.z0 && z <= B.bounds.z1 ? 0 : -Infinity)
  const blocked = (x, z) => Math.hypot(x - B.tree.x, z - B.tree.z) < B.tree.radius + 0.35 && !extra.treeDown?.() // the standing trunk blocks; a fallen one is a fixture log you can step over
  function build(THREE, scene) {
    const g = new THREE.Group(); g.name = 'practice bay (greybox)'
    const flat = new THREE.Mesh(new THREE.BoxGeometry(B.bounds.x1 - B.bounds.x0, 0.5, B.bounds.z1 - B.bounds.z0), new THREE.MeshStandardMaterial({ color: 0x9aa58f, roughness: 1 }))
    flat.position.set((B.bounds.x0 + B.bounds.x1) / 2, -0.25, (B.bounds.z0 + B.bounds.z1) / 2); flat.receiveShadow = true; g.add(flat)
    const grid = new THREE.GridHelper(14, 14, 0x6b7563, 0x7d8873); grid.position.set(0, 0.005, (B.bounds.z0 + B.bounds.z1) / 2); grid.scale.z = (B.bounds.z1 - B.bounds.z0) / 14; g.add(grid)
    const flatMat = (c, o = 0.5) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })
    const spot = (x, z, r, c, o) => { const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.88, r, 40), flatMat(c, o)); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); g.add(m); return m }
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(B.fallLane.halfWidth * 2, B.fallLane.length), flatMat(0xc2452f, 0.18)); lane.rotation.x = -Math.PI / 2; lane.position.set(B.tree.x, 0.015, B.tree.z + B.fallLane.length / 2); lane.name = 'fall-lane'; g.add(lane)
    spot(B.spawn.x, B.spawn.z, 0.5, 0x2f6f6a, 0.8).name = 'spawn'; spot(B.station.x, B.station.z, B.station.r, 0xe09a3e, 0.9).name = 'house-plan station'
    const plan = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 1.6), new THREE.MeshStandardMaterial({ color: 0xd8c9a0, roughness: 1 })); plan.position.set(B.station.x, 0.03, B.station.z); plan.name = 'house-plan'; g.add(plan)
    extra.onBuild?.(g, THREE); scene.add(g)
  }
  return { id: 'embodied-harvest-001', label: 'Embodied Harvest practice bay', bounds: B.bounds, spawn: B.spawn, radius: 0.35, figureHeight: 1.7, stepUp: 0.36, groundAt, blocked, camBoxes: [], build,
    landmarks: [{ id: 'Spawn', x: B.spawn.x, z: B.spawn.z, r: 1.2 }, { id: 'Tree', x: B.tree.x, z: B.tree.z, r: 2.2 }, { id: 'House plan', x: B.station.x, z: B.station.z, r: B.station.r }], afterStep: extra.afterStep, lockMove: extra.lockMove }
}
