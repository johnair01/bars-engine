// The sheet, the cue and the one button that both the village and the homestead use.
// @ui-bible ui-aesthetic-sheet003-material-b, ui-aesthetic-sheet003-form-b, ui-aesthetic-sheet003-controls-b (panel, title and buttons come from /ui/bible.css)
// @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001 (the sheet leaves the villager in view), global-user-ui-bible-v0-1
import { day, ledger, carries } from './runner.js';
const CSS = `
.vd[hidden]{display:none!important}.vd,.vd *{box-sizing:border-box}
#vd-cue{position:fixed;z-index:60;left:0;right:0;margin:0 auto;width:fit-content;top:calc(10px + env(safe-area-inset-top,0px));max-width:min(calc(100vw - 24px),360px);min-height:48px;display:flex;align-items:center;gap:10px;padding:6px 14px;text-align:left;touch-action:manipulation}
#vd-cue b{display:block;font:600 16px/1.2 var(--ui-display)}#vd-cue small{display:block;font-size:13px}#vd-cue i{flex:none;width:22px;font-style:normal;text-align:center}
#vd-act{position:fixed;z-index:61;left:0;right:0;margin:0 auto;width:fit-content;max-width:86vw;bottom:calc(172px + env(safe-area-inset-bottom,0px));min-height:52px;padding:0 24px;font-size:17px;touch-action:manipulation}
#vd-sheet{position:fixed;z-index:70;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));margin:0 auto;max-width:520px;max-height:62dvh;overflow:auto}
#vd-sheet p{margin:8px 0 14px;font-size:17px;line-height:1.4}#vd-sheet dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:8px 0 14px;font-size:15px;line-height:1.3}#vd-sheet dd{margin:0}
#vd-sheet .r{display:grid;gap:8px}#vd-sheet .r.two{grid-template-columns:1fr 1fr}#vd-sheet button{width:100%;font-size:16px;touch-action:manipulation}
@media (min-aspect-ratio:1/1){#vd-sheet{left:auto;right:14px;bottom:14px;width:min(430px,50vw);max-height:calc(100dvh - 20px)}#vd-sheet p{margin:4px 0 8px}#vd-sheet dl{gap:3px 12px;margin:4px 0 8px;font-size:14px;line-height:1.25}#vd-act{bottom:calc(40px + env(safe-area-inset-bottom,0px))}}
`;
export function makeUi() {
  for (const href of ['/ui/tokens.css', '/ui/bible.css']) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const el = (tag, id, cls, o = {}) => { const e = Object.assign(document.createElement(tag), { id, className: 'vd ' + cls, hidden: true }, o); document.body.append(e); return e; };
  const cue = el('button', 'vd-cue', 'ub-panel', { type: 'button' }), act = el('button', 'vd-act', 'ub-button primary', { type: 'button' }), sheet = el('section', 'vd-sheet', 'ub-panel');
  sheet.setAttribute('role', 'dialog'); cue.innerHTML = '<i aria-hidden="true">▲</i><span><b></b><small class="ub-quiet"></small></span>'; cue.setAttribute('aria-live', 'polite');
  const [arrow, title, small] = [cue.querySelector('i'), cue.querySelector('b'), cue.querySelector('small')], put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  let open = false; const said = { text: '', until: 0 };
  const ui = {
    cue, act, sheet, get open() { return open; }, tell(text) { said.text = text; said.until = performance.now() + 5000; },
    // picks: [{ id, label }]. The first is the main act; leaving is always the last one.
    show({ name, text, rows, picks, on, two }) {
      open = true; document.body.classList.add('oq-open'); sheet.replaceChildren(); sheet.setAttribute('aria-label', name);
      const add = (tag, cls, t) => { const e = Object.assign(document.createElement(tag), { className: cls, textContent: t }); sheet.append(e); return e; };
      add('h2', 'ub-title', name); if (text) add('p', '', text);
      if (rows) { const dl = add('dl', '', ''); rows.forEach(([k, v]) => dl.append(Object.assign(document.createElement('dt'), { textContent: k, className: 'ub-quiet' }), Object.assign(document.createElement('dd'), { textContent: v }))); }
      const r = add('div', 'r' + (two ? ' two' : ''), ''); picks.forEach((p, i) => { const b = Object.assign(document.createElement('button'), { type: 'button', className: 'ub-button' + (i ? '' : ' primary'), textContent: p.label }); b.dataset.c = p.id; b.onclick = () => on(p.id); r.append(b); });
      sheet.hidden = false; sheet.scrollTop = 0; r.querySelector('button').focus({ preventScroll: true });
    },
    hide() { open = false; sheet.hidden = true; document.body.classList.remove('oq-open'); },
    // `turn` is the arrow's angle, or null when there is nowhere to point.
    point(s, text, far, turn) { const now = performance.now(); cue.hidden = open; put(title, now < said.until ? said.text : text); put(small, `Day ${day(s)} · ${far}`); arrow.hidden = turn === null; if (turn !== null) arrow.style.transform = `rotate(${turn.toFixed(2)}rad)`; }
  };
  return ui;
}
const bag = s => { const c = Object.entries(carries(s)); return c.length ? c.map(([k, n]) => (n > 1 ? `${n} ${k}` : k)).join(', ') : 'Nothing'; };
/** The day, what the player carries, and how every villager's goal stands. */
export const daySheet = s => ({ name: 'Day ' + day(s), rows: [['You carry', bag(s)], ['Mana', String(s.farm.mana)], ...ledger(s).map(l => [l.name, l.text])], picks: [{ id: 'rest', label: 'Rest until morning' }, { id: 'close', label: 'Close' }] });
export const morningSheet = (s, news) => ({ name: 'Morning, day ' + day(s), text: news.join(' ') || 'A quiet morning.', picks: [{ id: 'close', label: 'Get up' }] });
export const endSheet = s => ({ name: 'All six have finished', text: 'This is how it went.', rows: ledger(s).map(l => [l.name, l.text]), picks: [{ id: 'end', label: 'Look around' }] });
