// Animation bench, Commons Village: pick a body, pick a Booca All Sports motion, tune it live, and swap
// between the Commons Village character (78-bone rig) and Booca's own figure (66 bones) doing the same
// tuned motion. Booca All Sports: code Apache 2.0; motions, muscle data and figure CC BY 4.0.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { decodeClip, rigInfo, createRetargeter, bakeTarget, bakeSource } from './retarget.js';

const $ = id => document.getElementById(id);
const gltfLoader = () => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); return l; };
const SITE = 'https://bars-engine.vercel.app';
const CHAR_MANIFEST = SITE + '/live/sect-courts/foundry/characters/';
// Booca's figure, its texture and the 12 clips are read from the Booca All Sports repo at one pinned
// commit. prepare.py can also copy them beside this page (booca/, data/clips/); a local copy wins
// when it is there, the pinned upstream URL is the fallback.
const BOOCA_UPSTREAM = 'https://raw.githubusercontent.com/marcohildebrandmh-ops/booca-all-sports/4ec5f4f528a3f688fd6c84f0b18520c9e5e98cc6/app/a/';
const UPSTREAM_PATH = rel => rel.replace(/^booca\//, 'muskel/').replace(/^data\/clips\//, 'clips/');
let localAssets = null; // one probe decides for all: a local copy set comes from prepare.py, complete
async function assetUrl(rel) {
  if (localAssets === null) {
    try { localAssets = (await fetch('./data/clips/sprint.bin', { method: 'HEAD' })).ok; } catch (e) { localAssets = false; }
  }
  return localAssets ? './' + rel : BOOCA_UPSTREAM + UPSTREAM_PATH(rel);
}

// The Commons Village cast (the six vsix round-2 residents that stand in the live world) and other
// bodies in the game on the same 78-bone rig. Heights and yaw follow the live character manifest and
// the role-clips bench (people.js).
const CHARS = [
  { key: 'vsix-joiner', name: 'Joiner', role: 'Village joiner', file: 'vsix-joiner.glb', yaw: 270, height: 1.72 },
  { key: 'vsix-tea', name: 'Tea keeper', role: 'Village tea keeper', file: 'vsix-tea.glb', yaw: 270, height: 1.62 },
  { key: 'vsix-seed', name: 'Seed keeper', role: 'Village seed keeper', file: 'vsix-seed.glb', yaw: 270, height: 1.68 },
  { key: 'vsix-lamp', name: 'Lamp keeper', role: 'Village lamp keeper', file: 'vsix-lamp.glb', yaw: 270, height: 1.78 },
  { key: 'vsix-gate', name: 'Gate keeper', role: 'Village gate keeper', file: 'vsix-gate.glb', yaw: 270, height: 1.70 },
  { key: 'vsix-road', name: 'Road traveler', role: 'Village road traveler', file: 'vsix-road.glb', yaw: 270, height: 1.66 },
  { key: 'tripo-warrior', name: 'Warrior', role: 'Player body', file: 'warrior_character_3d_model_v2.glb', yaw: 0, height: 1.70 },
  { key: 'wendell', name: 'Wendell', role: 'Game Master', url: SITE + '/live/wendell-gm-figure-001/wendell.glb', yaw: 0, height: 1.74 },
  { key: 'sect-woman-b', name: 'Sect woman B', role: 'Sect cultivator', file: 'sect-woman-b.glb', yaw: 270, height: 1.66 },
  { key: 'door-lean-man', name: 'Yun', role: 'Door body', file: 'door-lean-man.glb', yaw: 270, height: 1.74 },
];
const TAG = { 'Verified': 3, 'Partly backed': 2, 'Calculated': 1 };
const MARK = { 3: '●', 2: '◐', 1: '○' };

const state = { char: CHARS[0], motion: null, figure: 'commons', speed: 1, size: 1, offset: 0, loop: true, playing: true, elapsed: 0, ended: false };
let MOTIONS = [], BONE_MAP = null;
const setMsg = t => { const m = $('msg'); m.textContent = t || ''; m.hidden = !t; };

// ---------- three.js stage ----------
let renderer = null, scene, camera, controls, clock, floor;
const targetMixer = new THREE.AnimationMixer(new THREE.Object3D());
let booca = null;            // { scene, info, hips, mixer, action, holder }
let current = null;          // loaded character { def, holder, figure, rig, boneCount, mixer, action }
const charCache = new Map();

function stand(gltf, height, yawDeg) {
  const figure = cloneSkinned(gltf.scene);
  figure.rotation.y = yawDeg * Math.PI / 180; figure.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(figure), h = box.getSize(new THREE.Vector3()).y || 1, k = height / h;
  const holder = new THREE.Group(); holder.add(figure); holder.scale.setScalar(k); figure.position.y -= box.min.y;
  let boneCount = 0;
  figure.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; } if (o.isSkinnedMesh) boneCount = Math.max(boneCount, o.skeleton.bones.length); });
  return { holder, figure, scale: k, boneCount };
}

function initStage() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x222b28);
  scene.fog = new THREE.Fog(0x222b28, 9, 20);
  camera = new THREE.PerspectiveCamera(34, 1, 0.05, 60);
  camera.position.set(0.9, 1.45, 3.7);
  const hemi = new THREE.HemisphereLight(0xfff3dc, 0x2c3a34, 1.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe8c4, 2.4); sun.position.set(3, 6, 4); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -4; sun.shadow.camera.right = 4; sun.shadow.camera.top = 5; sun.shadow.camera.bottom = -2; sun.shadow.bias = -0.001; scene.add(sun);
  const rim = new THREE.DirectionalLight(0x9fc3ff, 0.6); rim.position.set(-3, 3, -4); scene.add(rim);
  floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0x33413b, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.1, 64), new THREE.MeshBasicMaterial({ color: 0xb89a5a, transparent: true, opacity: 0.35 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setAnimationLoop(frame);
  } catch (e) {
    renderer = null; setMsg('This browser has 3D graphics switched off: ' + e.message);
  }
  camera.aspect = 1; controls = new OrbitControls(camera, renderer ? renderer.domElement : $('stage'));
  controls.target.set(0, 0.95, 0); controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 1.7; controls.maxDistance = 8; controls.minPolarAngle = 0.25; controls.maxPolarAngle = Math.PI * 0.52;
  controls.update();
  if (renderer) $('stage').prepend(renderer.domElement);
  clock = new THREE.Clock();
}

// ---------- data ----------
async function loadJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }

async function loadBoocaFigure() {
  const gltf = await gltfLoader().loadAsync(await assetUrl('booca/muskel.glb'));
  const scene3 = gltf.scene;
  const tex = await new THREE.TextureLoader().loadAsync(await assetUrl('booca/muskel_c.webp'));
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
  scene3.traverse(o => {
    if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; o.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0 }); }
  });
  scene3.visible = false; scene.add(scene3);
  const info = rigInfo(scene3);
  const mixer = new THREE.AnimationMixer(scene3);
  booca = { scene: scene3, info, hips: info.byName.m_Hips, mixer, action: null, clip: null };
}

async function loadCharacter(def) {
  if (charCache.has(def.key)) return charCache.get(def.key);
  const gltf = await gltfLoader().loadAsync(def.url || CHAR_MANIFEST + def.file);
  const st = stand(gltf, def.height, def.yaw);
  st.holder.scale.setScalar(1); st.figure.updateMatrixWorld(true);
  const rig = createRetargeter(st.figure, booca.scene, BONE_MAP.map, BONE_MAP.hips.source, BONE_MAP.hips.target);
  st.holder.scale.setScalar(st.scale); st.holder.updateMatrixWorld(true);
  const missing = Object.values(BONE_MAP.map).filter(n => !rig.T.byName[n]);
  if (missing.length) console.warn(def.key + ': bones not found on this rig', missing);
  const out = { def, ...st, rig, mixer: new THREE.AnimationMixer(st.figure), action: null, clip: null, motionKey: null };
  st.holder.visible = false; scene.add(st.holder);
  charCache.set(def.key, out);
  return out;
}

// ---------- baking and playback ----------
function setAction(mixer, oldAction, clip) {
  if (oldAction) { const c = oldAction.getClip(); oldAction.stop(); mixer.uncacheClip(c); }
  const a = mixer.clipAction(clip);
  a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
  return a;
}

function bake() {
  const m = state.motion; if (!m || !current || !booca) return;
  const clip = m.clipData, size = state.size;
  current.clip = bakeTarget(current.rig, clip, size);
  current.motionKey = m.key + '|' + size;
  current.action = setAction(current.mixer, current.action, current.clip);
  booca.clip = bakeSource(booca.info, clip, size);
  booca.action = setAction(booca.mixer, booca.action, booca.clip);
  applyActive();
}

function applyActive() {
  if (booca) booca.scene.visible = state.figure === 'booca';
  if (current) current.holder.visible = state.figure === 'commons';
}

function duration() { return state.motion ? state.motion.seconds : 1; }

function clipTime() {
  const d = duration(), raw = state.offset * d + state.elapsed;
  if (state.loop) return { t: ((raw % d) + d) % d, ended: false };
  if (raw >= d) return { t: d, ended: true };
  return { t: raw, ended: false };
}

function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  if (state.playing && !state.ended && state.motion) {
    state.elapsed += dt * state.speed;
    if (!state.loop && state.offset * duration() + state.elapsed >= duration()) { state.elapsed = duration() * (1 - state.offset); state.ended = true; updatePlayButton(); }
  }
  const { t, ended } = clipTime();
  if (current) {
    if (state.figure === 'commons') { current.mixer.setTime(t); current.holder.updateMatrixWorld(true); }
    else if (booca) { booca.mixer.setTime(t); booca.scene.updateMatrixWorld(true); }
  }
  // HUD time
  const tm = $('mTime'); if (state.motion) tm.textContent = `${t.toFixed(1)} / ${duration().toFixed(1)} s` + (ended ? ' · ended' : '');
  // camera follows the body's hips
  let hip = null;
  if (state.figure === 'booca' && booca) hip = new THREE.Vector3().setFromMatrixPosition(booca.hips.matrixWorld);
  else if (current) hip = new THREE.Vector3().setFromMatrixPosition(current.rig.T.byName.Hip.matrixWorld);
  if (hip && controls) {
    const want = new THREE.Vector3(hip.x, 0.95 * (state.figure === 'booca' ? 1 : (current.def.height / 1.7)), hip.z);
    const d = want.clone().sub(controls.target), k = 1 - Math.exp(-dt * 7);
    controls.target.addScaledVector(d, k); camera.position.addScaledVector(d, k);
  }
  if (controls) controls.update();
  if (renderer) renderer.render(scene, camera);
}

function resize() {
  if (!renderer) return;
  const r = $('stage').getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}

// ---------- UI ----------
function updateHud() {
  const m = state.motion, d = state.char;
  if (m) {
    $('mName').textContent = m.name; $('mSport').textContent = m.sport;
    const tag = TAG[m.label]; $('mLabel').textContent = m.label; $('mLabel').className = 'pill t-' + tag;
  }
  $('figName').textContent = state.figure === 'booca' ? 'Booca figure' : `Commons Village · ${d.name}`;
  const bones = state.figure === 'booca' ? 66 : (current ? current.boneCount : 78);
  $('figState').textContent = state.figure === 'booca'
    ? 'Figure: Booca (66 bones)'
    : `Figure: ${d.name} (${bones} bones)`;
  $('swap').textContent = state.figure === 'booca' ? `Show ${d.name} · Commons rig (${current ? current.boneCount : 78} bones)` : 'Show Booca figure (66 bones)';
  document.querySelectorAll('#chars button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === d.key ? 'true' : 'false'));
  document.querySelectorAll('#moves button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === (m && m.key) ? 'true' : 'false'));
}
function updatePlayButton() {
  $('play').textContent = state.playing && !state.ended ? 'Pause' : 'Play';
  $('play').setAttribute('aria-pressed', state.playing && !state.ended ? 'true' : 'false');
}
function updateLoopButton() {
  $('loop').textContent = state.loop ? 'Loop: on' : 'Loop: off';
  $('loop').setAttribute('aria-pressed', state.loop ? 'true' : 'false');
}

function buildUi() {
  const chars = $('chars');
  for (const c of CHARS) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.k = c.key; b.textContent = c.name; b.title = c.role;
    b.setAttribute('aria-pressed', 'false');
    b.onclick = () => pickCharacter(c);
    chars.append(b);
  }
  const moves = $('moves');
  for (const m of MOTIONS) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.k = m.key;
    b.innerHTML = `<small class="t-${TAG[m.label]}">${MARK[TAG[m.label]]} ${m.label} · ${m.sport}</small><br>${m.name}`;
    b.setAttribute('aria-pressed', 'false');
    b.onclick = () => pickMotion(m);
    moves.append(b);
  }
  $('swap').onclick = () => { state.figure = state.figure === 'commons' ? 'booca' : 'commons'; applyActive(); updateHud(); };
  $('play').onclick = () => {
    if (state.ended || (!state.loop && clipTime().ended) || (!state.loop && state.offset * duration() + state.elapsed >= duration() - 1e-4)) { state.elapsed = 0; state.ended = false; state.playing = true; }
    else state.playing = !state.playing;
    updatePlayButton();
  };
  $('loop').onclick = () => { state.loop = !state.loop; if (state.loop) { state.ended = false; updatePlayButton(); } updateLoopButton(); };
  $('speed').oninput = e => { state.speed = +e.target.value; $('speedOut').textContent = state.speed.toFixed(2) + '×'; };
  $('size').oninput = e => {
    state.size = +e.target.value; $('sizeOut').textContent = state.size.toFixed(2) + '×';
    bake();
  };
  $('offset').oninput = e => {
    state.offset = Math.min(100, Math.max(0, +e.target.value)) / 100; $('offsetOut').textContent = Math.round(state.offset * 100) + '%';
    state.elapsed = 0; state.ended = false; updatePlayButton();
  };
  updateLoopButton(); updatePlayButton();
}

async function pickCharacter(def) {
  if (def.key === state.char.key && current) return;
  state.char = def; updateHud();
  setMsg(`Loading ${def.name}…`);
  try {
    const c = await loadCharacter(def);
    if (state.char.key !== def.key) return; // a later tap won
    if (current) current.holder.visible = false;
    current = c; applyActive(); bake(); updateHud();
    setMsg('');
  } catch (e) {
    console.error(e); setMsg(`Load failed for ${def.name}: ${e.message}`);
  }
}

function pickMotion(m) {
  state.motion = m; state.elapsed = 0; state.ended = false; state.playing = true;
  updatePlayButton(); bake(); updateHud();
}

async function main() {
  initStage();
  window.addEventListener('resize', resize); resize();
  try {
    const [motions, boneMap] = await Promise.all([loadJson('./data/motions.json'), loadJson('./bone-map.json')]);
    BONE_MAP = boneMap; MOTIONS = motions.motions;
    buildUi();
    state.motion = MOTIONS[0]; updateHud();
    await loadBoocaFigure();
    const def = state.char;
    setMsg('Loading…');
    const [c] = await Promise.all([loadCharacter(def), ...MOTIONS.map(async m => {
      const r = await fetch(await assetUrl(m.file));
      if (!r.ok) throw new Error(m.file + ' ' + r.status);
      m.clipData = decodeClip(await r.arrayBuffer());
    })]);
    current = c; applyActive(); bake(); updateHud(); updatePlayButton();
    setMsg('');
  } catch (e) {
    console.error(e); setMsg('The bench stopped: ' + e.message);
  }
}
main();
