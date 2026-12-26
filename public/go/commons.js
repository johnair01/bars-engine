// commons.js: Go, asked of the people of the real Commons. The world is the Commons' own kernel and composition, read live and left as they are;
// this only adds one button to its talk sheet, and the cut to the game and back (duel.js).
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (walking up, talking and asking are separate steps)
import { boot } from '/live/commons-shared-foundation-001/kernel.js';
import { VILLAGE } from './room.js';
import { duel, wait } from './duel.js';
const $ = id => document.getElementById(id), HERE = '/live/commons-shared-foundation-001/', still = matchMedia('(prefers-reduced-motion: reduce)');
export function mountGo(api) {
  const sheet = $('talk'), kept = {}, last = {}; let busy = false;
  const whoOf = id => { const b = api.npcs.get(id)?.n.body || ''; return VILLAGE.find(v => b.startsWith(`uaf:char-${v.key}@`)); };
  async function ask(id) {
    const who = whoOf(id), npc = api.npcs.get(id); if (busy || !who) return; busy = true; offer(); npc.play('Yes', false); if (!still.matches) await wait(900);
    const draw = api.renderer.render; const m = await duel(who, kept[id], { from: 'commons', hidden: () => { api.paused = true; api.renderer.render = () => {}; }, back: () => { api.renderer.render = draw; api.paused = false; } });
    kept[id] = m.kept; if (m.ok && m.line) last[id] = true; busy = false; npc.play('Idle_Talking_Loop');
    const said = $('line'); if (said && m.line) said.textContent = m.line; offer(); $('ask-go')?.focus({ preventScroll: true });
  }
  function offer() { // the sheet is rewritten at every line they speak, so the button is put back each time
    const id = api.talking(); if (!id || sheet.hidden || !whoOf(id) || !$('leave')) return; let b = $('ask-go');
    if (!b) { b = document.createElement('button'); b.id = 'ask-go'; b.className = 'ub-button primary'; sheet.querySelector('.moves').before(b); }
    b.onclick = () => ask(id); b.disabled = busy; const t = kept[id] ? 'Continue your game of Go' : last[id] ? 'Play Go again' : 'Ask for a game of Go'; if (b.textContent !== t) b.textContent = t;
    for (const o of sheet.querySelectorAll('button')) if (o !== b) o.disabled = busy;
  }
  new MutationObserver(offer).observe(sheet, { childList: true, attributes: true, attributeFilter: ['hidden'] });
  return { ask, kept, get busy() { return busy; } };
}
window.COMMONS = await boot(HERE + 'composition.json', { overlayUrl: HERE + 'registry-overlay.json' }).then(api => ({ api, go: mountGo(api) })).catch(e => { console.error(e); $('status').textContent = 'This page stopped loading. Reload the page to try again.'; });
