// The homestead, played with the story's own save. This stands where village-homestead-002/bridge.js stands: the scene asks, and here the
// answers come from the story's farm (farm.ts through runner.js) instead of a second farm record. Every one of the 720 plots can be worked.
import { mountQuest } from './play.js';
import { clearPlot, compile, plotWhy, start } from './runner.js';
const json = u => fetch(u, { cache: 'no-store' }).then(r => r.json()), D = new URL('.', import.meta.url).pathname, arg = k => (new RegExp('[#&]' + k + '=([^&]+)').exec(location.hash) || [])[1];
const from = arg('from') === 'village' ? 'village' : 'commons', ROAD = [33.5, -4.6], status = document.getElementById('status');
let quest, S, H = null, hoe = null, touring = false, busy = false, bed, Q = null;
const rock = k => k % 3 === 0, wild = k => (k * 37 + 11) % 13 <= 4; // the same plots the homestead scene starts covered
const slot = k => S.player.farm.slots[String(k)];
const look = k => { const s = slot(k), p = s && s.plant; return !s ? (wild(k) && !(S.player.cleared || []).includes(k) ? 'blocked' : 'empty') : !p ? 'tilled' : s.state === 'weeded' ? 'weeded' : p.ripe ? 'ripe' : p.lastTendedOn ? 'watered' : 'planted'; };
const repaint = () => { if (H) for (const a of H.slots) { const l = look(a.k); if (a.state !== l) { a.state = l; H.paint(a); } } };
const node = () => quest.nodes.find(n => n.id === S.at), here = () => !!node().farm && node().farm !== 'give';
const LABEL = { till: 'Dig this plot', plant: 'Plant the seed', water: 'Water the seed', reclear: 'Pull the weeds', ripen: 'Kneel by your plant', pick: 'Pick your harvest' };
const back = () => { location.href = D + from + '.html#oq=' + (Q ? location.hash.match(/oq=([^&]+)/)[1] : arg('oq')) + '&from=home'; };
// The first time a player comes home they are shown round (Wendell, 2026-12-26: "They should plant on their own farm and also get a tour of
// their farm the first time they get there"). Each stop shows something this page really does. The stops stand where the Chapter 1 route's tour stands.
const TOUR = [['This farm is yours. This road brought you in. It takes you back to the village too.', 38, 8, Math.PI], ['Your house is at the end of the road.', 38, 46, Math.PI], ['These are your plots. Walk onto one and press Act. Stones and weeds come up first, then you can dig.', 19, 13, Math.PI]];
function tour() {
  touring = true; let i = 0; const card = document.createElement('section'), p = document.createElement('p'), b = document.createElement('button');
  card.id = 'oq-tour'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'A look round your farm'); b.type = 'button'; card.append(p, b); document.body.append(card);
  const show = () => { const [text, x, z, yaw] = TOUR[i]; p.textContent = text; b.textContent = i < TOUR.length - 1 ? 'Next' : 'Start'; window.__place(x, z, yaw); b.focus({ preventScroll: true }); };
  b.onclick = () => { if (++i < TOUR.length) return show(); card.remove(); touring = false; Q.set({ ...Q.state, player: { ...Q.state.player, toured: true } }); }; show();
}
window.VH = {
  scene: 'home', world: () => ({ body: 'sect-woman-b' }), body: () => new URLSearchParams(location.search).get('char') || 'sect-woman-b',
  plots: () => Object.fromEntries(Array.from({ length: 720 }, (_, k) => [k, look(k)])),
  plot: k => { const p = slot(k) && slot(k).plant; return p ? { s: look(k), days: p.tendedDays } : null; }, stage: d => (d >= 7 ? 4 : d >= 4 ? 3 : d >= 2 ? 2 : 1),
  label: a => { if (busy || (Q && Q.open)) return ''; if (look(a.k) === 'blocked') return rock(a.k) ? 'Lift the stone' : 'Pull the weeds'; return here() && !plotWhy(quest, S, a.k) ? LABEL[node().farm] : ''; },
  spotLabel: to => (to === 'village' ? 'Road to the ' + (from === 'village' ? 'village' : 'Commons') : ''), woodNear: () => null,
  go: to => { if (to === 'village' && !busy) back(); return true; }, busy: () => busy || touring || !!(Q && Q.open),
  pre: dt => { hoe && hoe.pre(dt); }, post: dt => { hoe && hoe.post(dt); },
  act: a => {
    if (busy || !Q || Q.open) return;
    if (look(a.k) === 'blocked') { Q.set(clearPlot(S, a.k)); repaint(); return; }
    const why = here() ? plotWhy(quest, S, a.k) : 'Nothing to do on this plot yet'; if (why) { Q.tell(why); return; }
    bed = a.k; const dig = node().farm === 'till' && !slot(a.k);
    if (dig && hoe) { busy = true; hoe.till(a, () => { Q.play(); }, () => { busy = false; }); } else if (Q.view().line) Q.show(); else Q.play();
  },
  homeReady: async api => {
    api.scene.traverse(o => { if (o.isSprite) o.visible = false; }); // the scene's own signs; one names the village road and covers the view from the gate
    H = api; const F = window.__VHfig, { makeHoe } = await import('/live/village-homestead-001/hoe.js');
    try { hoe = await makeHoe({ THREE: api.THREE, scene: api.scene, avatar: api.avatar, mixer: api.playerMixer, actions: api.actions, fig: F.fig, man: F.man, bakeShared: F.bakeShared }); await hoe.equip(true); } catch (e) { console.error('hoe', e); hoe = null; }
    const world = await json(D + from + '.binding.json'), places = {};
    for (const [id, p] of Object.entries(world.places)) places[id] = p.page ? { plots: true, who: p.who } : { page: from + '.html', at: ROAD, act: null, here: 'Press Act on the road', who: p.who, name: p.name };
    const A = api.avatar.position, dist = a => Math.hypot(a.x - A.x, -a.z - A.z);
    Q = window.__quest = await mountQuest({
      THREE: api.THREE, scene: api.scene, camera: api.cam, renderer: api.renderer, rig: api.rig, avatar: () => api.avatar, person: () => null, groundAt: () => 0, busy: () => busy || touring, bed: () => bed, go: back,
      plot: () => { const fit = api.slots.filter(a => look(a.k) !== 'blocked' && !plotWhy(quest, S, a.k)).sort((x, y) => dist(x) - dist(y))[0]; return fit ? new api.THREE.Vector3(fit.x, 0, -fit.z) : null; }
    }, quest, { places }, { save: arg('oq'), onChange: (s, t) => { S = s; repaint(); history.replaceState(null, '', location.pathname + location.search + '#oq=' + t + '&from=' + from); } });
    S = Q.state; repaint(); if (!S.player.toured) tour(); if (status) status.textContent = ''; window.__world2 = { avatar: () => api.avatar, kind: 'home' }; window.__questReady = true;
  }
};
[quest] = await Promise.all([json(D + 'quest.json').then(compile)]); S = start(quest, arg('oq'));
import('/live/village-homestead-002/home-scene.js').catch(e => { console.error(e); if (status) status.textContent = 'Your homestead did not open. Go back and try again.'; });
