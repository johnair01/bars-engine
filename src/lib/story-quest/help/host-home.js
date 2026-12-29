// The player's homestead in the villagers' days. It stands where village-homestead-002/bridge.js stands: the scene asks about each plot and the answers
// come from the stay's own farm (runner.js, built from src/lib/keepers/visit.ts). One press waters or picks every plant that needs it.
// @ui-bible ui-aesthetic-sheet003-controls-b, global-user-ui-bible-v0-1
import { CROPS, PLOT_LABEL, clear, next, nameOf, over, pack, plotAct, rest, start, work } from './runner.js';
import { makeUi, daySheet, morningSheet, endSheet } from './ui.js';
const D = new URL('.', import.meta.url).pathname, arg = k => (new RegExp('[#&]' + k + '=([^&]+)').exec(location.hash) || [])[1], from = arg('from') === 'village' ? 'village' : 'commons', status = document.getElementById('status');
let S = start(arg('oq')), H = null, hoe = null, busy = false; const ui = makeUi();
const rock = k => k % 3 === 0, wild = k => (k * 37 + 11) % 13 <= 4; // the same plots the homestead scene starts covered
const slot = k => S.farm.slots[String(k)];
const look = k => { const s = slot(k), p = s && s.plant; return !s ? (wild(k) && !S.cleared.includes(k) ? 'blocked' : 'empty') : !p ? 'tilled' : s.state === 'weeded' ? 'weeded' : p.ripe ? 'ripe' : p.lastTendedOn && plotAct(S, k) !== 'water' ? 'watered' : 'planted'; };
const repaint = force => { if (H) for (const a of H.slots) { const l = look(a.k); if (a.state !== l || (force && slot(a.k))) { a.state = l; H.paint(a); } } };
const link = () => '#oq=' + pack(S) + '&from=' + from;
const set = (s, all) => { S = s; repaint(all); history.replaceState(null, '', location.pathname + location.search + link()); };
const back = () => { location.href = D + from + '.html#oq=' + pack(S) + '&from=home'; };
const ending = () => { if (over(S) && !S.ended) ui.show({ ...endSheet(S), on: () => { ui.hide(); set({ ...S, ended: true }); } }); else ui.hide(); };
const sheet = () => ui.show({ ...daySheet(S), two: true, on: p => { if (p === 'close') return ui.hide(); const r = rest(S); set(r.visit, true); ui.show({ ...morningSheet(S, r.news), on: ending }); } });
ui.cue.onclick = sheet;
const seeds = then => ui.show({ name: 'What will you plant?', rows: CROPS.map(c => [c.id[0].toUpperCase() + c.id.slice(1), S.heard.includes(c.for) ? 'For ' + nameOf(c.for) : 'Ask the villagers who needs it']), two: true, picks: [...CROPS.map(c => ({ id: c.id, label: c.id[0].toUpperCase() + c.id.slice(1) })), { id: '', label: 'Not yet' }], on: c => { ui.hide(); if (c) then(c); } });
window.VH = {
  scene: 'home', world: () => ({ body: 'sect-woman-b' }), body: () => new URLSearchParams(location.search).get('char') || 'sect-woman-b',
  plots: () => Object.fromEntries(Array.from({ length: 720 }, (_, k) => [k, look(k)])),
  plot: k => { const p = slot(k) && slot(k).plant; return p ? { s: look(k), days: p.tendedDays } : null; }, stage: d => (d >= 7 ? 4 : d >= 4 ? 3 : d >= 2 ? 2 : 1),
  label: a => { if (busy || ui.open) return ''; if (look(a.k) === 'blocked') return rock(a.k) ? 'Lift the stone' : 'Pull the weeds'; const w = plotAct(S, a.k); return w ? PLOT_LABEL[w] : 'Rest until morning'; },
  spotLabel: to => (to === 'village' ? 'Road to the ' + (from === 'village' ? 'village' : 'Commons') : ''), woodNear: () => null,
  go: to => { if (to === 'village' && !busy) back(); return true; }, busy: () => busy || ui.open, pre: dt => { hoe && hoe.pre(dt); }, post: dt => { hoe && hoe.post(dt); },
  act: a => {
    if (busy || ui.open) return; if (look(a.k) === 'blocked') return set(clear(S, a.k));
    const w = plotAct(S, a.k); if (!w) return sheet();
    const go = crop => { const r = work(S, a.k, crop); if (r.why) ui.tell(r.why); else set(r.visit, true); };
    if (w !== 'plant') return go(); seeds(crop => { if (hoe && !slot(a.k)) { busy = true; hoe.till(a, () => go(crop), () => { busy = false; }); } else go(crop); });
  },
  homeReady: async api => {
    api.scene.traverse(o => { if (o.isSprite) o.visible = false; }); H = api; const F = window.__VHfig, { makeHoe } = await import('/live/village-homestead-001/hoe.js');
    try { hoe = await makeHoe({ THREE: api.THREE, scene: api.scene, avatar: api.avatar, mixer: api.playerMixer, actions: api.actions, fig: F.fig, man: F.man, bakeShared: F.bakeShared }); await hoe.equip(true); } catch (e) { console.error('hoe', e); hoe = null; }
    repaint(true); document.body.classList.add('oq-on'); if (status) status.textContent = '';
    (function tick() { requestAnimationFrame(tick); const n = next(S); ui.point(S, S.ended ? 'All six have finished' : n.cue, S.ended ? 'press here to see how it went' : n.to === 'farm' ? 'press here to rest or see how everyone is' : 'take the road back', null); })();
    window.__quest = { get state() { return S; }, get open() { return ui.open; }, get ended() { return !!S.ended; }, next: () => next(S), sheet, set }; window.__world2 = { avatar: () => api.avatar, kind: 'home' }; window.__questReady = true;
  }
};
import('/live/village-homestead-002/home-scene.js').catch(e => { console.error(e); if (status) status.textContent = 'Your homestead failed to open. Go back and try again.'; });
