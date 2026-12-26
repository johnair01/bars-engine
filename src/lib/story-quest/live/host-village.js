import { mountQuest } from './play.js';
const json = u => fetch(u, { cache: 'no-store' }).then(r => r.json()), D = new URL('.', import.meta.url).pathname, key = 'oq';
const hash = new RegExp('[#&]' + key + '=([^&]+)').exec(location.hash);
const ready = new Promise(ok => { const t = setInterval(() => { if (window.__ready && window.PAT && window.__PATSCENE && window.__PATSCENE.avatar) { clearInterval(t); ok(); } }, 200); });
const [quest, binding] = await Promise.all([json(D + 'quest.json'), json(D + 'village.binding.json'), ready]);
const W = window.__PATSCENE, world = window.__world, zone = () => window.__adventure.state().zone, path = id => { const t = world.reach.things.find(x => x.id === id); if (t) t.act(); };
window.__quest = await mountQuest({
  THREE: W.THREE, scene: W.scene, camera: W.cam, renderer: { domElement: document.querySelector('#stage canvas:not(#minimap)') }, rig: W.rig, avatar: () => W.avatar,
  person: id => W.figs[id] && W.figs[id].position, groundAt: () => 0, zone, busy: () => document.body.classList.contains('talking'),
  figure: id => W.figs[id], go: (page, save) => { location.href = D + page + '#oq=' + save + '&from=village'; },
  // The village aims its own camera every frame unless one of its fixed views is on, so a talk turns that on and steps out of it after.
  hold: on => { if (on) window.__setCam({ fov: W.cam.aspect > 1.6 ? 75 : 60, position: W.cam.position.toArray(), target: W.cam.getWorldDirection(new W.THREE.Vector3()).add(W.cam.position).toArray() }); else { const v = world.reach.things.find(x => x.kind === 'view'); if (v) v.act(); } },
  travel: z => path(z === 'forest' ? 'forest-gate' : zone() === 'home' ? 'home-return' : 'forest-return')
}, quest, binding, { save: hash && hash[1], onChange: (_, t) => { history.replaceState(null, '', location.pathname + location.search + '#' + key + '=' + t); if (window.__quest && window.__quest.finished) document.body.classList.add('oq-done'); } });
// The village opens its own BAR sheet after a moment. It waits until this quest is done.
setInterval(() => { const b = document.body.classList; if (!b.contains('oq-done') && b.contains('sheet')) window.PAT.closeSheet(); }, 120);
window.__world2 = { avatar: () => W.avatar, input: world.controls.input, kind: 'village' }; window.__questReady = true;
