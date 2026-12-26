// places.js: where the row of tables stands. A place is read from its own live composition through its own asset layer, so what is built
// here is the real place at its pinned revisions and nothing is copied. If it cannot be read, the plain matted room stays.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// at: the point of the place the middle table stands on. face: degrees the place is turned, so the players look at its best side.
// house: the row is inside this house, so its own things are drawn too. mat: false where the place has its own rug. circle: residents standing round.
// eye and sit: where you look from while you choose and while you play, when the place needs a wider view than the plain room. quiet and lit: the light when you arrive and the light when you win; a game moves from one to the other
const LIVE = { live: '/live/commons-shared-foundation-001/', layer: 'building-receiver.js', overlay: 'registry-overlay.json' };
const DAY = { sky: '#bfc9bd', hemi: [0xf6f1ea, 0xa89a86, 2.1], sun: [0xfff0d8, 2.2], lamp: 0, fog: [11, 32] };
export const PLACES = {
  commons: { ...LIVE, name: 'the Commons', at: [0, 1.5], face: 180, quiet: DAY, lit: DAY },
  'commons-house': { ...LIVE, name: 'the Commons house', at: [-9.5, 8.9], face: 0, house: 'house-commons', mat: false, eye: { from: [0.95, 1.72, -2.1], to: [0.1, 1.12, 0.6], f: 52 }, sit: { from: [-0.03, 1.31, -0.46], to: [-0.03, 0.98, 0.3], f: 72 },
    quiet: { sky: '#6f7678', hemi: [0xc3ccd0, 0x74726e, 1.75], sun: [0xc9d2d8, 0.9], lamp: 0.04, fog: [9, 30] }, lit: { sky: '#e8b777', hemi: [0xffe3bd, 0x8a5a3a, 1.2], sun: [0xffd9a0, 1.4], lamp: 1, fog: [14, 40] } },
  'commons-door': { ...LIVE, name: 'the Commons house, by the open door', at: [-9.5, 8.3], face: 180, house: 'house-commons', mat: false, eye: { from: [0.95, 1.72, -2.1], to: [0.1, 1.12, 0.6], f: 52 }, sit: { from: [-0.03, 1.31, -0.46], to: [-0.03, 0.98, 0.3], f: 72 },
    quiet: { sky: '#8d9696', hemi: [0xc3ccd0, 0x74726e, 1.75], sun: [0xc9d2d8, 0.9], lamp: 0.04, fog: [7, 24] }, lit: { sky: '#f2c98c', hemi: [0xffe3bd, 0x8a5a3a, 1.35], sun: [0xffd9a0, 1.6], lamp: 1, fog: [14, 40] } },
  'commons-circle': { ...LIVE, name: 'the Commons square at dusk', at: [0, 1.5], face: 180, circle: ['npc-lamp', 'npc-seed', 'npc-tea', 'npc-road'], eye: { from: [0.95, 1.62, -2.3], to: [0.1, 1.22, 0.6], f: 52 }, sit: { from: [-0.03, 1.31, -0.46], to: [-0.03, 0.98, 0.3], f: 72 },
    quiet: { sky: '#66727a', hemi: [0xb6c2cc, 0x6a6c70, 1.65], sun: [0xb9c6d2, 0.9], lamp: 0.04, fog: [7, 22] }, lit: { sky: '#5b4a6b', hemi: [0xffd9b4, 0x6a4a48, 1.35], sun: [0xffc58c, 1.5], lamp: 1, fog: [9, 30] } },
};
const rad = d => d * Math.PI / 180;
// the sun's own shadows are kept sharp for the table, so the place's are drawn once: a soft dark patch under each thing that meets the ground
// inside a house (H) only its furniture throws one, and the sheet lies above the floorboards
function shade(root, B, H) {
  const K = 24, w = B.x1 - B.x0, d = B.z1 - B.z0, c = document.createElement('canvas'), x = c.getContext('2d'), far = 9999, b = new THREE.Box3(); c.width = w * K; c.height = d * K; x.shadowColor = 'rgba(34,26,20,.78)'; x.shadowBlur = 0.3 * K; x.shadowOffsetX = far; x.fillStyle = '#000'; root.updateMatrixWorld(true); const back = root.matrixWorld.clone().invert();
  root.traverse(o => { if (!o.isMesh || !o.visible) return; o.geometry.computeBoundingBox(); b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(back); if (b.min.y > 0.2 || b.max.y < 0.15) return; if (H) { const cx = (b.min.x + b.max.x) / 2 - H[0], cz = (b.min.z + b.max.z) / 2 - H[2]; if (Math.abs(cx) < 5.5 && Math.abs(cz) < 4.5 && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) > 2.6) return; } const e = Math.min(0.5, b.max.y * 0.18); x.fillRect((b.min.x - B.x0 - e) * K - far, (b.min.z - B.z0 - e * 0.4) * K, (b.max.x - b.min.x + e) * K, (b.max.z - b.min.z + e) * K); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.rotation.x = -Math.PI / 2; m.position.set((B.x0 + B.x1) / 2, H ? 0.05 : 0.026, (B.z0 + B.z1) / 2); return m;
}
// hundreds of still pieces become one mesh for each material, so a phone draws a few dozen things and not six hundred
function melt(root) {
  root.updateMatrixWorld(true); const back = root.matrixWorld.clone().invert(), sets = new Map(), gone = [];
  root.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible) return; const m = o.material, g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld));
    const tex = t => t ? [t.source.uuid, t.repeat.x, t.repeat.y, t.offset.x, t.offset.y].join() : 0, key = [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.opacity, m.transparent, m.side, m.vertexColors, m.flatShading, m.polygonOffset, tex(m.map), tex(m.normalMap), tex(m.roughnessMap), Object.entries(g.attributes).map(([k, a]) => k + a.itemSize + a.array.constructor.name + a.normalized).sort()].join('|');
    if (!sets.has(key)) sets.set(key, { m, gs: [] }); sets.get(key).gs.push(g); gone.push(o); });
  for (const o of gone) o.removeFromParent(); for (const { m, gs } of sets.values()) { const f = new THREE.Mesh(mergeGeometries(gs), m); f.receiveShadow = true; root.add(f); }
}
// whole: draw what stands behind the player too, for a page where you walk about and turn round
export async function loadPlace(key, { whole = false } = {}) {
  const P = PLACES[key]; if (!P) throw new Error('no such place: ' + key);
  const [{ Resolver, sha256, canon }, { assetLayer }, comp] = await Promise.all([import('/live/asset-foundry/resolver.js'), import(P.live + P.layer), fetch(P.live + 'composition.json').then(r => { if (!r.ok) throw new Error('composition ' + r.status); return r.json(); })]);
  const [base, over] = await Promise.all([Resolver.load(), Resolver.load(P.live + P.overlay)]);
  const merged = { ...base.registry, assets: [...base.registry.assets, ...over.registry.assets.filter(x => !base.assets.has(x.id))] }, R = new Resolver(merged, await sha256(new TextEncoder().encode(canon(merged)))), L = assetLayer(R);
  const inner = new THREE.Group(), g = new THREE.Group(), missed = []; g.add(inner); inner.position.set(-P.at[0], 0, -P.at[1]); g.rotation.y = rad(P.face);
  const tile = comp.map.ground.tile || 2; { const B = comp.map.bounds, w = B.x1 - B.x0, d = B.z1 - B.z0, m = (await L.material(comp.map.ground.material)).clone(); for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) { m[k] = m[k].clone(); m[k].repeat.set(w / tile, d / tile); m[k].anisotropy = 8; m[k].needsUpdate = true; } m.vertexColors = false;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); f.rotation.x = -Math.PI / 2; f.position.set((B.x0 + B.x1) / 2, 0, (B.z0 + B.z1) / 2); f.receiveShadow = true; inner.add(f); }
  // what stands inside a house cannot be seen from the square, and the people who live there are not drawn: an opponent may be one of them
  const houses = comp.buildings || [], behind = e => { if (whole) return false; const a = rad(P.face); return -Math.sin(a) * (e.at[0] - P.at[0]) + Math.cos(a) * (e.at[2] - P.at[1]) < 0.4; }, // in the game the player never turns round, and nothing may stand between them and the row
    indoors = e => houses.some(b => b.id !== P.house && Math.abs(e.at[0] - b.at[0]) < 5 && Math.abs(e.at[2] - b.at[2]) < 4), put = async (e, turn) => {
    try { const { obj } = await L.placeable(e.asset, e.p); if (e.materials) await L.applyMaterials(obj, e.materials, e.keep); if (e.materials && e.p?.w && e.p?.d) obj.traverse(o => { if (o.isMesh) for (const k of ['map', 'normalMap', 'roughnessMap']) if (o.material[k]) { const t = o.material[k] = o.material[k].clone(); t.repeat.set(e.p.w / tile, e.p.d / tile); t.anisotropy = 8; t.needsUpdate = true; } }); // a long slab's paving at its own size, not pulled the length of the lane
      obj.position.set(...e.at); obj.rotation.set(...turn.map(rad)); obj.scale.setScalar(e.scale || 1); obj.traverse(o => { if (o.isMesh) o.receiveShadow = true; if (e.id === P.house && o.userData.inst?.role === 'furniture') o.traverse(k => { k.visible = false; }); }); // the house's rug lies under its floorboards and only shows through the gaps
      if (/lantern/.test(e.id)) obj.userData.lantern = true; inner.add(obj); } catch (x) { missed.push(`${e.id}: ${x.message}`); }
  };
  for (const b of houses) if (b.id === P.house || !behind(b)) await put(b, [0, b.ry || 0, 0]);
  for (const e of comp.entities || []) if (!indoors(e) && (e.p?.w || !behind(e))) await put(e, e.rot || [0, 0, 0]);
  // where the lanterns hang, so they can give light once everything is joined
  const lamps = []; inner.updateMatrixWorld(true); { const inv = g.matrixWorld.clone().invert(), b = new THREE.Box3(); inner.traverse(o => { if ((o.userData.inst?.role === 'light' || o.userData.lantern) && lamps.length < 24) lamps.push(b.setFromObject(o).getCenter(new THREE.Vector3()).applyMatrix4(inv)); }); }
  { const dark = shade(inner, comp.map.bounds, houses.find(b => b.id === P.house)?.at); melt(inner); inner.add(dark); }
  if (missed.length) console.warn(`${P.name}: ${missed.length} not drawn`, missed);
  // the nearest few lanterns shine; the rest only glow
  const world = v => v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y), shine = lamps.map(v => ({ v, w: world(v) })).filter(l => l.w.z > -2).sort((a, b) => a.w.length() - b.w.length()).slice(0, P.lit.lamp ? 4 : 0).map(({ v }) => { const l = new THREE.PointLight(0xffa95c, 0, 9, 1.5); l.position.copy(v); g.add(l); return l; }), glow = []; inner.traverse(o => { const m = o.material; if (m?.emissive && m.emissive.getHex()) glow.push([m, m.emissiveIntensity]); });
  // residents stand in a half ring behind the row and watch, none of them straight behind the opponent in the middle
  const mixers = [], ring = new THREE.Group(); if (P.circle) { const list = P.circle.map(id => (comp.npcs || []).find(n => n.id === id)).filter(Boolean); await Promise.all(list.map(async (n, i) => { try { const c = await L.character(n.body, ['Idle_Loop']), a = (i / (list.length - 1) - 0.5) * 2.1; c.obj.position.set(Math.sin(a) * 4, 0, 0.1 + Math.cos(a) * 3.7); c.obj.rotation.y = Math.PI + a; ring.add(c.obj); if (c.clips.Idle_Loop) { const m = new THREE.AnimationMixer(c.fig.figure); m.clipAction(c.clips.Idle_Loop).play(); m.update(i * 0.7); mixers.push(m); } } catch (x) { missed.push(`${n.id}: ${x.message}`); } })); }
  const mix = (a, b, u) => a + (b - a) * u, tint = (a, b, u) => new THREE.Color(a).lerp(new THREE.Color(b), u), A = P.quiet, Z = P.lit;
  const light = (u, { scene, hemi, sun }) => { scene.background = tint(A.sky, Z.sky, u); scene.fog = new THREE.Fog(scene.background, mix(A.fog[0], Z.fog[0], u), mix(A.fog[1], Z.fog[1], u)); hemi.color.copy(tint(A.hemi[0], Z.hemi[0], u)); hemi.groundColor.copy(tint(A.hemi[1], Z.hemi[1], u)); hemi.intensity = mix(A.hemi[2], Z.hemi[2], u); sun.color.copy(tint(A.sun[0], Z.sun[0], u)); sun.intensity = mix(A.sun[1], Z.sun[1], u); const k = mix(A.lamp, Z.lamp, u); for (const l of shine) l.intensity = 14 * k; for (const [m, e] of glow) m.emissiveIntensity = e * (P.lit === P.quiet ? 1 : 0.15 + 1.6 * k); };
  return { group: g, ring, mat: P.mat !== false, name: P.name, missed, light, tick: dt => { for (const m of mixers) m.update(dt); } };
}
