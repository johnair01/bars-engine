// The clip bank's page: pick who, pick a clip, and every figure in the row plays it. Cultivation figures go through
// walker.js's bank (sect/cult/clipbank.js cultBank), figures on the shared NPC skeleton through core.js loadPortable's bank.
// Since 2026-12-13 the standard bodies are the character model and the cultivation figure is superseded: "Everyone" is the
// ten standard bodies, and the two cultivation figures are listed last, labeled, for comparison.
// @ui-bible ui-aesthetic-sheet003-controls-b (each clip is a shared plain button, a ub-button ub-chip, outside the scene)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as core from './core.js';
import { makeWalker } from '../between/cult/walker.js';
import { names as libNames, isLoop } from '../sect/cult/clipbank.js';

const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const holdAt = q.has('t') ? +q.get('t') : null;

const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace; $('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xcfdbe0);
scene.add(new THREE.HemisphereLight(0xf3ead6, 0x55606a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(3, 6, 5); scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshLambertMaterial({ color: 0xb9c4a6 }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);
function size() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', size); size();

const man = await core.manifest();
const npcs = man.characters.filter(c => c.adapter);
const label = { f: 'Cultivation figure (woman), superseded', m: 'Cultivation figure (man), superseded' };
const choices = [['all', 'Everyone'], ...npcs.map(c => [c.key, c.label || c.name || c.key]), ['f', label.f], ['m', label.m]];
for (const [v, t] of choices) $('who').add(new Option(t, v));
const wantWho = q.get('who') || 'all';
$('who').value = choices.some(c => c[0] === wantWho) ? wantWho : 'all';

let row = [], clip = q.get('clip') || 'Idle_Loop', gen = 0;
const loopFor = name => isLoop(name) || $('repeat').checked;

async function makeOne(key) {
  if (key === 'f' || key === 'm') {
    const W = await makeWalker({ who: key, motion: 'clips', figure: 'cult' }), F = W.X.F;
    const turn = -Math.atan2(F.fr.f.x, F.fr.f.z); // face +z, as player-body.js does
    if (Math.abs(turn) > 1e-3) { F.root.rotation.y = turn; F.fr.f.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn); F.fr.l.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn); F.root.updateMatrixWorld(true); }
    return { key, holder: W.holder, bank: W.bank, dispose: () => W.dispose() };
  }
  const P = await core.loadPortable(key, key.startsWith('door-elder') ? 1.62 : 1.7);
  if (!P.bank) throw new Error(key + ' has no clip bank');
  return { key, holder: P.holder, bank: P.bank, dispose: () => P.holder.removeFromParent() };
}

async function lineUp() {
  const my = ++gen; row.forEach(r => r.dispose()); row = [];
  const v = $('who').value, keys = v === 'all' ? npcs.map(c => c.key) : v.split(',');
  $('msg').textContent = 'Loading ' + keys.length + (keys.length > 1 ? ' figures…' : ' figure…');
  const made = [];
  for (const k of keys) { try { made.push(await makeOne(k)); } catch (e) { console.warn(e); $('msg').textContent = k + ': ' + e.message; } if (my !== gen) { made.forEach(r => r.dispose()); return; } }
  const gap = 1.0; made.forEach((r, i) => { r.holder.position.set((i - (made.length - 1) / 2) * gap, 0, 0); scene.add(r.holder); });
  row = made;
  const w = Math.max(2, made.length * gap);
  camera.position.set(0, 1.4, Math.max(4, w * 1.15)); controls.target.set(0, 0.9, 0); controls.update();
  await play(clip);
}

async function play(name) {
  clip = name; for (const b of $('clips').children) b.setAttribute('aria-pressed', b.dataset.clip === name);
  $('msg').textContent = name + ': baking…';
  const t0 = performance.now();
  const done = await Promise.allSettled(row.map(r => r.bank.play(name, { loop: loopFor(name), fade: 0.2 })));
  const bad = done.filter(d => d.status === 'rejected'); bad.forEach(d => console.warn(d.reason));
  $('msg').textContent = `${name} on ${row.length - bad.length} of ${row.length} figures` + (bad.length ? ' (' + bad[0].reason.message + ')' : '') + ` · ${Math.round(performance.now() - t0)} ms`;
  if (holdAt != null) { for (const r of row) r.bank.update(holdAt - 0.0001, 1); window.__held = true; }
  document.body.dataset.ready = '1';
}

for (const n of await libNames()) { const b = document.createElement('button'); b.type = 'button'; b.className = 'ub-button ub-chip'; b.textContent = n.replace(/_/g, ' '); b.dataset.clip = n; b.onclick = () => play(n); $('clips').appendChild(b); }
$('who').onchange = lineUp; $('repeat').onchange = () => play(clip);
await lineUp();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  if (holdAt == null) for (const r of row) r.bank.update(dt);
  renderer.render(scene, camera);
});
