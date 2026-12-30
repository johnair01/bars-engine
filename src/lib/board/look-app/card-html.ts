import { EXT_APPS_BUNDLE } from './ext-apps-bundle.generated'
import { CARD_STACK_CSS, CARD_STACK_JS } from './card-stack'

/**
 * The look card's page (ui://council-board/look-card.html), drawn by Claude beside the chat.
 *
 * It is the shared stack (card-stack.ts), its buttons a front set per kind of card read from card-moves.ts (Wendell's
 * answer B on card-logic-seals-q-1, 2026-12-23, in place of the three seals of six-faces-council council-board-v2.md
 * section 1. Aesthetic contract (council/aesthetic-contract.md):
 *   4 the game's 5:7 dusk card, a rim in its face's colour, a corner index with a wax seal. A card never grows: what
 *     does not fit is dealt onto the next card of its stack (card-stack.ts). Escape goes back one step;
 *   5 Marcellus for titles, Atkinson Hyperlegible for reading, Caveat only for his own words;
 *   6 colours from tokens.css (--ui-bg, --ui-brass, the face trims); 7 n/a; 8 changed by card-logic-seals-q-1: a wax seal per move.
 * 1 to 3 (harbour, boats, ship cards) are n/a: the card is drawn alone in the chat, not in the harbour.
 *
 * deal_deck hands the same page a deck (structuredContent.deck): a hand of up to five cards face up, each badged with
 * the basic move it is worked in (Wendell, 2026-12-19). Tap one to inspect it as the card above, press a seal to commit,
 * then Next card or Back to the hand (Living Hand BAR 01: browse, inspect, commit, return, each kept apart). Where
 * the host offers it, inspecting a card asks for fullscreen and the hand returns to inline (MCP Apps display modes).
 *
 * The page gets the look from show_look's structuredContent (ontoolresult) and saves a press with answer_look
 * (callServerTool). It reaches no network itself: the host proxies the tool calls, and the CSP lets it load only the
 * board's pictures and the three fonts.
 */

const STYLE = String.raw`
:root{--ui-bg:#140e0b;--ui-panel:#2b1e16;--ui-ink:#f6ecdc;--ui-muted:#c9b49a;--ui-brass:#b8914a;--ui-brass-hi:#e6c98a;--ui-brass-lo:#5e4520;
  --ui-display:"Marcellus",Georgia,serif;--ui-body:"Atkinson Hyperlegible","Segoe UI",system-ui,sans-serif;--ui-hand:"Caveat","Segoe Print","Bradley Hand",cursive;
  --ui-ease:cubic-bezier(.2,.8,.2,1);--fc:#2f9e9e;--cap:#f6ecdc;--cap2:#c9b49a;color-scheme:dark}
*{box-sizing:border-box}
html,body{margin:0;background:transparent}
body{font:400 16px/1.45 var(--ui-body);color:var(--cap);padding:14px 10px 18px;display:flex;justify-content:center}
#table{width:100%}
.wait{font:400 18px/1.3 var(--ui-display);color:var(--ui-muted);margin:40px 0}
.table{width:min(360px,100%)}
.say{min-height:0;margin:0 0 6px;font-size:15px;font-weight:700}
.say.bad{color:#ffb38a}
/* the hand: deal_deck's cards, face up, each named by the basic move it is worked in (Living Hand: browse, inspect, commit, return) */
.hand{width:min(560px,100%)}
.hand h2{margin:4px 4px 2px;font:400 22px/1.2 var(--ui-display);color:var(--cap)}
.hand p.sub{margin:0 4px 14px;font-size:14px;color:var(--cap2)}
.minis{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.mini{all:unset;box-sizing:border-box;cursor:pointer;position:relative;display:flex;flex-direction:column;aspect-ratio:5/7;min-width:0;overflow:hidden;border-radius:12px;padding:10px 10px 12px;
  background:radial-gradient(120% 70% at 50% 0%,#2a1d15 0%,var(--ui-bg) 62%),var(--ui-bg);
  box-shadow:inset 0 0 0 2px var(--mt),inset 0 0 0 4px var(--ui-bg),inset 0 0 0 5px color-mix(in oklab,var(--ui-brass) 55%,transparent),0 10px 18px rgba(0,0,0,.45);
  transition:transform .2s var(--ui-ease)}
.mini:hover{transform:translateY(-3px)}
.mini:focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.mini .th{display:block;flex:1;min-height:0;border-radius:7px;overflow:hidden;background:#0b0806;box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--ui-brass) 45%,transparent)}
.mini .th img{display:block;width:100%;height:100%;object-fit:cover}
.mini .th.none{display:grid;place-items:center;color:var(--ui-brass-hi)}
.mini .th.none svg{width:44px;height:44px}
.mini b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin-top:8px;font:400 16px/1.25 var(--ui-display);color:var(--cap)}
.mini.done{opacity:.72}
.mini.done .th::after{content:'';position:absolute}
.seal-done{position:absolute;top:14px;right:14px;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;
  background:radial-gradient(circle at 36% 30%,#fff3cf 0%,#e9c46a 38%,#a9801f 100%);box-shadow:0 2px 3px rgba(0,0,0,.5)}
.seal-done svg{width:18px;height:18px}
.mvb{display:inline-flex;align-items:center;gap:6px;margin-top:8px;font:700 13px/1.1 var(--ui-body);color:var(--ui-brass-hi)}
.mvb svg{width:18px;height:18px;flex:none}
.back{all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;gap:6px;font:700 15px/1 var(--ui-body);color:var(--cap);text-decoration:underline;text-underline-offset:3px}
.back:focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.nav{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px}
.empty{width:min(400px,100%);text-align:center;margin:30px 0;font:400 20px/1.35 var(--ui-display);color:var(--cap2)}
@media (prefers-reduced-motion:reduce){.mini{transition:none}}
`

const SCRIPT = String.raw`
(() => {
const {App, PostMessageTransport, applyHostFonts} = window.McpExtApps || {};
const root = document.getElementById('table');
const CHECK = '<svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="M-9 1l6 6 12-13" fill="none" stroke="rgba(20,10,4,.6)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let look = null, panel = null, say = '', bad = false;
let app = null, ready = false;
let deck = null, at = -1, done = {};
const MOVE = {
  wakeUp: ['Wake Up', 'Learn what is true before you choose', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'],
  openUp: ['Open Up', 'Choose among the ways', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7c3-2 5-2 8 0 3-2 5-2 8 0v12c-3-2-5-2-8 0-3-2-5-2-8 0z"/><path d="M12 7v12"/></svg>'],
  cleanUp: ['Clean Up', 'Clear what is in the way', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/></svg>'],
  growUp: ['Grow Up', 'Grow a capacity the work needs', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21V10"/><path d="M12 13c-4 0-6-3-6-6 4 0 6 3 6 6z"/><path d="M12 10c0-4 3-6 6-6 0 4-3 6-6 6z"/></svg>'],
  showUp: ['Show Up', 'Look, then act on what you see', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4"/><path d="M6 4h11l-2 4 2 4H6"/></svg>'],
};
const moveOf = m => MOVE[m] || MOVE.openUp;
const moveBadge = (m, line) => { const x = moveOf(m); return '<span class="mvb">' + x[2] + x[0] + (line ? '<em>' + x[1] + '</em>' : '') + '</span>'; };

function hand(){
  if (!deck.length) { root.innerHTML = '<p class="empty" role="status">The hand is empty. Nothing on the board waits on you.</p>'; return; }
  const left = deck.filter(v => !done[v.id]).length;
  root.innerHTML = '<section class="hand" aria-label="Cards the board dealt you">'
    + '<h2>' + (left ? 'The board deals you ' + left + (left === 1 ? ' card' : ' cards') : 'Every card is played') + '</h2>'
    + '<p class="sub">' + (left ? 'Tap a card to look closer. Each one is worked in the move it names.' : 'Your answers are saved. Claude has them.') + '</p>'
    + '<div class="minis">' + deck.map((v, i) => '<button type="button" class="mini' + (done[v.id] ? ' done' : '') + '" data-pick="' + i + '" style="--mt:' + esc(v.trim) + '" aria-label="' + esc(moveOf(v.basicMove)[0] + ': ' + (v.title || v.ask)) + (done[v.id] ? ', answered' : '') + '">'
      + (v.still ? '<span class="th"><img src="' + esc(v.still) + '" alt=""></span>' : '<span class="th none">' + moveOf(v.basicMove)[2] + '</span>')
      + moveBadge(v.basicMove)
      + '<b>' + esc(v.title || v.ask) + '</b>'
      + (done[v.id] ? '<span class="seal-done" aria-hidden="true">' + CHECK + '</span>' : '')
      + '</button>').join('') + '</div></section>';
}

function nextOpen(){ if (!deck) return -1; for (let k = 1; k <= deck.length; k++) { const j = (at + k) % deck.length; if (!done[deck[j].id]) return j; } return -1; }

function render(){
  if (deck && !look) return hand();
  if (!look) { root.innerHTML = '<p class="wait" role="status">' + esc(say || 'Drawing the card…') + '</p>'; return; }
  const v = look;
  document.documentElement.style.setProperty('--fc', v.trim);
  // The card is the stack (card-stack.ts), and it keeps its own node, so nothing out here clears a note he is writing.
  if (!panel || panel.id !== v.id) {
    root.innerHTML = '<section class="table"><div data-stack></div><p class="say" role="status" aria-live="polite"></p><div class="nav"></div></section>';
    panel = {id: v.id, ui: window.cardMoves.mount(root.querySelector('[data-stack]'), v, {send: play => press(v, play), fold: into => press(v, null, into), open: url => app.openLink({url}).catch(() => { bad = true; say = 'Claude did not open the link. It is ' + url; render(); })})};
  }
  const line = root.querySelector('.say'); line.textContent = say; line.classList.toggle('bad', bad);
  const played = done[v.id] || v.answered;
  root.querySelector('.nav').innerHTML = (deck && played && nextOpen() >= 0 ? '<button type="button" class="back" data-deal>Play the next one</button>' : '')
    + (deck ? '<button type="button" class="back" data-hand>Back to the hand</button>' : '')
    + (played ? '' : '<button type="button" class="back" data-eli5>Explain it like I’m 5</button>');
}

// The press seals the board handed this card, by look id (owner-ruling.ts).
const seals = {};

async function press(v, play, into){
  const r = await app.callServerTool({name: into ? 'fold_look' : 'answer_look', arguments: Object.assign(into ? {id: v.id, into} : {id: v.id, play}, seals[v.id] ? {press: seals[v.id]} : {})});
  const t = (r && r.content || []).map(c => c.text || '').join(' ');
  if (!r || r.isError) return {ok: false, line: t || 'Try again.'};
  const line = (r.structuredContent && r.structuredContent.line) || t;
  done[v.id] = line; v.answered = {steer: line};
  if (look === v) { say = ''; render(); }
  try { await app.updateModelContext({content: [{type: 'text', text: line}]}); } catch (e) {}
  return {ok: true, line};
}

root.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  if (deck && d.pick !== undefined) { const i = Number(d.pick); return openCard(i); }
  if (deck && d.hand !== undefined) { look = null; at = -1; say = ''; panel = null; mode('inline'); return render(); }
  if (deck && d.deal !== undefined) { const j = nextOpen(); if (j >= 0) return openCard(j); return; }
  if (!look || t.closest('.cs')) return;
  if (d.eli5 !== undefined) {
    try { await app.sendMessage({role: 'user', content: [{type: 'text', text: 'The look "' + (look.title || look.id) + '" (' + look.id + ') makes no sense to me. Explain it like I’m 5, then show me the card again.'}]}); say = 'Asked Claude to explain it plainly.'; bad = false; }
    catch (e) { bad = true; say = 'That did not reach Claude. Ask in the chat instead.'; }
  }
  render();
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (panel && panel.ui.close()) return; if (deck && look) { look = null; panel = null; at = -1; say = ''; render(); } });

let modes = [];
function mode(m){ if (!app || !modes.includes(m)) return; try { app.requestDisplayMode({mode: m}).catch(() => {}); } catch (e) {} }

function openCard(i){
  const v = deck && deck[i]; if (!v) return;
  mode('fullscreen');
  at = i; look = v; panel = null; say = ''; bad = false;
  render();
  try { const h = root.querySelector('article'); if (h) h.focus && h.scrollIntoView({block: 'start'}); } catch (e) {}
}

function take(sc, meta){
  Object.assign(seals, meta && meta['council-board/press'] || {});
  if (sc && typeof sc === 'object' && Array.isArray(sc.deck)) {
    deck = sc.deck.filter(v => v && v.id && Array.isArray(v.options)); look = null; at = -1; done = {}; say = ''; bad = false;
    render(); return true;
  }
  if (!sc || typeof sc !== 'object' || !sc.id || !Array.isArray(sc.options)) return false;
  deck = null;
  look = sc; panel = null; say = ''; bad = false;
  render(); return true;
}

render();
if (!App || !PostMessageTransport) { say = 'The card could not start: its MCP Apps client did not load.'; render(); return; }
app = new App({name: 'Council Board look card', version: '1.0.0'}, {availableDisplayModes: ['inline', 'fullscreen']}, {autoResize: true});
app.ontoolresult = p => {
  if (!take(p && p.structuredContent, p && p._meta)) { const t = ((p && p.content) || []).map(c => c.text || '').join(' '); look = null; say = t || 'No look came back.'; render(); }
};
app.onhostcontextchanged = c => { try { if (c && Array.isArray(c.availableDisplayModes)) modes = c.availableDisplayModes; if (c && c.styles && c.styles.css && c.styles.css.fonts) applyHostFonts(c.styles.css.fonts); } catch (e) {} };
const transport = new PostMessageTransport(window.parent, window.parent);
app.connect(transport).then(() => { ready = true; try { const c = app.getHostContext && app.getHostContext(); if (c && Array.isArray(c.availableDisplayModes)) modes = c.availableDisplayModes; } catch (e) {} }).catch(e => { say = 'The card could not reach Claude (' + (e && e.message || 'no answer') + ').'; render(); });
// A preview outside Claude: ?demo=<json> draws a card with no host, so a look can be checked in a plain browser.
try { const q = new URLSearchParams(location.search).get('demo'); if (q) take(JSON.parse(q)); } catch (e) {}
window.__lookCard = {take, state: () => ({look, say, deck, at, done, ready})};
})();
`

let cached: string | null = null

export function lookCardHtml(): string {
  if (cached) return cached
  cached = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>Look card</title>'
    + '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
    + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Caveat:wght@500&family=Marcellus&display=swap">'
    + `<style>${STYLE}${CARD_STACK_CSS}</style></head><body><main id="table"></main>`
    + `<script>${EXT_APPS_BUNDLE}</script><script>${CARD_STACK_JS}</script><script>${SCRIPT}</script></body></html>`
  return cached
}
