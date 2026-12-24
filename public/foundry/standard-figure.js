// The Foundry standard body standing in for the superseded cultivation figure (Wendell, 2026-12-13: "Swap them all now").
// The pages that built the cultivation figure (between/cult/walker.js, player-body.js, kneel.js, land/cult-seat.js,
// sect/cult/cultwalk.js) now load one of the rigged bodies in foundry/characters/manifest.json that carry
// "adapter": "ual-tripo", through loadPortable, and move it with the shared library through the clip bank.
//
// makeStandardFigure returns an F shaped like the old figure's (make/figure.js), so the pages' own code keeps working:
//   F.root      the group a page lifts or turns (between the returned holder and the body)
//   F.fr        { f, l }: the body's forward (+z) and left (+x) in its holder
//   F.bones     the old figure's bone names (hips, spine01, ankleL, wristR, ...) answered by the body's own bones
//   F.stature   the height in metres
// aim(F, bone, child, dir) and resetPose(F) do for it what figure.js aim and resetPose did for the old figure.
//
// Which body: who 'f' is sect-woman-b (the body his Living Village 002 playtest passed) and who 'm' is sect-man-a. That
// pairing is a choice made here, not his. ?body=<key> on any page picks another standard body.
import * as THREE from 'three';
import { loadPortable } from './core.js';

export const WHO = { f: 'sect-woman-b', m: 'sect-man-a' };
export const HEIGHT = 1.7;
// metres a second each loop covers at rate 1 on a 1.7 m body: Walk measured on sect-woman-b and sect-man-a from the planted
// foot (2026-12-13, 0.97 to 0.99); Jog and Sprint are cultwalk.js's measures of the same library clips (robe-run-clips-1)
export const CLIPSPEED = { Walk_Loop: 1.0, Jog_Fwd_Loop: 5.4, Sprint_Loop: 7.1 };

// the old figure's bone names -> the Tripo rig's
export const ALIAS = { hips: 'Hip', spine01: 'Waist', spine: 'Spine01', spine03: 'Spine02', neck: 'NeckTwist01', head: 'Head' };
for (const s of ['L', 'R']) Object.assign(ALIAS, { ['clavicle' + s]: s + '_Clavicle', ['shoulder' + s]: s + '_Upperarm', ['elbow' + s]: s + '_Forearm',
  ['wrist' + s]: s + '_Hand', ['hip' + s]: s + '_Thigh', ['knee' + s]: s + '_Calf', ['ankle' + s]: s + '_Foot', ['ball' + s]: s + '_ToeBase' });

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = b => b.getWorldPosition(V());

// which figure a page builds: the standard body, unless ?figure=cult (or a page's own figure: 'cult') asks for the
// superseded cultivation figure, kept for comparison
export function figureAsked(asked = null) {
  let q = null; try { q = new URLSearchParams(location.search).get('figure'); } catch (e) { /* no page */ }
  return (q || asked) === 'cult' ? 'cult' : 'standard';
}

// the body a page asked for: ?body= wins, then a manifest key, then who
export function pickKey({ who = 'f', key = null } = {}) {
  let q = null; try { q = new URLSearchParams(location.search).get('body'); } catch (e) { /* no page */ }
  return q || key || WHO[who] || WHO.f;
}

export async function makeStandardFigure({ who = 'f', key = null, height = HEIGHT } = {}) {
  const k = pickKey({ who, key });
  const P = await loadPortable(k, height);
  if (!P.bank) throw new Error(k + ' is not a standard body (no ual-tripo adapter)');
  const holder = new THREE.Group(), root = new THREE.Group();
  holder.add(root); root.add(P.holder); holder.name = 'standardBody:' + k;
  const bones = new Proxy(P.bones, { get: (b, n) => b[ALIAS[n] || n] });
  const all = []; P.figure.traverse(o => { if (o.isBone) all.push(o); });
  const rest = all.map(b => b.quaternion.clone()), restP = all.map(b => b.position.clone());
  const F = { foundry: true, key: k, P, root, holder, bones, fr: { f: V(0, 0, 1), l: V(1, 0, 0) }, stature: height, bank: P.bank, mixer: P.mixer, all, rest, restP, mesh: P.meshes.find(m => m.isSkinnedMesh) };
  return F;
}

// turn bone `name` so its child `child` lies along dir (a world direction), as figure.js aim did
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
export function aim(F, name, child, dir) {
  const b = F.bones[name], c = F.bones[child]; if (!b || !c) return;
  b.updateWorldMatrix(true, true);
  const cur = wp(c).sub(wp(b)); if (cur.lengthSq() < 1e-12) return; cur.normalize();
  const want = dir.clone().normalize();
  q1.setFromUnitVectors(cur, want);                         // the turn, in the world
  b.getWorldQuaternion(q2); q1.multiply(q2);                // the bone's new world turn
  b.parent.getWorldQuaternion(q3).invert(); b.quaternion.copy(q3.multiply(q1));
  b.updateMatrixWorld(true);
}
// the body's rest pose (as loaded), so hand poses start from the same place every frame
export function resetPose(F) {
  F.all.forEach((b, i) => { b.quaternion.copy(F.rest[i]); b.position.copy(F.restP[i]); });
  F.root.updateMatrixWorld(true);
}
// the lowest of the two ankles, in the holder's frame
export function ankleLow(F) { F.holder.updateMatrixWorld(true); return Math.min(F.holder.worldToLocal(wp(F.bones.ankleL)).y, F.holder.worldToLocal(wp(F.bones.ankleR)).y); }
