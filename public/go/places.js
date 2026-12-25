// places.js: where the row of tables stands. A place is read from its own live composition through its own asset layer, so what is built
// here is the real place at its pinned revisions and nothing is copied. If it cannot be read, the plain matted room stays.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// at: the point of the place the middle table stands on. face: degrees the place is turned, so the players look at its best side.
export const PLACES = {
  commons: { name: 'the Commons', live: '/live/commons-shared-foundation-001/', layer: 'building-receiver.js', overlay: 'registry-overlay.json', at: [0, 0.75], face: 180, fog: [11, 32] },
};
const rad = d => d * Math.PI / 180;
// the sun's own shadows are kept sharp for the table, so the place's are drawn once: a soft dark patch under each thing that meets the ground
function shade(root, B) {
  const K = 24, w = B.x1 - B.x0, d = B.z1 - B.z0, c = document.createElement('canvas'), x = c.getContext('2d'), far = 9999, b = new THREE.Box3(); c.width = w * K; c.height = d * K; x.shadowColor = 'rgba(38,30,24,.5)'; x.shadowBlur = 0.3 * K; x.shadowOffsetX = far; x.fillStyle = '#000'; root.updateMatrixWorld(true); const back = root.matrixWorld.clone().invert();
  root.traverse(o => { if (!o.isMesh) return; o.geometry.computeBoundingBox(); b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(back); if (b.min.y > 0.2 || b.max.y < 0.15) return; const e = Math.min(0.5, b.max.y * 0.18); x.fillRect((b.min.x - B.x0 - e) * K - far, (b.min.z - B.z0 - e * 0.4) * K, (b.max.x - b.min.x + e) * K, (b.max.z - b.min.z + e) * K); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.rotation.x = -Math.PI / 2; m.position.set((B.x0 + B.x1) / 2, 0.026, (B.z0 + B.z1) / 2); return m;
}
// hundreds of still pieces become one mesh for each material, so a phone draws a few dozen things and not six hundred
function melt(root) {
  root.updateMatrixWorld(true); const back = root.matrixWorld.clone().invert(), sets = new Map(), gone = [];
  root.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible) return; const m = o.material, g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld));
    const tex = t => t ? [t.source.uuid, t.repeat.x, t.repeat.y, t.offset.x, t.offset.y].join() : 0, key = [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.opacity, m.transparent, m.side, m.vertexColors, m.flatShading, m.polygonOffset, tex(m.map), tex(m.normalMap), tex(m.roughnessMap), Object.entries(g.attributes).map(([k, a]) => k + a.itemSize + a.array.constructor.name + a.normalized).sort()].join('|');
    if (!sets.has(key)) sets.set(key, { m, gs: [] }); sets.get(key).gs.push(g); gone.push(o); });
  for (const o of gone) o.removeFromParent(); for (const { m, gs } of sets.values()) { const f = new THREE.Mesh(mergeGeometries(gs), m); f.receiveShadow = true; root.add(f); }
}
export async function loadPlace(key) {
  const P = PLACES[key]; if (!P) throw new Error('no such place: ' + key);
  const [{ Resolver, sha256, canon }, { assetLayer }, comp] = await Promise.all([import('/live/asset-foundry/resolver.js'), import(P.live + P.layer), fetch(P.live + 'composition.json').then(r => { if (!r.ok) throw new Error('composition ' + r.status); return r.json(); })]);
  const [base, over] = await Promise.all([Resolver.load(), Resolver.load(P.live + P.overlay)]);
  const merged = { ...base.registry, assets: [...base.registry.assets, ...over.registry.assets.filter(x => !base.assets.has(x.id))] }, R = new Resolver(merged, await sha256(new TextEncoder().encode(canon(merged)))), L = assetLayer(R);
  const inner = new THREE.Group(), g = new THREE.Group(), missed = []; g.add(inner); inner.position.set(-P.at[0], 0, -P.at[1]); g.rotation.y = rad(P.face);
  const tile = comp.map.ground.tile || 2; { const B = comp.map.bounds, w = B.x1 - B.x0, d = B.z1 - B.z0, m = (await L.material(comp.map.ground.material)).clone(); for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) { m[k] = m[k].clone(); m[k].repeat.set(w / tile, d / tile); m[k].anisotropy = 8; m[k].needsUpdate = true; } m.vertexColors = false;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); f.rotation.x = -Math.PI / 2; f.position.set((B.x0 + B.x1) / 2, 0, (B.z0 + B.z1) / 2); f.receiveShadow = true; inner.add(f); }
  // what stands inside a house cannot be seen from the square, and the people who live there are not drawn: an opponent may be one of them
  const houses = comp.buildings || [], behind = e => { const a = rad(P.face); return -Math.sin(a) * (e.at[0] - P.at[0]) + Math.cos(a) * (e.at[2] - P.at[1]) < -0.4; }, // the player never turns round, and nothing may stand between them and the row
    indoors = e => houses.some(b => Math.abs(e.at[0] - b.at[0]) < 5 && Math.abs(e.at[2] - b.at[2]) < 4), put = async (e, turn) => {
    try { const { obj } = await L.placeable(e.asset, e.p); if (e.materials) await L.applyMaterials(obj, e.materials, e.keep); if (e.materials && e.p?.w && e.p?.d) obj.traverse(o => { if (o.isMesh) for (const k of ['map', 'normalMap', 'roughnessMap']) if (o.material[k]) { const t = o.material[k] = o.material[k].clone(); t.repeat.set(e.p.w / tile, e.p.d / tile); t.anisotropy = 8; t.needsUpdate = true; } }); // a long slab's paving at its own size, not pulled the length of the lane
      obj.position.set(...e.at); obj.rotation.set(...turn.map(rad)); obj.scale.setScalar(e.scale || 1); obj.traverse(o => { if (o.isMesh) o.receiveShadow = true; }); inner.add(obj); } catch (x) { missed.push(`${e.id}: ${x.message}`); }
  };
  for (const b of houses) if (!behind(b)) await put(b, [0, b.ry || 0, 0]);
  for (const e of comp.entities || []) if (!indoors(e) && (e.p?.w || !behind(e))) await put(e, e.rot || [0, 0, 0]);
  { const dark = shade(inner, comp.map.bounds); melt(inner); inner.add(dark); }
  if (missed.length) console.warn(`${P.name}: ${missed.length} not drawn`, missed);
  return { group: g, sky: comp.sky || '#a9bcb6', fog: P.fog, name: P.name, missed };
}
