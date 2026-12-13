// The cultivation characters as a walking traveller (coaching walk round 2, 2026-11-05; Wendell's steer on
// cw-walk-look-1: "we want to start using the cultivation characters that we're modeling and not the placeholder
// characters"). The figure is built in the page, exactly as the review preview builds it (make/ is a copy of the shells
// preview, /mnt/project-files/3d-build/cultivation-shells-4-preview, accessories round 4): a UBC Regular body, its
// shells and its accessories, all skinned to its bones. The walk is drawn the way the preview draws its 'step' pose: by
// aiming the limbs (figure.js aim), here with the stride's phase running, and the feet kept on the ground.
//
// motion: "clips" (the clip bank, Wendell 2026-12-13: "Build the clip bank") plays the shared library instead
// (sect/cult/clipbank.js: Idle_Loop at rest, Walk_Loop when moving, its rate following the ground covered so the feet do
// not skate), and act(name) plays any of its 46 clips once. Until the library has loaded, or if it cannot, the drawn walk
// above carries on. The default, "hand", is the drawn walk alone.
import * as THREE from "three";
import * as M from "./make/mix.js";
import * as FG from "./make/figure.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = b => b.getWorldPosition(V());

// who: 'f' (her) or 'm' (him); outfit: a parts.json outfit key. The bodies are the preview's two.
export const BODIES = {
  f: { gender: "f", build: "average", skin: 4, height: 1.66 },
  m: { gender: "m", build: "average", skin: 3, height: 1.75 },
};
let REG = null;

/* Superseded 2026-12-13 (Wendell: "Swap them all now"): every walker is a Foundry standard body now
   (foundry/standard-figure.js), moved by the shared library clips. The cultivation figure below stays, labeled, for
   comparison: ?figure=cult on a page, or figure: "cult" from a page, builds it as before. Outfits, looks, builds, skins
   and hair belong to the cultivation figure only; a standard body wears its own clothes. */
export function whichFigure(asked = null) {
  let q = null; try { q = new URLSearchParams(location.search).get("figure"); } catch (e) { /* no page */ }
  return (q || asked) === "cult" ? "cult" : "standard"; // the same test as foundry/standard-figure.js figureAsked
}
// key: a manifest key, for a page that wants a particular standard body (the arcade's visitors)
async function standardWalker({ who = "f", outfit = "B2", key = null } = {}) {
  const SF = await import("../../foundry/standard-figure.js");
  const F = await SF.makeStandardFigure({ who, key }), holder = F.holder, bank = F.bank;
  bank.playNow("Idle_Loop", { fade: 0.01 }); bank.update(0);
  const WALK = SF.CLIPSPEED.Walk_Loop * F.stature / SF.HEIGHT, JOG = SF.CLIPSPEED.Jog_Fwd_Loop * F.stature / SF.HEIGHT;
  let last = null, acting = null;
  return {
    holder, X: { F }, who, outfit, stride: 2 * WALK, foundry: true, key: F.key, motion: "clips", bank,
    act(name, opts = {}) { acting = name; return bank.play(name, { loop: false, fade: 0.2, ...opts }); },
    // moving: walking this frame. The clip follows the ground the holder covers, so the feet do not skate; above a jog's
    // pace the jog plays (a page that only walks never reaches it).
    update(dt, moving) {
      const here = holder.position.clone(), d = last ? Math.hypot(here.x - last.x, here.z - last.z) : 0; last = here;
      if (acting && bank.current === acting && bank.finished) acting = null;
      if (F.root.position.lengthSq()) { F.root.position.set(0, 0, 0); F.root.updateMatrixWorld(true); } // a hand pose (the farm's hoe) may have lifted it
      const sp = dt > 0 ? d / dt : 0, want = !moving ? "Idle_Loop" : sp > 2.3 ? "Jog_Fwd_Loop" : "Walk_Loop";
      if (!acting && bank.current !== want) { if (bank.has(want)) bank.playNow(want, { fade: 0.2 }); else bank.play(want, { fade: 0.2 }); }
      const own = bank.current === "Walk_Loop" ? WALK : bank.current === "Jog_Fwd_Loop" ? JOG : 0;
      bank.update(dt, own && sp > 0 ? THREE.MathUtils.clamp(sp / own, 0.6, 1.6) : own ? 1 : undefined);
    },
    dispose() { holder.removeFromParent(); },
  };
}
/* who/outfit pick the figure. A page that needs its own clothes (the Arcade's street clothes) passes `outfitDef`, an outfit
   of parts.json's shape, registered under the key `outfit`; `build` (slight|average|broad), `skin` (a ramp index) and
   `hairColor` (a hex) set the body and hair; every other part is parts.json's. */
// look: the mirror's pick (hj-comb-look-1): { build, skin, height, hair } over the body's defaults; hair is one of crop, loose, bob, lowbun, tail, twin, braid, topknot (omitted: the robe's own hair). An explicit `build` or `skin` wins over `look`.
export async function makeWalker({ who = "f", outfit = "B2", outfitDef = null, build = null, skin = null, hairColor = null, underwrap = false, look = {}, motion = "hand", figure = null, key = null } = {}) {
  if (whichFigure(figure) === "standard") return standardWalker({ who, outfit, key });
  if (!REG) REG = await fetch(new URL("./make/parts.json", import.meta.url)).then(r => r.json());
  const reg = outfitDef || hairColor ? { ...REG, outfits: outfitDef ? { ...REG.outfits, [outfit]: outfitDef } : REG.outfits, hairColor: hairColor || REG.hairColor } : REG;
  const X = await M.build({ ...BODIES[who], ...look, ...(build ? { build } : {}), ...(skin != null ? { skin } : {}), direction: outfit[0], outfit, underwrap }, reg);
  const F = X.F;
  // the body under the clothes is not drawn while it walks, so a thigh cannot show through the skirt (mix.js
  // legsInMotion, worked out at the preview's stride); it stays hidden at rest too, where the cloth covers it
  FG.pose(F, "step"); M.legsInMotion(X, true); FG.pose(F, "stand");
  const holder = new THREE.Group(); holder.add(F.root);
  F.root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
  holder.updateMatrixWorld(true);
  const groundY = F.root.position.y; // the stand pose's own grounding (lowest body point on the floor)
  const ankle0 = Math.min(holder.worldToLocal(wp(F.bones.ankleL)).y, holder.worldToLocal(wp(F.bones.ankleR)).y);
  const hipL = holder.worldToLocal(wp(F.bones.hipL)).y - ankle0; // leg length, for the stride

  const { f, l } = F.fr, dn = V(0, -1, 0), q = new THREE.Quaternion();
  const toW = d => d.applyQuaternion(q);
  const aim = (name, child, d) => FG.aim(F, name, child, toW(d));
  let phase = 0, amt = 0, last = null, rested = true;

  // one frame of the stride. ph: 0..2pi, the left leg passing under the body at 0 and forward at pi/2. a: 0 stands
  // (the fit pose every garment is cut in), 1 walks.
  function gait(ph, a) {
    FG.resetPose(F); holder.updateMatrixWorld(true); holder.getWorldQuaternion(q);
    for (const [s, sg, off] of [["L", 1, 0], ["R", -1, Math.PI]]) {
      const p = ph + off, sw = Math.sin(p), lift = Math.max(0, Math.cos(p));       // lift: the swing half, foot coming through
      const thigh = a * 0.34 * sw;                                                   // the preview's step: 0.42 forward, 0.26 back
      const shin = thigh - a * (0.62 * lift * lift + 0.06);                         // the knee folds as the foot comes through
      const arm = -a * 0.2 * sw;                                                     // each arm swings against its own leg
      aim("shoulder" + s, "elbow" + s, V().copy(dn).addScaledVector(l, sg * 0.29).addScaledVector(f, 0.03 + arm));
      aim("elbow" + s, "wrist" + s, V().copy(dn).addScaledVector(l, sg * 0.16).addScaledVector(f, 0.24 + arm * 1.3));
      aim("hip" + s, "knee" + s, V().copy(dn).addScaledVector(l, sg * 0.045).addScaledVector(f, thigh));
      aim("knee" + s, "ankle" + s, V().copy(dn).addScaledVector(l, sg * 0.03).addScaledVector(f, shin));
    }
    // the planted foot stays on the ground: the lower ankle sits where the standing ankles sat
    const lo = Math.min(holder.worldToLocal(wp(F.bones.ankleL)).y, holder.worldToLocal(wp(F.bones.ankleR)).y);
    F.root.position.y = groundY - (lo - ankle0); F.root.updateMatrixWorld(true);
  }
  gait(0, 0);
  const STRIDE = 2 * 2 * hipL * 0.32; // metres per full cycle (two steps)

  // the clip bank, when asked for: it takes over once the library is in
  const WALK_SPEED = 1.35 * F.stature / 1.75; // m/s Walk_Loop covers at rate 1 (cultwalk.js's CLIPSPEED, for this figure's height)
  let bank = null, clipsOn = false, acting = null; // acting: the clip act() is playing through
  if (motion === "clips") {
    try {
      const CB = await import("../../sect/cult/clipbank.js");
      bank = CB.cultBank(F, { holder, ground: groundY });
      bank.play("Idle_Loop", { fade: 0.01 }).then(() => { clipsOn = true; }).catch(e => console.warn("walker: library clips unavailable, the drawn walk stays", e));
    } catch (e) { console.warn("walker: the clip bank did not load, the drawn walk stays", e); }
  }

  return {
    holder, X, who, outfit, stride: STRIDE,
    // dt: seconds; moving: whether the traveller is walking this frame. The stride advances by the ground covered,
    // so the feet do not skate.
    get motion() { return clipsOn ? "clips" : "hand"; },
    bank,
    // play one library clip through (a bow, a strike, a fall), then go back to standing or walking. Resolves when it starts.
    act(name, opts = {}) {
      if (!bank) return Promise.reject(new Error("this walker was made without the clip bank (motion: \"clips\")"));
      acting = name; return bank.play(name, { loop: false, fade: 0.2, ...opts });
    },
    update(dt, moving) {
      const here = holder.position.clone(); const d = last ? Math.hypot(here.x - last.x, here.z - last.z) : 0; last = here;
      if (clipsOn) {
        if (acting && bank.current === acting && bank.finished) acting = null;
        const want = moving ? "Walk_Loop" : "Idle_Loop";
        if (!acting && bank.current !== want) bank.play(want, { fade: 0.2 });
        const sp = dt > 0 ? d / dt : 0, rate = bank.current === "Walk_Loop" ? THREE.MathUtils.clamp(sp / WALK_SPEED, 0.6, 1.5) : 1;
        bank.update(dt, rate); rested = false;
        return;
      }
      amt += ((moving ? 1 : 0) - amt) * Math.min(1, dt * (moving ? 6 : 4));
      if (moving) phase += (d / STRIDE) * Math.PI * 2;
      else if (amt > 0.02) phase += dt * 2.4;                                         // finish the step as it stops
      if (!moving && amt < 0.004) { if (rested) return; amt = 0; phase = 0; rested = true; } // at rest the pose holds; turning the holder turns it whole
      else rested = false;
      gait(phase, amt);
    },
    dispose() { holder.removeFromParent(); M.dispose(X); },
  };
}
