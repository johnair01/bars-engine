import { EXT_APPS_BUNDLE } from '@/lib/board/look-app/ext-apps-bundle.generated'
import { PLAY_CARD_META, PLAY_CARD_URI, PLAY_RESOURCE, type PlayCardView } from './card'

/**
 * The play card's two pages: the MCP App page drawn beside the chat (ui://council-board/play-card.html) and the
 * durable authenticated page at /board/play/<game>. Both draw the same PlayCardView and send the same
 * {game, say, digest} to the same stateful play_say and playSayStored guard.
 *
 * The card holds no state of its own and reaches no network directly: the host proxies play_say, and the durable page
 * posts to its own route under the player's board session.
 */

const STYLE = String.raw`
:root{--ui-bg:#140e0b;--ui-panel:#2b1e16;--ui-ink:#f6ecdc;--ui-muted:#c9b49a;--ui-brass:#b8914a;--ui-brass-hi:#e6c98a;
  --ui-display:"Marcellus",Georgia,serif;--ui-body:"Atkinson Hyperlegible","Segoe UI",system-ui,sans-serif;--fc:#2f9e9e;color-scheme:dark}
*{box-sizing:border-box}
html,body{margin:0;background:transparent}
body{font:400 16px/1.45 var(--ui-body);color:var(--ui-ink);padding:14px 10px 18px;display:flex;justify-content:center}
#table{width:100%}
.wait{font:400 18px/1.3 var(--ui-display);color:var(--ui-muted);margin:40px 0}
.card{position:relative;width:min(430px,100%);border-radius:14px;padding:20px 18px 18px;
  background:radial-gradient(120% 70% at 50% 0%,#2a1d15 0%,var(--ui-bg) 62%),var(--ui-bg);
  box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--fc) 70%,transparent),inset 0 0 0 3px var(--fc),inset 0 0 0 6px var(--ui-bg),
    inset 0 0 0 7px color-mix(in oklab,var(--ui-brass) 55%,transparent),0 16px 30px rgba(0,0,0,.5)}
.card.turn{animation:turn .45s cubic-bezier(.2,.8,.2,1)}
@keyframes turn{from{transform:rotateY(80deg) scale(.92);opacity:.2}}
.kind{margin:0 0 8px;font:700 12px/1 var(--ui-body);letter-spacing:.12em;text-transform:uppercase;color:var(--ui-brass-hi)}
h1{margin:0;font:400 24px/1.2 var(--ui-display);overflow-wrap:break-word}
.phase{margin:6px 0 0;font-size:14px;color:var(--ui-muted)}
.text{white-space:pre-wrap;word-break:break-word;margin:14px 0 0;padding:12px;border-radius:10px;background:rgba(255,236,210,.05);
  font:400 15px/1.5 var(--ui-body);color:var(--ui-ink)}
.text.bad{box-shadow:inset 0 0 0 1px #ffb38a}
.moves{margin-top:16px;display:flex;flex-direction:column;gap:10px}
.mv{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:44px 1fr;column-gap:12px;align-items:center;
  min-height:52px;padding:6px 10px 6px 0;border-radius:26px;color:var(--ui-ink)}
.mv i{justify-self:center;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;font:700 16px/1 var(--ui-body);color:#fff;
  background:radial-gradient(circle at 36% 30%,color-mix(in oklab,var(--fc) 55%,#fff),var(--fc) 40%,color-mix(in oklab,var(--fc) 55%,#000));
  box-shadow:0 2px 3px rgba(0,0,0,.5),0 0 0 3px color-mix(in oklab,var(--fc) 50%,transparent)}
.mv span{display:block;font:700 15px/1.25 var(--ui-body)}
.mv small{display:block;margin-top:3px;font:400 13px/1.35 var(--ui-body);color:var(--ui-muted)}
.mv:hover i,.mv:focus-visible i,.mv[aria-expanded="true"] i{box-shadow:0 2px 3px rgba(0,0,0,.5),0 0 0 3px var(--fc),0 0 18px var(--fc)}
.mv:disabled{cursor:progress;opacity:.6}
.mv:focus-visible,.go:focus-visible,.back:focus-visible,.open:focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.tray{margin-top:12px;padding-top:12px;border-top:1px solid color-mix(in oklab,var(--fc) 45%,transparent);display:flex;flex-direction:column;gap:10px}
.tray b{font:400 18px/1.25 var(--ui-display);font-weight:400}
textarea{width:100%;min-height:76px;font:400 15px/1.4 var(--ui-body);border:1px solid color-mix(in oklab,var(--ui-ink) 35%,transparent);
  border-radius:10px;padding:8px 10px;background:rgba(255,236,210,.06);color:var(--ui-ink)}
textarea::placeholder{color:var(--ui-muted)}
.go{align-self:flex-start;font:700 15px/1 var(--ui-body);min-height:44px;padding:0 18px;border:0;border-radius:22px;color:#fff;cursor:pointer;
  background:radial-gradient(circle at 30% 20%,color-mix(in oklab,var(--fc) 80%,#000),color-mix(in oklab,var(--fc) 55%,#000))}
.go:disabled{cursor:progress;opacity:.6}
.say{min-height:20px;margin:10px 0 0;font-size:14px;font-weight:700;color:var(--ui-ink)}
.say.bad{color:#ffb38a}
.links{display:flex;gap:16px;flex-wrap:wrap;margin-top:14px}
.open,.back{all:unset;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;font-size:14px;color:var(--ui-muted);
  text-decoration:underline;text-underline-offset:3px}
@media (prefers-reduced-motion:reduce){.card.turn{animation:none}}
`

const SCRIPT = String.raw`
(() => {
const {App, PostMessageTransport, applyHostFonts} = window.McpExtApps || {};
const root = document.getElementById('table');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let view = null, openMove = null, words = '', say = '', bad = false, busy = false, fresh = true, app = null, ready = false, watching = false;
let modes = [];

function moveBy(n) { return view && view.moves.find(m => m.n === n); }
function moveLine(m) { return m.needs === 'none' ? 'Tap to play this move' : 'Needs your words'; }

function render() {
  if (!view) { root.innerHTML = '<p class="wait" role="status">' + esc(say || 'Drawing your BAR card…') + '</p>'; return; }
  const v = view;
  const moves = v.moves.length
    ? '<div class="moves" role="group" aria-label="Legal next moves">' + v.moves.map(m =>
        '<button type="button" class="mv" data-move="' + m.n + '" aria-expanded="' + (openMove && openMove.n === m.n) + '"' + (busy ? ' disabled' : '') + '>'
        + '<i aria-hidden="true">' + m.n + '</i><span>' + esc(m.line) + '<small>' + esc(moveLine(m)) + '</small></span></button>').join('') + '</div>'
    : '';
  const tray = openMove
    ? '<div class="tray"><b>' + esc(openMove.line) + '</b>'
      + '<textarea data-words placeholder="Your answer, in your own words" aria-label="Your answer">' + esc(words) + '</textarea>'
      + '<button type="button" class="go" data-send="' + openMove.n + '"' + (busy ? ' disabled' : '') + '>Send this answer</button></div>'
    : '';
  root.innerHTML = '<article class="card' + (fresh ? ' turn' : '') + '" aria-label="BAR card: ' + esc(v.game) + '">'
    + '<p class="kind">BAR · ' + esc(v.game) + '</p>'
    + '<h1>' + esc(v.game) + '</h1><p class="phase">' + esc(v.phase.replace(/_/g, ' ')) + '</p>'
    + '<pre class="text' + (bad ? ' bad' : '') + '">' + esc(v.text) + '</pre>'
    + moves + tray
    + '<p class="say' + (bad ? ' bad' : '') + '" role="status" aria-live="polite">' + esc(say) + '</p>'
    + '<div class="links"><button type="button" class="open" data-watch>Check for updates</button>'
    + '<button type="button" class="open" data-open>Open this card on the board</button>'
    + (openMove ? '<button type="button" class="back" data-back>Back to the moves</button>' : '') + '</div>'
    + '</article>';
  fresh = false;
}

function take(sc) {
  if (!sc || typeof sc !== 'object' || !sc.game || !Array.isArray(sc.moves)) return false;
  view = sc; openMove = null; words = ''; bad = !!sc.refused; say = ''; fresh = true;
  render(); return true;
}

async function press(pick) {
  if (!view || busy) return;
  busy = true; bad = false; say = 'Saving…'; render();
  try {
    const r = await app.callServerTool({name: 'play_say', arguments: {game: view.game, say: pick, digest: view.digest}});
    const sc = r && r.structuredContent;
    if (sc && sc.game && Array.isArray(sc.moves)) {
      view = sc; openMove = null; words = ''; bad = !!sc.refused;
      say = bad ? (sc.refused || 'That move did not save. Pick one of the moves below.') : '';
      try { await app.updateModelContext({content: [{type: 'text', text: sc.text}]}); } catch (e) {}
    } else {
      bad = true; say = ((r && r.content) || []).map(c => c.text || '').join(' ') || 'No answer came back.';
    }
  } catch (e) { bad = true; say = 'That move did not save (' + (e && e.message || 'no answer') + ').'; }
  busy = false; render();
}

// play_watch: ask the host for the game as it stands now. Another player or the engine can move a BAR without a
// press on this card, so a manual press and a quiet check every 20 seconds redraw the new state when the digest moved.
async function watch(manual) {
  if (!app || !view || busy || watching) return;
  watching = true;
  try {
    const r = await app.callServerTool({name: 'play_watch', arguments: {game: view.game, digest: view.digest}});
    const sc = r && r.structuredContent;
    if (sc && sc.game && sc.digest) {
      if (sc.digest !== view.digest) {
        const kept = openMove && Array.isArray(sc.moves) ? sc.moves.find(m => m.n === openMove.n) : null;
        view = sc; openMove = kept || null; if (!kept) words = '';
        bad = !!sc.refused; fresh = false;
        say = manual ? 'This BAR changed. Here is the new state.' : 'This BAR changed.';
        render();
      } else if (manual) { bad = false; say = 'No change.'; render(); }
    } else if (manual) {
      bad = true; say = ((r && r.content) || []).map(c => c.text || '').join(' ') || 'Could not check for changes.'; render();
    }
  } catch (e) {
    if (manual) { bad = true; say = 'Could not check (' + (e && e.message || 'no answer') + ').'; render(); }
  }
  watching = false;
}

function mode(m) { if (!app || !modes.includes(m)) return; try { app.requestDisplayMode({mode: m}).catch(() => {}); } catch (e) {} }

root.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || !view) return;
  const d = t.dataset;
  if (d.move !== undefined) {
    const m = moveBy(Number(d.move)); if (!m || busy) return;
    if (m.needs === 'none') return press(String(m.n));
    openMove = openMove && openMove.n === m.n ? null : m; words = ''; bad = false; say = '';
    mode('fullscreen'); return render();
  }
  if (d.send !== undefined) {
    const m = moveBy(Number(d.send)); if (!m || busy) return;
    if (!words.trim()) { bad = true; say = 'Write your answer first.'; return render(); }
    return press(m.n + ': ' + words.trim());
  }
  if (d.back !== undefined) { openMove = null; words = ''; bad = false; say = ''; return render(); }
  if (d.watch !== undefined) return watch(true);
  if (d.open !== undefined) {
    try { await app.openLink({url: view.link}); } catch (err) { bad = true; say = 'Open this link instead: ' + view.link; render(); }
  }
});
root.addEventListener('input', e => { if (e.target.matches('textarea[data-words]')) words = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && openMove) { openMove = null; bad = false; say = ''; render(); } });

render();
if (!App || !PostMessageTransport) { say = 'The card could not start: its MCP Apps client did not load.'; render(); return; }
app = new App({name: 'Council Board play card', version: '1.0.0'}, {availableDisplayModes: ['inline', 'fullscreen']}, {autoResize: true});
app.ontoolresult = p => {
  if (!take(p && p.structuredContent)) {
    view = null; say = ((p && p.content) || []).map(c => c.text || '').join(' ') || 'No BAR came back.'; render();
  }
};
app.onhostcontextchanged = c => { try { if (c && Array.isArray(c.availableDisplayModes)) modes = c.availableDisplayModes; if (c && c.styles && c.styles.css && c.styles.css.fonts) applyHostFonts(c.styles.css.fonts); } catch (e) {} };
const transport = new PostMessageTransport(window.parent, window.parent);
const quietCheck = () => { if (ready && view && !busy && document.visibilityState !== 'hidden') watch(false); };
app.connect(transport).then(() => { ready = true; try { const c = app.getHostContext && app.getHostContext(); if (c && Array.isArray(c.availableDisplayModes)) modes = c.availableDisplayModes; } catch (e) {} setInterval(quietCheck, 20000); }).catch(e => { say = 'The card could not reach the chat (' + (e && e.message || 'no answer') + ').'; render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') quietCheck(); });
window.addEventListener('focus', quietCheck);
try { const q = new URLSearchParams(location.search).get('demo'); if (q) take(JSON.parse(q)); } catch (e) {}
window.__playCard = {take, watch, state: () => ({view, openMove, words, say, bad, busy, ready})};
})();
`

let cachedApp: string | null = null

/** The MCP App page for ui://council-board/play-card.html. Two scripts: the apps bundle and the card. */
export function playCardHtml(): string {
  if (cachedApp) return cachedApp
  cachedApp = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>BAR play card</title>'
    + '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
    + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Marcellus&display=swap">'
    + `<style>${STYLE}</style></head><body><main id="table"></main>`
    + `<script>${EXT_APPS_BUNDLE}</script><script>${SCRIPT}</script></body></html>`
  return cachedApp
}

export function readPlayResource(uri: string) {
  if (uri !== PLAY_CARD_URI) return null
  return { contents: [{ uri, mimeType: PLAY_RESOURCE.mimeType, text: playCardHtml(), _meta: PLAY_CARD_META }] }
}

const escHtml = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/**
 * The durable page: the same card for a host that prints no MCP App. It holds no token and no secret; the browser's
 * board session identifies the player, and each press posts {say, digest} to this page's own route.
 */
export function playPageHtml(view: PlayCardView): string {
  const data = JSON.stringify(view).replace(/</g, '\\u003c')
  const moves = view.moves.map((m) =>
    `<button type="button" class="mv" data-say="${escHtml(String(m.n))}"><i>${m.n}</i><span>${escHtml(m.line)}</span></button>`).join('')
  const script = `<script>
(() => {
const D=${data};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=id=>document.getElementById(id);
let view=D, open=null, busy=false;
function render(){
  $('game').textContent=view.game; $('phase').textContent=view.phase.replace(/_/g,' ');
  const t=$('text'); t.textContent=view.text; t.className='text'+(view.refused?' bad':'');
  const ms=$('moves');
  ms.innerHTML=view.moves.map(m=>'<button type="button" class="mv" data-move="'+m.n+'"'+(busy?' disabled':'')+'><i>'+m.n+'</i><span>'+esc(m.line)+(m.needs!=='none'?'<small>Needs your words</small>':'')+'</span></button>').join('');
  const tray=$('tray');
  if(open){ const m=view.moves.find(x=>x.n===open); tray.hidden=!m; if(m){ $('ask').textContent=m.line; $('send').dataset.send=String(m.n); $('send').disabled=busy; } }
  else tray.hidden=true;
  $('say').textContent=busy?'Saving…':(view.refused||'');
  $('say').className='say'+(view.refused?' bad':'');
}
async function press(say){
  if(busy) return; busy=true; render();
  try{
    const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({say,digest:view.digest})});
    const d=await r.json();
    if(d&&d.view){ view=d.view; open=null; $('words').value=''; }
    else { $('say').textContent=d&&d.error?d.error:'Not saved ('+r.status+')'; $('say').className='say bad'; }
  }catch(e){ $('say').textContent='Not saved ('+((e&&e.message)||'no answer')+')'; $('say').className='say bad'; }
  busy=false; render();
}
$('moves').addEventListener('click',e=>{
  const b=e.target.closest('button[data-move]'); if(!b) return;
  const m=view.moves.find(x=>x.n===Number(b.dataset.move)); if(!m) return;
  if(m.needs==='none') return press(String(m.n));
  open=open===m.n?null:m.n; render(); if(open) $('words').focus();
});
$('back').addEventListener('click',()=>{ open=null; render(); });
$('send').addEventListener('click',()=>{
  const m=view.moves.find(x=>x.n===Number($('send').dataset.send)); if(!m) return;
  const w=$('words').value.trim(); if(!w){ $('say').textContent='Write your answer first.'; $('say').className='say bad'; return; }
  press(m.n+': '+w);
});
render();
})();
</script>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>BAR ${escHtml(view.game)}</title><style>${STYLE}</style></head><body><main id="table">`
    + `<article class="card"><p class="kind">BAR · ${escHtml(view.game)}</p><h1 id="game">${escHtml(view.game)}</h1>`
    + `<p class="phase" id="phase">${escHtml(view.phase.replace(/_/g, ' '))}</p>`
    + `<pre class="text${view.refused ? ' bad' : ''}" id="text">${escHtml(view.text)}</pre>`
    + `<div class="moves" id="moves">${moves}</div>`
    + `<div class="tray" id="tray" hidden><b id="ask"></b><textarea id="words" placeholder="Your answer, in your own words" aria-label="Your answer"></textarea>`
    + `<button type="button" class="go" id="send">Send this answer</button></div>`
    + `<p class="say${view.refused ? ' bad' : ''}" id="say" role="status" aria-live="polite"></p>`
    + `<div class="links"><button type="button" class="back" id="back">Back to the moves</button></div>`
    + `</article></main>${script}</body></html>`
}

export function playPageMessage(title: string, message: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${escHtml(title)}</title><style>${STYLE}</style></head><body><main id="table">`
    + `<article class="card"><h1>${escHtml(title)}</h1><p class="text">${escHtml(message)}</p>`
    + `<p class="links"><a class="open" href="/board/council">Open the Council Board</a></p></article></main></body></html>`
}
