// Ajian Motion clips carried onto sect bodies by the bridge (kit ajian-motion/bridge, ticket cmy1rms9j0pv39o99l9i1tr4m).
// Each body has its own pack, <file>.ajian.json, made by bridge.py from one recipe file. Engine: Ajian-Motion/ajian-motion@2a2ae27, MIT.
import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadGLB, stand } from '/live/sect-courts/foundry/core.js'; import { fixArms } from '/live/sect-courts/foundry/arm-skin.js';
const C = '/live/sect-courts/foundry/characters/', B = { 'Sect Woman B': 'sect-woman-b', 'Sect Woman C': 'sect-woman-c', 'Sect man': 'sect-man-a', 'Warrior': 'warrior_character_3d_model_v2', 'Female warrior': 'female_warrior_3d_model' };
const MOVES = { 'Wave': 'Ajian_Wave', 'Walk': 'Ajian_Walk', 'Run': 'Ajian_Run', 'Idle': 'Ajian_Idle' };
const $ = id => document.getElementById(id), U = new URLSearchParams(location.search); for (const [s, o] of [['body', B], ['clip', MOVES]]) for (const k in o) $(s).add(new Option(k, k));
if (U.get('body')) $('body').value = U.get('body'); if (U.get('clip')) $('clip').value = U.get('clip');
let R, blind = ''; try { R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); } catch (e) { blind = ' 3D graphics are off in this browser: ' + e.message + '.'; R = { domElement: document.createElement('canvas'), setPixelRatio() {}, setSize() {}, render() {}, setAnimationLoop() {} }; } document.body.prepend(R.domElement); R.setPixelRatio(Math.min(2, devicePixelRatio));
const S = new THREE.Scene(); S.background = new THREE.Color(0xd3d8dc); S.add(new THREE.HemisphereLight(0xffffff, 0x9a8a70, 1.7)); const sun = new THREE.DirectionalLight(0xfff1d8, 2.2); sun.position.set(2, 4, 4); S.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshBasicMaterial({ color: 0xbfc5c9 })); floor.rotation.x = -Math.PI / 2; S.add(floor);
const cam = new THREE.PerspectiveCamera(30, 1, .05, 50), ctl = new OrbitControls(cam, R.domElement); let side = U.has('side'), paused = U.has('t'), now = null, turn = 0;
const room = () => Math.max(200, innerHeight - $('bar').offsetHeight);
function frame() { const a = innerWidth / room(), d = 4.6 * Math.max(1, .62 / a); ctl.target.set(0, .86, 0); cam.position.set(side ? d : 0, 1.05, side ? 0 : d); ctl.update(); }
function size() { R.setSize(innerWidth, room()); cam.aspect = innerWidth / room(); cam.updateProjectionMatrix(); frame(); } addEventListener('resize', size); size();
const face = gltf => { const o = n => gltf.scene.getObjectByName(n).getWorldPosition(new THREE.Vector3()); gltf.scene.updateMatrixWorld(true); const d = o('L_ToeBase').sub(o('L_Foot')).add(o('R_ToeBase').sub(o('R_Foot'))); return -Math.atan2(d.x, d.z) * 180 / Math.PI; };
const packs = {};
// read one clip from a bridge pack: x, y, z of each turn (w is worked out), the hip's place, and the bones held still
export function ajianClip(j, name) {
  const c = j.clips.find(x => x.name === name); if (!c) throw Error('its pack has no such move');
  const raw = j.raw ||= Uint8Array.from(atob(j.data), x => x.charCodeAt(0)).buffer, n = c.frames, times = Array.from({ length: n }, (_, i) => i * c.seconds / (n - 1));
  const q = new Int16Array(raw, c.q, n * c.bones.length * 3), p = new Float32Array(raw.slice(c.p, c.p + n * 12)), tr = [];
  c.bones.forEach((o, k) => { const v = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const x = q[(k * n + i) * 3] / 32767, y = q[(k * n + i) * 3 + 1] / 32767, z = q[(k * n + i) * 3 + 2] / 32767; v.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], i * 4); } tr.push(new THREE.QuaternionKeyframeTrack(o + '.quaternion', times, v)); });
  for (const o in c.pose) tr.push(new THREE.QuaternionKeyframeTrack(o + '.quaternion', [0, c.seconds], [...c.pose[o], ...c.pose[o]]));
  tr.push(new THREE.VectorKeyframeTrack(c.hip + '.position', times, Array.from(p))); const clip = new THREE.AnimationClip(name, c.seconds, tr); clip.userData = { speed: c.speed, loop: 'speed' in c }; return clip;
}
async function show() {
  const me = ++turn, b = $('body').value, m = $('clip').value; $('msg').textContent = 'Loading ' + b; window.READY = false;
  try {
    const { gltf } = await loadGLB(C + B[b] + '.glb'), f = stand(gltf, 1.7, face(gltf)), j = await (packs[b] ||= fetch('./' + B[b] + '.ajian.json').then(r => { if (!r.ok) throw Error('no pack for this body'); return r.json(); })), clip = ajianClip(j, MOVES[m]);
    const fx = fixArms(f.figure); if (me !== turn) return; if (now) S.remove(now.f.holder); S.add(f.holder); const mix = new THREE.AnimationMixer(f.figure), act = mix.clipAction(clip); if (!clip.userData.loop) { act.setLoop(THREE.LoopRepeat); } act.play(); now = { f, mix, clip };
    if (U.has('t')) mix.setTime(+U.get('t') * clip.duration);
    $('msg').textContent = b + ', ' + m.toLowerCase() + (clip.userData.loop ? ': on the spot; in the game it covers ' + (clip.userData.speed * 1.7).toFixed(2) + ' m a second.' : ': ' + clip.duration.toFixed(1) + ' seconds, then again.') + (blind || ' Drag to turn.'); window.RESULT = { ok: true, arm: fx.changed, tracks: clip.tracks.length }; window.READY = true;
  } catch (e) { $('msg').textContent = 'Could not show ' + b + ' doing ' + m + ': ' + e.message; window.RESULT = { error: e.message }; window.READY = true; }
}
$('body').onchange = $('clip').onchange = show; $('side').onclick = () => { side = !side; $('side').textContent = side ? 'Turn to the front' : 'Turn to the side'; frame(); }; $('stop').onclick = () => { paused = !paused; $('stop').textContent = paused ? 'Play' : 'Pause'; };
const clock = new THREE.Clock(); R.setAnimationLoop(() => { const d = Math.min(.05, clock.getDelta()); if (!paused && now) now.mix.update(d); R.render(S, cam); }); show();
