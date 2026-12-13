// The clip bank: every figure plays every clip of the shared library (the Quaternius Universal Animation Library, CC0,
// ual.glb beside this file, 46 clips) by name. Wendell, 2026-12-13: "The thing I've failed to leverage is having all the
// models have access to all the animations", then "Build the clip bank".
//
// The two retargets already existed; each page asked for one to seven clips. The bank puts one door in front of both:
//   - the cultivation figure (mix.js build: the player in Heaven, the gate walk and the Between) goes through clips.js,
//     which poses the figure from the library skeleton every frame;
//   - a figure on the shared NPC skeleton (Tripo, Vesper A2: the door figures, the sect figures, the warriors) goes
//     through the Foundry's bakeShared (foundry/core.js, adapter 'ual-tripo'), which bakes a clip for a THREE.AnimationMixer.
// Nothing is baked or sampled until a clip is asked for; a baked clip is kept for every copy of the same file.
//
//   const bank = cultBank(F, { holder })            // F: a built cultivation figure; holder: the group it moves in
//   const bank = foundryBank(fig, 'ual-tripo', { key: file, mixer })   // fig: core.js stand()'s result, before it plays
//   await bank.names()          -> the library's clip names
//   await bank.play(name, { loop, fade, then, rate })  // crossfades in; a one-shot (loop false) goes on to `then` when it ends
//   bank.update(dt)             // advances and poses the figure (a foundry bank advances its mixer)
//   bank.current                // the clip playing now
// A foundry bank also answers bank.clip(name) -> Promise<THREE.AnimationClip>, for a page that drives its own mixer.
import * as THREE from 'three';
// clips.js (and the cultivation figure it reads, which needs three-mesh-bvh) loads only when a cultivation bank asks for it,
// so a page that only has NPCs needs no more than 'three' and 'three/addons/' in its import map
let CL = null;
const clipsJs = async () => CL || (CL = await import('./clips.js'));

export const UAL_URL = new URL('ual.glb', import.meta.url).href;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = o => o.getWorldPosition(V());

let libP = null;
// the library, loaded once per page for every cultivation figure
export function library() { return libP || (libP = clipsJs().then(m => m.loadLib(UAL_URL))); }
export async function names() { return Object.keys((await library()).clips); }

// is a clip a loop? The library names its loops *_Loop; everything else plays once.
export const isLoop = name => /_Loop$/.test(name);

// ---- the cultivation figure ----------------------------------------------------------------------------------------
// opts.holder: the group the figure moves in (it is lifted out of the world while a pose is worked out, the way kneel.js
// fits its seat, because clips.js reads world turns). opts.ground: the root's height at the stand (walker.js groundY);
// opts.pin(name): keep the lower ankle where the standing ankles were, for that clip (default: none; measured 2026-12-13, the
// clips' own hip height keeps the soles on the ground through Walk_Loop, 0.8 to 2.2 cm, where pinning the ankle put the toes
// 4 cm under it, and the jog's flight steps need the lift).
export function cultBank(F, opts = {}) {
  const top = opts.holder || F.root;
  let U = null, CR = null, loading = null, groundY = opts.ground ?? F.root.position.y, ankle0 = null;
  const st = { cur: null, t: 0, prev: null, pt: 0, ploop: true, k: 1, fadeS: 0.25, loop: true, then: null, rate: 1, done: false };

  function inPlace(fn) {
    // lifted out by unlinking its parent for the moment (not parent.remove), so the scene's child order and events are untouched
    const par = top.parent, p = top.position.clone(), e = top.rotation.clone(), s = top.scale.clone();
    top.parent = null;
    top.position.set(0, 0, 0); top.quaternion.identity(); top.scale.set(1, 1, 1); top.updateMatrixWorld(true);
    try { return fn(); }
    finally { top.parent = par; top.position.copy(p); top.rotation.copy(e); top.scale.copy(s); top.updateMatrixWorld(true); }
  }
  const lowAnkle = () => Math.min(wp(F.bones.ankleL).y, wp(F.bones.ankleR).y);

  // the library loads once; the retarget is built at the first frame, after the page has turned the figure (player-body.js
  // turns its root to face +z after the walker is made, and clips.js reads the figure's forward when it is built)
  function ready() { return loading || (loading = library().then(lib => { U = lib; return bank; })); }
  function build() {
    inPlace(() => {
      const save = Object.fromEntries(Object.entries(F.bones).map(([k, b]) => [k, b.quaternion.clone()])), hp = F.bones.hips.position.clone(), ry = F.root.position.y;
      CR = CL.retarget(F, U); // poses the figure at rest to read it
      F.root.position.y = groundY; F.root.updateMatrixWorld(true); ankle0 = lowAnkle();
      for (const k in save) F.bones[k].quaternion.copy(save[k]); F.bones.hips.position.copy(hp); F.root.position.y = ry; F.root.updateMatrixWorld(true);
    });
  }

  const at = (name, t, loop) => loop ? t % U.clips[name].duration : Math.min(t, U.clips[name].duration - 1e-3);

  const bank = {
    kind: 'cultivation', F,
    get current() { return st.cur; },
    get ready() { return !!U; },
    get finished() { return st.done; },
    load: ready,
    names,
    duration: name => U ? U.clips[name]?.duration ?? 0 : 0,
    // the groundY the figure stands at; walker.js moves it as the stand changes
    setGround(y) { groundY = y; },
    async play(name, { loop = isLoop(name), fade = 0.25, then = null, rate = 1, phase = null } = {}) {
      if (!U) await ready(); // once the library is in, a play takes effect at once (a frame loop can call it and update in one go)
      if (!U.clips[name]) throw new Error('the library has no clip ' + name);
      if (name === st.cur && loop) { st.rate = rate; return; }
      if (st.cur) { st.prev = st.cur; st.pt = st.t; st.ploop = st.loop; st.k = 0; st.fadeS = Math.max(1e-3, fade); }
      // a loop that takes over from a loop keeps its phase, so a walk does not restart its stride
      st.t = phase != null ? phase * U.clips[name].duration : st.cur && loop && st.loop ? (st.t / U.clips[st.cur].duration % 1) * U.clips[name].duration : 0;
      Object.assign(st, { cur: name, loop, then, rate, done: false });
    },
    // the figure's pose for this frame; dt in seconds. rate scales the clip (a walk follows the ground covered).
    update(dt, rate = st.rate) {
      if (!U || !st.cur) return false;
      if (!CR) build();
      st.t += dt * rate;
      const d = U.clips[st.cur].duration;
      if (!st.loop && st.t >= d) {
        st.done = true;
        if (st.then) { const n = st.then; st.then = null; bank.play(n, { fade: st.fadeS }); return bank.update(0); }
      }
      if (st.prev) { st.pt += dt; st.k = Math.min(1, st.k + dt / st.fadeS); if (st.k >= 1) st.prev = null; }
      const pin = opts.pin ?? (() => false);
      inPlace(() => {
        let P = CR.poseOf(st.cur, at(st.cur, st.t, st.loop));
        if (st.prev) P = CR.blend(CR.poseOf(st.prev, at(st.prev, st.pt, st.ploop)), P, st.k * st.k * (3 - 2 * st.k));
        CR.apply(P);
        F.root.position.y = groundY; F.root.updateMatrixWorld(true);
        if (pin(st.cur)) { F.root.position.y = groundY - (lowAnkle() - ankle0); F.root.updateMatrixWorld(true); }
        F.mesh.skeleton.update();
      });
      return true;
    },
  };
  return bank;
}

// ---- a figure on the shared NPC skeleton ---------------------------------------------------------------------------
// fig: foundry/core.js stand()'s result, taken before anything plays on it (its bones are read as the rest pose).
// opts.key: the file the figure came from (clips baked for one copy serve every copy of that file); opts.mixer: the
// page's own mixer on fig.figure, if it has one.
const baked = new Map(); // key + adapter -> Map(name -> Promise<AnimationClip>)
const readyAll = new Map(); // key + adapter -> Map(name -> AnimationClip), the same clips once their bakes are done
export function foundryBank(fig, adapter, opts = {}) {
  const bones = []; fig.figure.traverse(o => { if (o.isBone) bones.push(o); });
  const rest = bones.map(b => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
  const cacheKey = (opts.key || fig.figure.uuid) + '|' + adapter;
  if (!baked.has(cacheKey)) baked.set(cacheKey, new Map());
  const cache = baked.get(cacheKey);
  const mixer = opts.mixer || new THREE.AnimationMixer(fig.figure);
  let core = null, act = null, token = 0, then = null;
  const st = { cur: null, done: false };

  // bake with the figure at its rest pose and out of the world (bakeShared measures in the file's own frame), then put back
  // whatever the mixer had posed
  async function bake(name) {
    core = core || await import('../../foundry/core.js');
    await core.loadUal(); // loaded before the figure is touched, so no frame poses it while the library comes in
    const now = bones.map(b => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
    const par = fig.holder.parent, p = fig.holder.position.clone(), e = fig.holder.rotation.clone();
    fig.holder.parent = null; // out of the world for the bake (see cultBank's inPlace)
    fig.holder.position.set(0, 0, 0); fig.holder.rotation.set(0, 0, 0);
    bones.forEach((b, i) => { b.position.copy(rest[i][0]); b.quaternion.copy(rest[i][1]); b.scale.copy(rest[i][2]); });
    try { const r = await core.bakeShared(fig, adapter, [name]); if (!r.clips[0]) throw new Error('the library has no clip ' + name); return r.clips[0]; }
    finally {
      bones.forEach((b, i) => { b.position.copy(now[i][0]); b.quaternion.copy(now[i][1]); b.scale.copy(now[i][2]); });
      fig.holder.parent = par; fig.holder.position.copy(p); fig.holder.rotation.copy(e); fig.holder.updateMatrixWorld(true);
    }
  }
  // bakes run one at a time: each poses the figure, so two at once would read each other's poses
  let queue = Promise.resolve();
  function clip(name) {
    if (!cache.has(name)) { const p = queue.then(() => bake(name)); queue = p.catch(() => {}); cache.set(name, p); p.then(c => ready.set(name, c), () => cache.delete(name)); }
    return cache.get(name);
  }
  // name -> AnimationClip once baked, shared by every copy of the file like the cache: playNow() starts these in the same frame
  if (!readyAll.has(cacheKey)) readyAll.set(cacheKey, new Map());
  const ready = readyAll.get(cacheKey);
  mixer.addEventListener('finished', ev => {
    if (!act || ev.action !== act) return;
    st.done = true;
    if (then) { const n = then; then = null; bank.play(n); }
  });

  const bank = {
    kind: 'foundry', fig, mixer,
    get current() { return st.cur; },
    get finished() { return st.done; },
    async names() { core = core || await import('../../foundry/core.js'); return Object.keys((await core.loadUal()).clips); },
    clip,
    // clips the page already baked for this figure (loadPortable's Walk and Idle), so they are not baked twice
    adopt(clips) { for (const c of clips) { if (!cache.has(c.name)) cache.set(c.name, Promise.resolve(c)); if (!ready.has(c.name)) ready.set(c.name, c); } },
    // whether a clip is baked, so playNow can start it this frame
    has(name) { return ready.has(name); },
    async play(name, opts = {}) {
      const my = ++token; await clip(name);
      if (my !== token) return; // a later play won
      bank.playNow(name, opts, my);
    },
    // the same as play, for a clip already baked (has(name)): it starts at once, with no wait, so a page that poses a figure
    // once (a seat at a table) sees the pose in the frame it asked for it
    playNow(name, { loop = isLoop(name), fade = 0.25, then: next = null, rate = 1 } = {}, my = ++token) {
      const c = ready.get(name); if (!c) throw new Error('not baked yet: ' + name);
      token = my;
      const a = mixer.clipAction(c);
      a.setEffectiveTimeScale(rate);
      if (a === act && loop) return;
      a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop;
      a.setEffectiveWeight(1).play();
      if (act && act !== a) a.crossFadeFrom(act, fade, false);
      act = a; then = next; st.cur = name; st.done = false;
    },
    // rate: the playing clip's speed this frame (a walk that follows the ground covered); left out, it stays as it was
    update(dt, rate) { if (act && rate != null) act.setEffectiveTimeScale(rate); mixer.update(dt); return true; },
  };
  return bank;
}
