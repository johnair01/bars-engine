// Foundry playtest harness (T2.2). One entry point: startHarness({ env, mount, ui, character }). An experiment supplies only the
// environment (see ENV below) and the page's controls; the harness brings the Three.js scene, a Foundry character with its Idle, Walk
// and Jog clips, the walker's movement, gravity and Jump, the follow/orbit camera with pitch, zoom and wall collision, and the touch
// controls. Nothing in ../core.js or /sect/heaven/move.js is edited: both are imported, as Bare Mountain does.
//
// ENV (everything an experiment supplies):
//   { id, label,
//     bounds: { x0, x1, z0, z1 },                      metres, y up, +z forward at heading 0
//     spawn: { x, z, heading },                        heading in radians, 0 faces +z
//     radius: 0.35,  stepUp: 0.36,  figureHeight: 1.7, optional
//     speeds: { walk, run },                           optional, metres per second
//     groundAt(x, z) -> y, or -Infinity off the ground
//     blocked(x, z, y) -> true when a body at (x, z) with feet at y overlaps a wall or post
//     camBoxes: [{ x, z, hw, hd, c: 1, s: 0, y0, y1 }]  the solids the camera must not pass through (move.js's box shape)
//     build(THREE, scene) -> void                      adds the environment's meshes to the scene
//     landmarks: [{ id, x, z, r }]                     optional, for the traversal checks
//   }
// UI: { base, knob, jump, camMode, hud } elements the page owns (see t2/index.html for the markup and styles).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { manifest, CHAR_BASE, loadGLB, stand, bakeShared, measure } from '../core.js';
import { MOVE, CAM, vertical, motion, cameraRig } from '/sect/heaven/move.js';
import { attachControls } from './controls.js';

export const DEFAULTS = { walk: 1.6, run: 4.0, radius: 0.35, stepUp: 0.36, figureHeight: 1.7, fixedDt: 1 / 60 };
export const HARNESS_VERSION = '2026-12-01.2';
// Jump animation, tuned against move.js physics (about 0.65 s in the air, apex 0.74 m). The library's Jump clips are long (Start 1.33 s,
// Land 1.27 s), so Start is sped up and begun past its crouch (the body is already leaving the ground), and Land is a short cross-fade.
export const JUMP = { startFrom: 0.28, startScale: 2.0, landScale: 2.4, landHold: 0.32, fade: 18, landDip: 0.045, dipSecs: 0.14 };

export async function startHarness({ env, mount, ui, character = 'tripo-warrior' }) {
  const D = { ...DEFAULTS, ...env, speeds: { walk: DEFAULTS.walk, run: DEFAULTS.run, ...(env.speeds || {}) } };
  const state = { errors: [], mode: 'follow', ready: false };

  // ---- scene ---------------------------------------------------------------------------------------------------
  const R = new THREE.WebGLRenderer({ antialias: true }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.setSize(innerWidth, innerHeight);
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.outputColorSpace = THREE.SRGBColorSpace; mount.appendChild(R.domElement);
  R.domElement.style.touchAction = 'none';
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xc9d4d8); scene.fog = new THREE.Fog(0xc9d4d8, 60, 160);
  scene.add(new THREE.HemisphereLight(0xeef2f4, 0x8a7a62, 1.6), new THREE.AmbientLight(0xffffff, 0.5));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.2); sun.position.set(-18, 40, 14); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; scene.add(sun);
  env.build(THREE, scene);

  const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
  const orbit = new OrbitControls(cam, R.domElement); orbit.enableDamping = true; orbit.enablePan = false;
  orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; // one finger drags the view (yaw and pitch), two fingers zoom (set below)
  addEventListener('resize', () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });

  // ---- the character, loaded one way (core.js) -----------------------------------------------------------------
  const man = (await manifest()).characters.find(c => c.key === character); if (!man) throw new Error('no Foundry character ' + character);
  const { gltf, bytes } = await loadGLB(CHAR_BASE + man.file), fig = stand(gltf, D.figureHeight, man.yaw || 0), clips = Object.fromEntries(gltf.animations.map(a => [a.name, a]));
  let bake = null; if (man.adapter) { bake = await bakeShared(fig, man.adapter, ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land']); bake.clips.forEach(c => clips[c.name] = c); }
  const mixer = new THREE.AnimationMixer(fig.figure), act = {};
  for (const [k, n] of [['idle', 'Idle_Loop'], ['walk', 'Walk_Loop'], ['run', 'Jog_Fwd_Loop']]) if (clips[n]) { act[k] = mixer.clipAction(clips[n]); act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  for (const [k, n] of [['jstart', 'Jump_Start'], ['jloop', 'Jump_Loop'], ['jland', 'Jump_Land']]) if (clips[n]) { const a = act[k] = mixer.clipAction(clips[n]); a.setEffectiveWeight(0); if (k !== 'jloop') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } a.play(); a.paused = k !== 'jloop'; }
  const provenance = { harness: HARNESS_VERSION, character: { key: man.key, label: man.label, file: man.file, sha256: man.sha256, origin: man.origin, adapter: man.adapter, bytes },
    asset: measure(gltf), clipsPlaying: Object.keys(act), clipSource: man.adapter ? 'shared Universal Animation Library (/sect/cult/ual.glb) baked onto this rig by core.js bakeShared' : 'the file\'s own clips',
    bake: bake && bake.report, env: { id: env.id, label: env.label } };
  const A = fig.holder, sp = D.spawn;
  const walker = { A, speed: 0, heading: sp.heading || 0, w: { idle: 1, walk: 0, run: 0, jstart: 0, jloop: 0, jland: 0 }, jump: { phase: 'ground', t: 0, landT: 9 }, blocked: 0, falls: 0, falling: null };
  A.position.set(sp.x, D.groundAt(sp.x, sp.z), sp.z); A.rotation.y = walker.heading; scene.add(A);

  // ---- input and camera ---------------------------------------------------------------------------------------
  const input = { keys: new Set(), stick: null, jump: false };
  const controls = attachControls(input, { base: ui.base, knob: ui.knob, jump: ui.jump, extras: [ui.camMode].filter(Boolean) });
  const rig = cameraRig(cam, orbit, { boxes: [D.camBoxes || []], groundAt: D.groundAt });
  // Zoom is the harness's own. move.js's cameraRig reads the player's zoom back only when the camera is farther than its arm
  // (`r > rig.arm + 0.05`), so a wheel or a pinch toward the figure is thrown away and the view can never come closer than the start.
  // Shared code stays as it is (proposal in the spec); the harness turns OrbitControls' zoom off and sets rig.dist from the wheel and from two fingers.
  orbit.enableZoom = false;
  const zoom = f => { rig.dist = Math.min(CAM.max, Math.max(CAM.min, rig.dist / f)); };
  R.domElement.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  const fingers = new Map(); let pinch0 = 0;
  const span = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  R.domElement.addEventListener('pointerdown', e => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) pinch0 = span(); });
  R.domElement.addEventListener('pointermove', e => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { const s = span(); if (pinch0 > 8 && s > 8) { zoom(s / pinch0); pinch0 = s; } } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) R.domElement.addEventListener(t, e => { fingers.delete(e.pointerId); pinch0 = 0; });
  rig.yaw = walker.heading + Math.PI; rig.pitch = 0.32; rig.free = false;
  const setMode = m => { state.mode = m; if (ui.camMode) ui.camMode.textContent = m === 'follow' ? 'Follow' : 'Orbit'; };
  if (ui.camMode) { ui.camMode.addEventListener('click', () => setMode(state.mode === 'follow' ? 'orbit' : 'follow')); setMode('follow'); }

  // ---- one fixed step of the walker: dir is a world direction (length 0..1) --------------------------------------
  const R_ = D.radius, UP = D.stepUp;
  function slide(P, ux, uz, k) {
    const ok = (x, z) => !D.blocked(x, z, P.y) && D.groundAt(x, z) - P.y <= UP && D.groundAt(x, z) > -Infinity, nx = P.x + ux * k, nz = P.z + uz * k;
    if (ok(nx, nz)) { P.x = nx; P.z = nz; return 'free'; }
    if (ok(nx, P.z)) { P.x = nx; return 'slide'; }
    if (ok(P.x, nz)) { P.z = nz; return 'slide'; }
    return 'blocked';
  }
  function step(dt, dir, running) {
    const w = walker, P = A.position, m = motion(A), mag = Math.min(1, Math.hypot(dir.x, dir.z));
    const cap = running ? D.speeds.run : D.speeds.walk, want = mag < 0.05 ? 0 : cap * (running ? 1 : Math.max(mag, 0.6));
    w.speed += (want - w.speed) * Math.min(1, dt * (want > w.speed ? MOVE.accel : MOVE.decel));
    if (mag >= 0.05) {
      const ux = dir.x / mag, uz = dir.z / mag; if (slide(P, ux, uz, w.speed * dt) !== 'free') w.blocked += dt;
      const h = Math.atan2(ux, uz); let d = h - w.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); w.heading += d * Math.min(1, dt * 12);
    }
    const wasAir = m.air, jumped = input.jump; vertical(A, input, dt, D.groundAt(P.x, P.z));
    if (!wasAir && m.air && !jumped) w.falling = P.y; if (wasAir && !m.air && w.falling != null) { if (w.falling - P.y > 0.4) w.falls++; w.falling = null; }
    A.rotation.y = w.heading;
    // jump phases: takeoff -> rise (Jump_Start) -> fall (Jump_Loop) -> landing (Jump_Land) -> ground. A fall off an edge goes straight to the loop.
    const J = w.jump, one = k => { const a = act[k]; if (a) { a.reset(); a.paused = false; a.play(); } };
    if (!wasAir && m.air) { J.phase = m.vy > 0 ? 'rise' : 'fall'; J.t = 0; J.landT = 9; if (J.phase === 'rise' && act.jstart) { one('jstart'); act.jstart.time = act.jstart.getClip().duration * JUMP.startFrom; act.jstart.timeScale = JUMP.startScale; } }
    if (wasAir && !m.air) { J.phase = 'ground'; J.landT = 0; if (act.jland) { one('jland'); act.jland.timeScale = JUMP.landScale; } }
    if (m.air) { J.t += dt; if (J.phase === 'rise' && m.vy <= 0) J.phase = 'fall'; } else J.landT += dt;
    const landing = !m.air && J.landT < JUMP.landHold, air = m.air || landing;
    const moving = w.speed > 0.15, run = moving && running, loc = air ? 0 : 1;
    const tw = { idle: moving ? 0 : loc, walk: moving && !run ? loc : 0, run: run ? loc : 0, jstart: m.air && J.phase === 'rise' ? 1 : 0, jloop: m.air && J.phase === 'fall' ? 1 : 0, jland: landing ? 1 : 0 };
    for (const k in tw) if (act[k]) { w.w[k] += (tw[k] - w.w[k]) * Math.min(1, dt * (k.startsWith('j') ? JUMP.fade : 8)); act[k].setEffectiveWeight(w.w[k]); }
    if (act.walk) act.walk.timeScale = Math.max(0.3, w.speed / D.speeds.walk); if (act.run) act.run.timeScale = Math.max(0.3, w.speed / D.speeds.run);
    // a small dip as the feet land, on the figure's height only
    const dip = !m.air && J.landT < JUMP.dipSecs ? JUMP.landDip * Math.sin(Math.PI * J.landT / JUMP.dipSecs) : 0; A.scale.y = fig.scale * (1 - dip);
    mixer.update(dt); if (D.afterStep) D.afterStep(h, dt); return { air: m.air }; // afterStep gets the handle `h` from module scope (added by Embodied Harvest 001)
  }
  // the player's direction: keys or stick, turned by the camera's bearing
  function playerDir() {
    let sx = (input.keys.has('d') || input.keys.has('arrowright') ? 1 : 0) - (input.keys.has('a') || input.keys.has('arrowleft') ? 1 : 0);
    let sy = (input.keys.has('w') || input.keys.has('arrowup') ? 1 : 0) - (input.keys.has('s') || input.keys.has('arrowdown') ? 1 : 0);
    if (input.stick) { sx += input.stick.x; sy += input.stick.y; }
    const L = Math.hypot(sx, sy); if (L > 1) { sx /= L; sy /= L; }
    const a = Math.atan2(cam.position.x - orbit.target.x, cam.position.z - orbit.target.z), fx = -Math.sin(a), fz = -Math.cos(a);
    return { dir: { x: fx * sy - fz * sx, z: fz * sy + fx * sx }, running: input.keys.has('shift') || Math.hypot(sx, sy) > 0.85 };
  }

  // ---- the loop: fixed 1/60 s steps of real time, so a phone drawing 12 frames a second still covers the ground ----
  const clock = new THREE.Clock(); let frames = 0, owed = 0;
  const hud = () => { const P = A.position, lm = (D.landmarks || []).find(l => Math.hypot(P.x - l.x, P.z - l.z) <= l.r); if (ui.hud) ui.hud.textContent = `${lm ? lm.id : 'open ground'} · ${P.y.toFixed(1)} m · ${state.mode}`; };
  function frame() {
    const raw = clock.getDelta(), dt = Math.min(raw, 1 / 20); frames++;
    owed = Math.min(owed + raw, 0.25); const { dir, running } = D.lockMove && D.lockMove() ? { dir: { x: 0, z: 0 }, running: false } : playerDir();
    while (owed >= D.fixedDt) { step(D.fixedDt, dir, running); owed -= D.fixedDt; }
    if (state.mode === 'orbit') rig.hands = 0; // orbit: the camera stays where the player put it; follow turns it behind a moving figure
    rig.update({ position: A.position, rotation: { y: walker.heading + Math.PI }, userData: A.userData }, dt, walker.speed);
    hud(); R.render(scene, state.shotCam || cam);
  }
  R.setAnimationLoop(frame);
  const fps = ms => new Promise(res => { const f0 = frames, t0 = performance.now(); setTimeout(() => res(+((frames - f0) * 1000 / (performance.now() - t0)).toFixed(1)), ms); });

  // ---- checks the browser runner asks of the page ----------------------------------------------------------------
  const teleport = (x, z, heading) => { const P = A.position; P.set(x, D.groundAt(x, z), z); motion(A).air = false; walker.speed = 0; walker.blocked = 0; walker.falls = 0; if (heading != null) walker.heading = A.rotation.y = heading;
    rig.yaw = walker.heading + Math.PI; rig.pivotY = null; rig.arm = rig.dist; };
  // pixels the figure changes on screen: the same frame drawn with and without it, compared inside its projected box
  function renderProof() {
    const gl = R.getContext(), box = new THREE.Box3().setFromObject(A), pts = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z).project(cam));
    const W = R.domElement.width, H = R.domElement.height, px = v => (v + 1) / 2;
    const x0 = Math.max(0, Math.floor(Math.min(...pts.map(p => px(p.x))) * W)), x1 = Math.min(W, Math.ceil(Math.max(...pts.map(p => px(p.x))) * W));
    const y0 = Math.max(0, Math.floor(Math.min(...pts.map(p => px(p.y))) * H)), y1 = Math.min(H, Math.ceil(Math.max(...pts.map(p => px(p.y))) * H));
    const w = x1 - x0, h = y1 - y0; if (w < 4 || h < 4) return { visible: false, reason: 'the figure projects outside the frame', w, h };
    const grab = () => { R.render(scene, cam); const b = new Uint8Array(w * h * 4); gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    A.visible = true; const a = grab(); A.visible = false; const b = grab(); A.visible = true;
    let diff = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) diff++;
    return { visible: diff > 200, changedPixels: diff, boxPx: [w, h], share: +(diff / (w * h)).toFixed(3) };
  }
  // the pose, as the world turns of four limb bones, so a clip that plays is told from one that does not
  const poseKeys = Object.keys(fig.bones).filter(n => /thigh|calf|upperarm|forearm|Hip/i.test(n)).slice(0, 12);
  const pose = () => { fig.figure.updateMatrixWorld(true); return poseKeys.map(n => fig.bones[n].getWorldQuaternion(new THREE.Quaternion()).toArray()); };
  const poseDelta = (a, b) => a.reduce((s, q, i) => s + (1 - Math.abs(q[0] * b[i][0] + q[1] * b[i][1] + q[2] * b[i][2] + q[3] * b[i][3])), 0);

  const h = { env: D, state, bones: fig.bones, JUMP, input, controls, scene, cam, orbit, rig, walker, step, fps, teleport, renderProof, pose, poseDelta, provenance, act, setMode, renderer: R,
    get frames() { return frames; }, slide, dispose() { R.setAnimationLoop(null); controls.dispose(); R.dispose(); } };
  h.fig = fig; h.mixer = mixer; h.THREE = THREE; // additive hooks for experiments (Embodied Harvest 001): env.afterStep(h, dt), env.lockMove(), state.shotCam
  window.__h = h; state.ready = true; document.body.dataset.ready = '1';
  return h;
}
