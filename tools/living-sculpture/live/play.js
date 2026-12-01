// The playable page for look lsr-slice1-look-4: Vesper in the A2 set with the skirt bones, orbit with a finger or
// the mouse, and the buttons play the poses and clips the stills were shot from.
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
const $ = s => document.querySelector(s), msg = t => { $('#msg').textContent = t; };
await new Promise(r => { const k = () => window.READY ? r() : setTimeout(k, 50); k(); });
const { R, scene, THREE } = window.LSC;
Object.assign(globalThis, { DR_SPLIT: 'a2trou2.glb', DR_RECIPES: await (await fetch('recipes.json')).json() });
R.setPixelRatio(Math.min(2, devicePixelRatio)); R.domElement.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;touch-action:none';
const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
// the whole figure fits a phone held upright: the camera stands back by the screen's narrowness
const farView = () => { const k = Math.max(1, 0.75 / (innerWidth / innerHeight)); cam.position.set(1.15 * k, 0.75 + 0.3 * k, 2.9 * k); oc.target.set(0, 0.72, 0); oc.update(); };
const oc = new OrbitControls(cam, R.domElement); oc.enableDamping = true; oc.minDistance = 0.6; oc.maxDistance = 12;
const fit = () => { R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', fit); fit(); farView();
msg('Loading Vesper and the A2 set…'); await LSC.load('DR'); msg('');
let mode = 'stand', t = 0, busy = false, last = performance.now(), dirty = true;
const set = async m => { mode = m; t = 0; dirty = true; document.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m)); };
document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => set(b.dataset.m));
$('#near').onclick = () => { cam.position.set(0.25, 1.5, 1.1); oc.target.set(0, 1.38, 0); oc.update(); };
$('#far').onclick = farView;
async function step() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!busy) { busy = true; try {
    if (mode === 'walk') { t = (t + dt / 1.1) % 1; await LSC.clip('Walk_Loop', t); }
    else if (mode === 'kneel') { if (t < 1 || dirty) { t = Math.min(1, t + dt / 2.2); await LSC.clip('Fixing_Kneeling', t); } }
    else if (dirty) LSC.pose(mode);
    dirty = false;
  } catch (e) { msg(String(e)); } busy = false; }
  oc.update(); R.render(scene, cam); requestAnimationFrame(step);
}
set('stand'); step();
