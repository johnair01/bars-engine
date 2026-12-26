import { mountQuest } from './play.js';
const json = u => fetch(u, { cache: 'no-store' }).then(r => r.json()), D = new URL('.', import.meta.url).pathname, key = 'oq';
const hash = new RegExp('[#&]' + key + '=([^&]+)').exec(location.hash);
const ready = new Promise(ok => { const t = setInterval(() => { if (window.__ready && window.PAT && window.__PATSCENE && window.__PATSCENE.avatar) { clearInterval(t); ok(); } }, 200); });
const [quest, binding] = await Promise.all([json(D + 'quest.json'), json(D + 'village.binding.json'), ready]);
const W = window.__PATSCENE, world = window.__world, zone = () => window.__adventure.state().zone, path = id => { const t = world.reach.things.find(x => x.id === id); if (t) t.act(); };
window.__quest = await mountQuest({
  THREE: W.THREE, scene: W.scene, camera: W.cam, renderer: { domElement: document.querySelector('#stage canvas:not(#minimap)') }, rig: W.rig, avatar: () => W.avatar,
  person: id => W.figs[id] && W.figs[id].position, groundAt: () => 0, zone, busy: () => document.body.classList.contains('talking'),
  travel: z => path(z === 'home' ? 'home-gate' : z === 'forest' ? 'forest-gate' : zone() === 'home' ? 'home-return' : 'forest-return')
}, quest, binding, { save: hash && hash[1], onChange: (_, t) => { history.replaceState(null, '', location.pathname + location.search + '#' + key + '=' + t); if (window.__quest && window.__quest.finished) document.body.classList.add('oq-done'); } });
// The village opens its own BAR sheet after a moment. It waits until this quest is done.
setInterval(() => { const b = document.body.classList; if (!b.contains('oq-done') && b.contains('sheet')) window.PAT.closeSheet(); }, 120);
window.__world2 = { avatar: () => W.avatar, input: world.controls.input, kind: 'village' }; window.__questReady = true;
