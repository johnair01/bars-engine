import { boot } from '/live/commons-shared-foundation-001/kernel.js';
import { mountQuest } from './play.js';
const json = u => fetch(u, { cache: 'no-store' }).then(r => r.json()), key = 'oq';
const hash = new RegExp('[#&]' + key + '=([^&]+)').exec(location.hash);
// One gesture for each basic move, from canon/mechanics/npc-talk.yaml.
const CLIP = { openUp: 'Idle_Rail_Call', cleanUp: 'Idle_No_Loop', growUp: 'Interact', showUp: 'Yes' };
const [api, quest, binding] = await Promise.all([boot('/live/commons-shared-foundation-001/composition.json', { overlayUrl: '/live/commons-shared-foundation-001/registry-overlay.json' }), json('./quest.json'), json('./commons.binding.json')]);
if (/[#&]from=home/.test(location.hash)) { const A = api.walker.A; A.position.set(-2.2, api.W.groundAt(-2.2, -1.6), -1.6); }
window.__quest = await mountQuest({
  THREE: api.T, scene: api.scene, camera: api.cam, renderer: api.renderer, rig: api.rig, avatar: () => api.walker.A,
  person: id => { const n = api.npcs.get(id); return n && n.A.position; },
  figure: id => { const n = api.npcs.get(id); return n && n.A; },
  talk: (id, on, beat) => { const n = api.npcs.get(id); if (!n) return; clearTimeout(n.oq); n.talking = on; if (!on) { n.play(n.route ? 'Walk_Loop' : 'Idle_Loop'); if (!n.route) n.A.rotation.y = n.home; return; } if (!beat || !CLIP[beat]) { n.play('Idle_Talking_Loop'); return; } n.play(CLIP[beat], false); n.oq = setTimeout(() => n.talking && n.play('Idle_Talking_Loop'), 2600); },
  go: (page, save) => { location.href = './' + page + '#oq=' + save + '&from=commons'; },
  groundAt: (x, z) => api.W.groundAt(x, z), busy: () => !!api.talking(), tight: () => !!api.insideBuilding()
}, quest, binding, { save: hash && hash[1], onChange: (_, t) => { const o = location.hash.slice(1).split('&').filter(x => x && !x.startsWith(key + '=') && !x.startsWith('from=')); history.replaceState(null, '', '#' + [...o, key + '=' + t].join('&')); if (window.__quest && window.__quest.finished) document.body.classList.add('oq-done'); } });
window.__world2 = { avatar: () => api.walker.A, input: api, kind: 'commons' }; window.__questReady = true;
