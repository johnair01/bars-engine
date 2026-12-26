import { boot } from '/live/commons-shared-foundation-001/kernel.js';
import { mountQuest } from './play.js';
const json = u => fetch(u, { cache: 'no-store' }).then(r => r.json()), key = 'oq';
const hash = new RegExp('[#&]' + key + '=([^&]+)').exec(location.hash);
const [api, quest, binding] = await Promise.all([boot('/live/commons-shared-foundation-001/composition.json', { overlayUrl: '/live/commons-shared-foundation-001/registry-overlay.json' }), json('./quest.json'), json('./commons.binding.json')]);
window.__quest = await mountQuest({
  THREE: api.T, scene: api.scene, camera: api.cam, renderer: api.renderer, rig: api.rig, avatar: () => api.walker.A,
  person: id => { const n = api.npcs.get(id); return n && n.A.position; },
  groundAt: (x, z) => api.W.groundAt(x, z), busy: () => !!api.talking(), tight: () => !!api.insideBuilding()
}, quest, binding, { save: hash && hash[1], onChange: (_, t) => { const o = location.hash.slice(1).split('&').filter(x => x && !x.startsWith(key + '=')); history.replaceState(null, '', '#' + [...o, key + '=' + t].join('&')); if (window.__quest && window.__quest.finished) document.body.classList.add('oq-done'); } });
window.__world2 = { avatar: () => api.walker.A, input: api, kind: 'commons' }; window.__questReady = true;
