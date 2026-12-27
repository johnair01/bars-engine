// handcraft.js: the runtime for the handcraft finger motions on our swapped MPFB hands (Wendell, 2026-12-23: "Need to mine this
// for bars or vendor it for solving our hand problems"). The motions are Kevin Ngo's handcraft library (MIT, ./vendor/LICENSE),
// fitted once per figure by scripts/handcraft/build-banks.mjs into banks/<figure>.json, so nothing is solved at run time.
//
//   import { loadBank, take, playTake, holdPose, setFingers } from '/handcraft/handcraft.js';
//   const bank = await loadBank('sect-woman-b');          // after swapHands(p), before or after the body clip
//   const g = playTake(p, 'R', bank, 'Wave');             // g.update(dt) every frame; g.done, g.t
//   setFingers(p, 'R', holdPose(bank, 'Cup', 'R', 'Balance'));   // freeze the take at a named event
//
// The fingers are driven the way grip.js drives them: local bone quaternions on <S>_Index1 ... <S>_Thumb3, set after the body
// clip each frame. grip.js (baked contact with a prop) and handcraft (authored motion) are two sources for the same 15 bones;
// blendPose() moves from one to the other.
import * as THREE from 'three';

const Q = () => new THREE.Quaternion();
export const BANK_BASE = new URL('./banks/', import.meta.url).href;

// 15 quaternions in bank order, from a bank clip's int16 table
function decode(c) {
  const bin = atob(c.q), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const s = new Int16Array(u.buffer), f = new Float32Array(s.length);
  for (let i = 0; i < s.length; i += 4) { const n = Math.hypot(s[i], s[i + 1], s[i + 2], s[i + 3]) || 1; for (let j = 0; j < 4; j++) f[i + j] = s[i + j] / n; } // int16 rounding leaves them 1e-4 off unit
  return { ...c, q: f };
}
export function readBank(json) {
  const clips = {}; for (const [k, c] of Object.entries(json.clips)) clips[k] = decode(c);
  return { figure: json.figure, swap: json.swap, rate: json.rate, bones: json.bones, clips, sha256: json.sha256 };
}
export async function loadBank(figure, base = BANK_BASE) {
  const r = await fetch(base + figure + '.json'); if (!r.ok) throw new Error('no handcraft bank for ' + figure); return readBank(await r.json());
}
const clipOf = (bank, name, side) => { const c = bank.clips[name + '_' + side.toLowerCase()]; if (!c) throw new Error('no take ' + name + ' for ' + side); return c; };
export const takes = (bank) => [...new Set(Object.keys(bank.clips).map(k => k.replace(/_[lr]$/, '')))];
export const events = (bank, name, side = 'R') => clipOf(bank, name, side).events;
export const duration = (bank, name, side = 'R') => clipOf(bank, name, side).last;

// the 15 local rotations of a take at time t seconds (looped takes wrap, others hold their last frame), into out[] if given
export function sample(bank, name, side, t, out = Array.from({ length: 15 }, Q)) {
  const c = clipOf(bank, name, side), fr = c.frames, T = c.last;
  t = c.loop ? ((t % T) + T) % T : Math.min(Math.max(t, 0), T);
  const x = t / T * (fr - 1), i = Math.min(Math.floor(x), fr - 2), w = x - i, a = Q(), b = Q();
  for (let k = 0; k < 15; k++) { a.fromArray(c.q, (i * 15 + k) * 4); b.fromArray(c.q, ((i + 1) * 15 + k) * 4); out[k].copy(a).slerp(b, w); }
  return out;
}
// a take frozen at a named event (or a time in seconds)
export function holdPose(bank, name, side, at) {
  const t = typeof at === 'number' ? at : (events(bank, name, side).find(e => e.label === at) || {}).t;
  if (t == null) throw new Error('no event ' + at + ' in ' + name); return sample(bank, name, side, t);
}
export const boneNames = (bank, side) => bank.bones.map(n => side.toUpperCase() + '_' + n);
export function setFingers(p, side, quats, bank) {
  const names = (bank ? bank.bones : DEFAULT_BONES).map(n => side.toUpperCase() + '_' + n);
  for (let i = 0; i < 15; i++) { const b = p.bones[names[i]]; if (!b) throw new Error('no bone ' + names[i]); b.quaternion.copy(quats[i]); }
}
const DEFAULT_BONES = ['Index1', 'Index2', 'Index3', 'Mid1', 'Mid2', 'Mid3', 'Ring1', 'Ring2', 'Ring3', 'Pinky1', 'Pinky2', 'Pinky3', 'Thumb1', 'Thumb2', 'Thumb3'];
// the pose now on a hand's bones (to blend from)
export function readFingers(p, side, bank) { return boneNames(bank || { bones: DEFAULT_BONES }, side).map(n => p.bones[n].quaternion.clone()); }
// a to b by w (0 to 1), into out[]
export function blendPose(a, b, w, out = Array.from({ length: 15 }, Q)) { for (let k = 0; k < 15; k++) out[k].copy(a[k]).slerp(b[k], w); return out; }

// play a take on one hand: call update(dt) after the body clip each frame; fades in over `fade` s from whatever the fingers held
export function playTake(p, side, bank, name, { loop = null, fade = 0.25, speed = 1, from = null } = {}) {
  const c = clipOf(bank, name, side), start = from || readFingers(p, side, bank), pose = Array.from({ length: 15 }, Q);
  const g = { name, side, t: 0, done: false, loop: loop == null ? c.loop : loop, update(dt) {
    g.t += dt * speed; if (!g.loop && g.t >= c.last) g.done = true;
    sample(bank, name, side, g.loop ? g.t : Math.min(g.t, c.last), pose);
    setFingers(p, side, g.t < fade ? blendPose(start, pose, g.t / fade, pose) : pose, bank); } };
  return g;
}

// ---- handcraft motion into a baked grip -------------------------------------------------------------------------------------
// The takes are authored for generic props, so alone they miss ours by centimetres (measured 2026-12-23, README). grip.js's baked
// table keeps the contact. poseOf() reads the 15 rotations a grip.js table sets; transition() moves the fingers there (or away)
// from a take's pose, so the hand arrives from an authored open hand and lets go back to one.
//   const to = poseOf(p, 'R', bank, () => GR.setHand(G, baked.angles));   // contact pose, from grip.js
//   const g = transition(p, 'R', bank, holdPose(bank, 'Cup', 'R', 'Spread'), to, 0.5);   // g.update(dt) each frame
export function poseOf(p, side, bank, apply) { const keep = readFingers(p, side, bank); apply(); const pose = readFingers(p, side, bank); setFingers(p, side, keep, bank); return pose; }
const smooth = (w) => w * w * (3 - 2 * w);
// from -> to over dur seconds, smoothstep per joint. Measured on three sect people (2026-12-23): the end pose is exactly the baked
// grip, but a prop already sitting in the palm overlaps the fingers by up to 13 mm part way, so attach the prop when g.t / dur
// passes 0.9 (worst overlap after that: 2.5 mm), or fade it in.
export function transition(p, side, bank, from, to, dur = 0.5) {
  const pose = Array.from({ length: 15 }, Q);
  const g = { t: 0, done: false, pose, update(dt) { g.t += dt; const w = Math.min(g.t / dur, 1); g.done = w >= 1; setFingers(p, side, blendPose(from, to, smooth(w), pose), bank); return g; } };
  return g;
}
