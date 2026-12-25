// stone-bake.js: the search that found the stone hold in stone-hand.js (run once per figure in stone-lab.html; the result is frozen).
// It starts on handcraft's own frame (Token at "Take token") and moves only the thumb and index, a few degrees a joint, until both pads
// touch the stone's rim from opposite sides. The three free fingers stay as authored. The stone's place in the hand is searched with them.
import * as THREE from 'three';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import * as C from './contact.js';
import { STONE, stoneSDF } from './stone.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180;

// each driven joint's own hinge in its bone's frame, so a turn of +1 closes toward the pad
export function hinges(G) {
  const T = G.digits.Thumb, I = G.digits.Index, A = I.F.clone().cross(G.N).normalize();
  const th = j => T.u[j].clone().cross(T.pn).normalize().applyQuaternion(T.Bq[j].clone().invert()), ix = j => A.clone().applyQuaternion(I.flatQ[j].clone().invert());
  const free = f => { const D = G.digits[f]; return D.F.clone().cross(G.N).normalize().applyQuaternion(D.flatQ[0].clone().invert()); };
  return { th, ix, free, thumbPad: T.pn.clone().applyQuaternion(T.Bq[2].clone().invert()), indexPad: G.N.clone().applyQuaternion(I.flatQ[2].clone().invert()) };
}
// x: the search's numbers -> 15 finger rotations, from the authored pose
export function fingersOf(G, base, bones, x, H = hinges(G)) {
  const out = base.map(q => q.clone()), at = n => bones.indexOf(n), turn = (n, ax, d) => out[at(n)].multiply(Q().setFromAxisAngle(ax, d * DEG));
  const side = (D, j) => D.along[j].clone().normalize(), I = G.digits.Index, T = G.digits.Thumb;
  turn('Index1', H.ix(0), x.i1); turn('Index1', H.ix(0).cross(side(I, 0)).normalize(), x.is); turn('Index2', H.ix(1), x.i2); turn('Index3', H.ix(2), x.i3);
  turn('Thumb1', H.th(0), x.t1); turn('Thumb1', H.th(0).cross(side(T, 0)).normalize(), x.ts); turn('Thumb1', side(T, 0), x.tr); turn('Thumb2', H.th(1), x.t2); turn('Thumb3', H.th(2), x.t3);
  for (const f of ['Mid', 'Ring', 'Pinky']) turn(f + '1', H.free(f), -(x.lift || 0)); // the free fingers rise clear of the stones already down
  return out;
}
export function stoneM(G, x) { // the stone in the hand frame: its up is the board's up when it is set down
  const Y = G.N.clone().negate().applyAxisAngle(G.K, 0), P = x.pitch * DEG, L = x.roll * DEG; // pitch: how far the hand points down at the board
  Y.multiplyScalar(Math.cos(P)).addScaledVector(G.D, -Math.sin(P)).normalize(); Y.multiplyScalar(Math.cos(L)).addScaledVector(G.K, Math.sin(L)).normalize();
  const X = G.K.clone().addScaledVector(Y, -G.K.dot(Y)).normalize(), Z = X.clone().cross(Y);
  return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(G.palmC.clone().addScaledVector(G.K, x.k).addScaledVector(G.D, x.d).addScaledVector(G.N, x.n));
}
export function bakeStone(G, bank, { take = 'Token', at = 'Take token', n = 3000, seed = 7, pitch = [15, 70], clear = 0.0006, keep = 5, roll = [-35, 35], lift = [0, 40], over = 0.002 } = {}) {
  const base = HC.holdPose(bank, take, 'R', at), H = C.handParts(G.hand), hg = hinges(G), HB = G.HB;
  const setF = q => { HC.setFingers(G.p, 'R', q, bank); HB.updateMatrixWorld(true); }; setF(base);
  // where the stone starts: between the two authored pads
  const Wi = GR.handWorld(G).invert(), tip = f => { const D = G.digits[f], b = D.bones[2]; return b.getWorldPosition(V()).add(D.along[2].clone().applyQuaternion(b.getWorldQuaternion(Q())).multiplyScalar(D.len[2] * 0.7)).applyMatrix4(Wi).sub(G.palmC); };
  const m = tip('Thumb').add(tip('Index')).multiplyScalar(0.5), c0 = { k: m.dot(G.K), d: m.dot(G.D), n: m.dot(G.N) };
  const R = { k: [c0.k - 0.02, c0.k + 0.02], d: [c0.d - 0.02, c0.d + 0.025], n: [c0.n - 0.02, c0.n + 0.025], pitch, roll, i1: [-30, 30], is: [-12, 12], i2: [-35, 35], i3: [-30, 30], t1: [-25, 25], ts: [-25, 25], tr: [-20, 20], t2: [-30, 30], t3: [-35, 35], lift };
  const keys = Object.keys(R), S = { k: 1e-3, d: 1e-3, n: 1e-3 };
  const fine = new Set(['Thumb2', 'Thumb3', 'Index2', 'Index3']);
  const freeV = new Uint8Array(H.count); H.tris.forEach(t => { if (/^(Mid|Ring|Pinky)/.test(t.part)) t.v.forEach(i => { freeV[i] = 1; }); });
  const ev = (x, step = 0.0015) => {
    setF(fingersOf(G, base, bank.bones, x, hg)); const M = stoneM(G, x), inv = GR.handWorld(G).multiply(M).invert();
    const r = C.readParts(H, inv, stoneSDF, { step, parts: fine }), th = r.Thumb3, ix = r.Index3;
    // the lowest skin of the whole hand against the board the stone will stand on
    let low = Infinity, free = Infinity; C.posed(H, inv).forEach((p, i) => { low = Math.min(low, p.y); if (freeV[i]) free = Math.min(free, p.y); }); low += STONE.h; free += STONE.h;
    let ap = Math.abs(Math.atan2(th.at[2], th.at[0]) - Math.atan2(ix.at[2], ix.at[0])) / DEG; if (ap > 180) ap = 360 - ap;
    const deep = Math.min(...Object.values(r).map(v => v.d)), hgt = Math.max(Math.abs(th.at[1]), Math.abs(ix.at[1])), rim = Math.min(Math.hypot(th.at[0], th.at[2]), Math.hypot(ix.at[0], ix.at[2]));
    // the pad, not the nail or the finger's side, does the touching: the stone lies on each tip bone's pad side
    const padOn = (f, pad) => { const b = G.digits[f].bones[2], d = V(0, 0, 0).applyMatrix4(inv.clone().invert()).sub(b.getWorldPosition(V())), q = b.getWorldQuaternion(Q()), al = G.digits[f].along[2].clone().applyQuaternion(q); d.addScaledVector(al, -d.dot(al)).normalize(); return d.dot(pad.clone().applyQuaternion(q)); };
    const pt = padOn('Thumb', hg.thumbPad), pi = padOn('Index', hg.indexPad);
    let eff = 0; for (const k of keys) if (!S[k] && k !== 'pitch' && k !== 'roll') eff += x[k] * x[k];
    const mm = 1000, cost = 4 * (Math.abs(th.d * mm + 0.15) + Math.abs(ix.d * mm + 0.15)) + 40 * Math.max(0, -0.5 - deep * mm) + 0.25 * Math.max(0, 172 - ap) + 1.5 * Math.max(0, hgt * mm - 2) + 3 * Math.max(0, 9.5 - rim * mm)
      + 6 * Math.max(0, (clear - low) * mm) + 3 * Math.max(0, (2 * STONE.h + over - free) * mm) + 12 * Math.max(0, 0.75 - pt) + 12 * Math.max(0, 0.75 - pi) + 0.0012 * eff + 0.02 * Math.abs(x.roll);
    return { x, cost, th: th.d * mm, ix: ix.d * mm, deep: deep * mm, ap, hgt: hgt * mm, rim: rim * mm, low: low * mm, free: free * mm, pt, pi, eff: Math.sqrt(eff) };
  };
  let rs = seed; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647, cl = (k, v) => Math.max(R[k][0], Math.min(R[k][1], v));
  const pool = []; for (let i = 0; i < n; i++) pool.push(ev(Object.fromEntries(keys.map(k => [k, R[k][0] + (i % 2 ? 0.25 + 0.5 * rnd() : rnd()) * (R[k][1] - R[k][0])])), 0.004)); pool.sort((a, b) => a.cost - b.cost);
  const done = []; for (const s0 of pool.slice(0, keep)) { let cur = ev(s0.x); for (const st of [6, 3, 1.5, 0.7, 0.3]) { let mv = true, g = 0; while (mv && g++ < 25) { mv = false; for (const k of keys) for (const sg of [-1, 1]) { const e = ev({ ...cur.x, [k]: cl(k, cur.x[k] + sg * st * (S[k] || 1)) }); if (e.cost < cur.cost - 1e-5) { cur = e; mv = true; } } } } done.push(cur); }
  done.sort((a, b) => a.cost - b.cost); const best = done[0], q = fingersOf(G, base, bank.bones, best.x, hg); setF(q); const M = stoneM(G, best.x);
  return { best, others: done.slice(1).map(d => +d.cost.toFixed(2)), fingers: q, M, hold: C.stoneHold(H, GR.handWorld(G).multiply(M).invert(), stoneSDF) };
}
