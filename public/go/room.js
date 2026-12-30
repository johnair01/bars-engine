// room.js: a row of low tables on a floor, an opponent cross-legged behind each. The chosen one's table is the one the game is played at:
// its own board and bowls give way to the live ones, which stand in the same places.
import * as THREE from 'three';
import { PLACE, heap } from './stone-hand.js';
import { BOWL_AT } from './first-hand.js';
import { seatOpponent } from './opponent.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const FLOOR = 0.36, SEAT_Z = 0.6, APART = 1.55, WHITE_BOWL = V(-BOWL_AT.x, BOWL_AT.y, 0.15);
// who can be played. The Joiner is the village's; the two sect people have no names on record yet, so they go by a plain one.
export const CAST = [
  { key: 'sect-woman-c', name: 'the Sect Sister', height: 1.66, manner: { pitch: 29 } },
  { key: 'vsix-joiner', name: 'the Joiner', height: 1.8, joints: true, manner: { tempo: 0.75, calls: 2 } },
  { key: 'sect-man-a', name: 'the Sect Brother', height: 1.72, manner: { tempo: 1.2 } },
];
// the people of the Commons, asked where they stand (commons.js). One of them at a time comes to the table: the page opened to play them holds only them.
export const VILLAGE = [
  { key: 'vsix-lamp', name: 'the Lamp keeper', manner: { tempo: 0.9 } }, { key: 'vsix-joiner', name: 'the Joiner', manner: { tempo: 0.75, calls: 2 } }, { key: 'vsix-seed', name: 'the Seed keeper', manner: { tempo: 0.85 } },
  { key: 'vsix-tea', name: 'the Tea keeper', manner: { tempo: 0.8 } }, { key: 'vsix-gate', name: 'the Gate keeper', manner: { tempo: 0.7 } }, { key: 'vsix-road', name: 'the Road traveler', manner: { tempo: 1.15 } },
].map(w => ({ height: 1.8, joints: true, ...w }));
{ const w = VILLAGE.find(v => v.key === new URLSearchParams(location.search).get('met')); if (w) CAST.splice(0, CAST.length, w); }
const wood = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 });
export function table() {
  const g = new THREE.Group(), T = PLACE.table.thick, add = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); }, top = wood(0x7d5a40), dark = wood(0x5d4130);
  add(0.7, T, 0.44, 0, PLACE.top - T / 2, 0.115, top); // small, so the crossed legs show past it and under it
  for (const x of [-0.32, 0.32]) for (const z of [-0.075, 0.18]) add(0.032, PLACE.top - T - FLOOR, 0.032, x, (PLACE.top - T + FLOOR) / 2, z, dark); return g;
}
export function bowlOf(set, color, at) { const g = new THREE.Group(), b = set.bowl.clone(true); b.position.copy(at); g.add(b); for (const o of heap(0, 0.01)) { const s = set['stone-' + color].clone(true); s.position.copy(o.p).add(at); s.quaternion.copy(o.q); g.add(s); } return g; }
function mats(w = 35, d = 14, z = 2) { // woven floor mats with dark edges, drawn once
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#b39a68'; x.fillRect(0, 0, 512, 256); for (let i = 0; i < 256; i += 3) { x.fillStyle = i % 2 ? 'rgba(70,52,24,.10)' : 'rgba(255,240,200,.07)'; x.fillRect(0, i, 512, 1.5); } x.fillStyle = '#3d2f2b'; x.fillRect(0, 0, 512, 9); x.fillRect(0, 247, 512, 9);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 1.75, d / 0.875); t.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 })); m.rotation.x = -Math.PI / 2; m.position.set(0, FLOOR, z); m.receiveShadow = true; return m;
}
export function makeRoom(scene, set) {
  const row = new THREE.Group(), plain = new THREE.Group(); plain.add(mats()); scene.add(plain, row);
  { const w = new THREE.Mesh(new THREE.PlaneGeometry(35, 6), new THREE.MeshStandardMaterial({ color: 0xcdb692, roughness: 1 })); w.position.set(0, FLOOR + 2.8, 3.4); w.rotation.y = Math.PI; plain.add(w); const r = new THREE.Mesh(new THREE.BoxGeometry(35, 0.1, 0.05), wood(0x5d4130)); r.position.set(0, FLOOR + 0.05, 3.36); plain.add(r); }
  const seats = CAST.map((who, i) => { const g = new THREE.Group(), own = new THREE.Group(), laid = new THREE.Group(), b = set['board-9x9'].clone(true); b.position.copy(PLACE.board); own.add(b, laid, bowlOf(set, 'black', BOWL_AT), bowlOf(set, 'white', WHITE_BOWL)); g.add(table(), own); g.position.x = -i * APART; row.add(g); return { who, g, own, laid, body: null, x: -i * APART, call: 0 }; }); // screen right is -x
  async function fill(i) { // one body, with its hands and their motions
    const s = seats[i]; if (s.wait) return s.wait; return (s.wait = (async () => {
      const [{ loadPerson }, { swapHands }, HC] = await Promise.all([import('/live/sect-courts/foundry/people/people.js'), import('/live/sect-courts/foundry/people/handswap.js'), import('/handcraft/handcraft.js')]);
      const p = await loadPerson(s.who.key, { height: s.who.height }); await swapHands(p, s.who.joints ? { joints: true } : undefined); const o = seatOpponent(p, await HC.loadBank(s.who.key), s.who.manner); // each calls at their own pace
      o.group.position.set(0, FLOOR, SEAT_Z); o.group.rotation.y = Math.PI; o.pose(0, {}); s.g.add(o.group); return (s.body = o); })());
  }
  // the chosen table stands at the origin, where the game is, or back in the row
  const sitAt = i => { row.position.x = i == null ? 0 : -seats[i].x; seats.forEach((s, k) => { s.own.visible = k !== i; s.g.visible = i == null || k === i; }); };
  // the place around the row: it moves with the row, so the one you sit down with stays where they were
  function stand(place) { const m = !place.mat ? new THREE.Group() : mats(APART * CAST.length + 0.6, 2.625, 0.35); m.position.x = place.group.position.x = place.ring.position.x = -APART * (CAST.length - 1) / 2; place.group.position.y = FLOOR - (place.mat ? 0.035 : 0.02); place.ring.position.y = FLOOR - 0.01; row.add(m, place.group, place.ring); plain.visible = false; }
  return { seats, fill, sitAt, stand };
}
