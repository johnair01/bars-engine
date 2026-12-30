import { EXT_APPS_BUNDLE } from '@/lib/board/look-app/ext-apps-bundle.generated'
import { BOARD_APP_META, BOARD_APP_URI, BOARD_APP_RESOURCE } from './board-app'

/**
 * The Council Board view page (ui://council-board/board-view.html).
 *
 * It draws one screen per result: open (list_open), rows (read_rows), answers (read_answers), decisions
 * (decision_queue) and close (close_read / close_say). It holds no state of its own and reaches no network directly:
 * links open through the host (openLink), and the evening close's reply goes through the host as close_say.
 */

const STYLE = String.raw`
:root{--ui-bg:#140e0b;--ui-panel:#2b1e16;--ui-ink:#f6ecdc;--ui-muted:#c9b49a;--ui-brass:#b8914a;--ui-brass-hi:#e6c98a;--ui-brass-lo:#5e4520;
  --ui-display:"Marcellus",Georgia,serif;--ui-body:"Atkinson Hyperlegible","Segoe UI",system-ui,sans-serif;--fc:#2f9e9e;
  --ui-ease:cubic-bezier(.2,.8,.2,1);color-scheme:dark}
*{box-sizing:border-box}
html,body{margin:0;background:transparent}
body{font:400 16px/1.45 var(--ui-body);color:var(--ui-ink);padding:14px 10px 18px;display:flex;justify-content:center}
#table{width:100%;max-width:620px}
.wait{font:400 18px/1.3 var(--ui-display);color:var(--ui-muted);margin:40px 0}
.board{width:100%;border-radius:14px;padding:20px 18px 18px;background:radial-gradient(120% 70% at 50% 0%,#2a1d15 0%,var(--ui-bg) 62%),var(--ui-bg);
  box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--fc) 70%,transparent),inset 0 0 0 3px var(--fc),inset 0 0 0 6px var(--ui-bg),
    inset 0 0 0 7px color-mix(in oklab,var(--ui-brass) 55%,transparent),0 16px 30px rgba(0,0,0,.5)}
.kind{margin:0 0 6px;font:700 12px/1 var(--ui-body);letter-spacing:.12em;text-transform:uppercase;color:var(--ui-brass-hi)}
h1{margin:0;font:400 24px/1.2 var(--ui-display);overflow-wrap:break-word}
h2{margin:18px 0 8px;font:400 18px/1.2 var(--ui-display);color:var(--ui-brass-hi)}
.sub{margin:6px 0 0;font-size:14px;color:var(--ui-muted)}
.list{display:flex;flex-direction:column;gap:10px;margin-top:14px}
.item{padding:12px;border-radius:10px;background:rgba(255,236,210,.05);box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--ui-brass) 35%,transparent)}
.item b{display:block;font:400 17px/1.25 var(--ui-display);overflow-wrap:break-word}
.item p{margin:5px 0 0;font-size:14px;color:var(--ui-muted);overflow-wrap:break-word}
.item .ask{color:var(--ui-ink);font-size:15px}
.item .meta{margin-top:6px;font-size:12px;color:var(--ui-muted);overflow-wrap:break-word}
.fields{margin:6px 0 0;padding:0;list-style:none;font-size:13px;color:var(--ui-muted);overflow-wrap:anywhere}
.fields li{margin-top:3px}
.fields b{display:inline;font:700 12px/1.2 var(--ui-body);color:var(--ui-brass-hi);text-transform:uppercase;letter-spacing:.06em}
.badge{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:10px;font:700 11px/1.6 var(--ui-body);text-transform:uppercase;letter-spacing:.05em;
  background:color-mix(in oklab,var(--ui-brass) 30%,transparent);color:var(--ui-brass-hi)}
.badge.open{background:color-mix(in oklab,var(--fc) 35%,transparent);color:#d7f3f3}
.badge.answered{background:color-mix(in oklab,#3f9e5c 40%,transparent);color:#e2f6e6}
.badge.unsettled{background:color-mix(in oklab,#c8323a 45%,transparent);color:#ffe3e3}
.text{white-space:pre-wrap;word-break:break-word;margin:14px 0 0;padding:12px;border-radius:10px;background:rgba(255,236,210,.05);
  font:400 15px/1.5 var(--ui-body);color:var(--ui-ink)}
.text.bad{box-shadow:inset 0 0 0 1px #ffb38a}
textarea{width:100%;min-height:76px;margin-top:12px;font:400 15px/1.4 var(--ui-body);border:1px solid color-mix(in oklab,var(--ui-ink) 35%,transparent);
  border-radius:10px;padding:8px 10px;background:rgba(255,236,210,.06);color:var(--ui-ink)}
textarea::placeholder{color:var(--ui-muted)}
.go{align-self:flex-start;margin-top:10px;font:700 15px/1 var(--ui-body);min-height:44px;padding:0 18px;border:0;border-radius:22px;color:#fff;cursor:pointer;
  background:radial-gradient(circle at 30% 20%,color-mix(in oklab,var(--fc) 80%,#000),color-mix(in oklab,var(--fc) 55%,#000))}
.go:disabled{cursor:progress;opacity:.6}
.say{min-height:20px;margin:10px 0 0;font-size:14px;font-weight:700;color:var(--ui-ink)}
.say.bad{color:#ffb38a}
.links{display:flex;gap:16px;flex-wrap:wrap;margin-top:14px}
.open{all:unset;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;font-size:14px;color:var(--ui-muted);
  text-decoration:underline;text-underline-offset:3px}
.open:focus-visible,.go:focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.empty{font:400 18px/1.3 var(--ui-display);color:var(--ui-muted);margin:14px 0 0}
`

const SCRIPT = String.raw`
(() => {
const {App, PostMessageTransport, applyHostFonts} = window.McpExtApps || {};
const root = document.getElementById('table');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let view = null, say = '', bad = false, busy = false, words = '', ready = false, app = null;
const val = v => typeof v === 'string' ? v.trim() : '';
const label = (d, id) => val(d.lookTitle) || val(d.title) || val(d.q) || val(d.name) || val(d.term) || id;
const linkOf = d => /^https:\/\//.test(val(d.href)) ? d.href : '';
const openBtn = (url, text) => url ? '<button type="button" class="open" data-open="' + esc(url) + '">' + esc(text || 'Open on the board') + '</button>' : '';
const show = (v) => { try { return typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return String(v); } };

function openScreen(v) {
  const qs = (v.questions || []).map(q => '<article class="item"><b>' + esc(q.q || q.id) + '</b>'
    + '<p class="meta">' + esc(q.id) + (q.postedAt ? ' · ' + esc(q.postedAt.slice(0, 10)) : '') + (q.stakes && q.stakes.total ? ' · unblocks ' + esc(q.stakes.total) : '') + '</p>'
    + (q.link ? '<div class="links">' + openBtn(q.link, 'Open this look') + '</div>' : '') + '</article>').join('');
  const turns = (v.battleTurns || []).map(t => '<article class="item"><b>' + esc(t.name || t.battle) + '</b>'
    + '<p class="meta">' + esc(t.battle) + ' · round ' + esc(t.round) + '</p>'
    + '<p>Waiting on: ' + esc((t.open || []).join(', ')) + '</p></article>').join('');
  const lanes = Object.entries(v.readyTickets || {}).map(([lane, r]) => {
    const ts = (r && r.tickets) || [];
    return '<article class="item"><b>' + esc(lane) + '</b><p class="meta">' + esc((r && r.count) || ts.length) + ' ready ticket(s)</p>'
      + ts.map(t => '<p>' + esc(t.title) + (t.owner ? ' · ' + esc(t.owner) : '') + '</p>').join('') + '</article>';
  }).join('');
  const failed = (v.failed || []).map(f => '<p class="say bad">' + esc(f.read || 'read') + ' could not be read: ' + esc(f.detail || '') + '</p>').join('');
  return '<p class="kind">Council Board · open</p><h1>What is open</h1>'
    + '<p class="sub">' + esc(v.totalQuestions || 0) + ' open question(s)' + (v.asOf ? ' · as of ' + esc(v.asOf.slice(0, 16).replace('T', ' ')) : '') + '</p>'
    + failed
    + '<h2>Waiting on him</h2>' + (qs || '<p class="empty">No open question waits on him.</p>')
    + (turns ? '<h2>Open battle turns</h2>' + turns : '')
    + (lanes ? '<h2>Ready tickets by lane</h2>' + lanes : '');
}

function rowsScreen(v) {
  const rows = (v.rows || []).map(row => {
    const d = row.data && typeof row.data === 'object' ? row.data : {};
    const fields = Object.keys(d).filter(k => k !== 'board').map(k => {
      const x = d[k];
      if (x === null || x === undefined || x === '') return '';
      return '<li><b>' + esc(k) + '</b> ' + esc(show(x).slice(0, 600)) + '</li>';
    }).join('');
    const meta = [v.collection, d.kind, d.status, row.postedVia ? 'posted via ' + row.postedVia : '', row.savedAt ? 'saved ' + row.savedAt.slice(0, 16).replace('T', ' ') : '']
      .filter(Boolean).map(esc).join(' · ');
    return '<article class="item"><b>' + esc(label(d, row.id)) + '</b><p class="meta">' + esc(row.id) + ' · ' + meta + '</p>'
      + (row.data ? '<ul class="fields">' + fields + '</ul>' : '<p>Nothing is stored under this id.</p>') + '</article>';
  }).join('');
  const guesses = Object.entries(v.didYouMean || {}).map(([id, hits]) =>
    '<p class="sub">' + esc(id) + ' is not stored. Near names: ' + esc((hits || []).map(h => h.docId).join(', ')) + '</p>').join('');
  return '<p class="kind">Council Board · ' + esc(v.collection || 'rows') + '</p><h1>Board rows</h1>'
    + '<p class="sub">' + esc((v.rows || []).length) + ' row(s) read</p>'
    + (guesses || '') + (rows || '<p class="empty">No rows came back.</p>');
}

function answersScreen(v) {
  const items = (v.answers || []).map(a => {
    const state = val(a.state) || 'unknown';
    const words = a.steer ? '<p class="ask">In his words: ' + esc(a.steer) + '</p>' : '';
    const parts = Array.isArray(a.between) ? a.between.map(b => '<p class="ask">' + esc(b.label || b.choice || '') + (b.steer ? ': ' + esc(b.steer) : '') + '</p>').join('') : '';
    return '<article class="item"><b>' + esc(a.id) + '<span class="badge ' + esc(state) + '">' + esc(state) + '</span></b>'
      + (a.label || a.choice ? '<p class="ask">' + esc(a.label || a.choice) + '</p>' : '') + words + parts
      + '<p class="meta">' + [a.via ? 'via ' + a.via : '', a.savedAt ? 'saved ' + a.savedAt : ''].filter(Boolean).map(esc).join(' · ') + '</p></article>';
  }).join('');
  return '<p class="kind">Council Board · answers</p><h1>His answers</h1>'
    + '<p class="sub">' + esc((v.answers || []).length) + ' row(s)</p>'
    + (items || '<p class="empty">No answers came back.</p>');
}

function decisionsScreen(v) {
  const items = (v.decisions || []).map((d, i) => '<article class="item"><b>' + (i + 1) + '. ' + esc(d.title || d.id) + '</b>'
    + (d.ask ? '<p class="ask">' + esc(d.ask) + '</p>' : '')
    + (Array.isArray(d.options) && d.options.length ? '<p>' + esc(d.options.join(' / ')) + '</p>' : '')
    + '<p class="meta">' + [d.id, d.basicMove ? 'move ' + d.basicMove : '', d.defaultOnTimeout ? 'if he does not answer: ' + d.defaultOnTimeout : ''].filter(Boolean).map(esc).join(' · ') + '</p>'
    + (d.link ? '<div class="links">' + openBtn(d.link, 'Open on the board') + '</div>' : '') + '</article>').join('');
  return '<p class="kind">Council Board · decisions</p><h1>The top open decisions</h1>'
    + '<p class="sub">Call show_look with an id to draw its card.</p>'
    + (items || '<p class="empty">No decision is open right now.</p>');
}

function closeScreen(v) {
  const open = v.status === 'open';
  return '<p class="kind">Evening close · ' + esc(v.date || '') + '</p><h1>The close</h1>'
    + '<p class="sub">' + esc((v.status || '').replace(/_/g, ' ')) + (v.move ? ' · move ' + esc(String(v.move).replace(/_/g, ' ')) : '') + '</p>'
    + '<pre class="text' + (v.error ? ' bad' : '') + '">' + esc(v.text || '') + '</pre>'
    + (open ? '<textarea data-words placeholder="Your reply at this move" aria-label="Your reply"></textarea>'
      + '<button type="button" class="go" data-send' + (busy ? ' disabled' : '') + '>Send this reply</button>' : '')
    + (v.ticketId ? '<p class="meta">Sent ticket ' + esc(v.ticketId) + '</p>' : '');
}

function render() {
  if (!view) { root.innerHTML = '<p class="wait" role="status">' + esc(say || 'Drawing the board view…') + '</p>'; return; }
  let body = '';
  if (view.screen === 'open') body = openScreen(view);
  else if (view.screen === 'rows') body = rowsScreen(view);
  else if (view.screen === 'answers') body = answersScreen(view);
  else if (view.screen === 'decisions') body = decisionsScreen(view);
  else if (view.screen === 'close') body = closeScreen(view);
  else body = '<h1>Council Board</h1><p class="empty">This screen is not one this view draws.</p>';
  root.innerHTML = '<section class="board">' + body
    + '<p class="say' + (bad ? ' bad' : '') + '" role="status" aria-live="polite">' + esc(say) + '</p></section>';
}

function take(sc, note) {
  if (!sc || typeof sc !== 'object' || !sc.screen) return false;
  view = sc; say = note || ''; bad = !!sc.error; busy = false; render(); return true;
}

async function sendClose() {
  if (!view || view.screen !== 'close' || busy) return;
  if (!words.trim()) { bad = true; say = 'Write your reply first.'; return render(); }
  busy = true; bad = false; say = 'Saving…'; render();
  try {
    const r = await app.callServerTool({name: 'close_say', arguments: {say: words.trim(), date: view.date}});
    const sc = r && r.structuredContent;
    if (sc && sc.screen === 'close') {
      words = '';
      if (sc.error) { view = sc; busy = false; bad = true; say = sc.error; return render(); }
      return take(sc, 'Saved.');
    }
    busy = false; bad = true;
    say = ((r && r.content) || []).map(c => c.text || '').join(' ') || 'That reply did not save.';
    render();
  } catch (e) {
    busy = false; bad = true; say = 'That reply did not save (' + (e && e.message || 'no answer') + ').'; render();
  }
}

root.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.send !== undefined) return sendClose();
  const url = t.dataset.open; if (!url) return;
  try { await app.openLink({url}); } catch (err) { bad = true; say = 'Open this link instead: ' + url; render(); }
});
root.addEventListener('input', e => { if (e.target.matches('textarea[data-words]')) words = e.target.value; });

render();
if (!App || !PostMessageTransport) { say = 'The board view could not start: its MCP Apps client did not load.'; render(); return; }
app = new App({name: 'Council Board view', version: '1.0.0'}, {availableDisplayModes: ['inline', 'fullscreen']}, {autoResize: true});
app.ontoolresult = p => {
  if (!take(p && p.structuredContent)) {
    view = null; say = ((p && p.content) || []).map(c => c.text || '').join(' ') || 'No board screen came back.'; render();
  }
};
app.onhostcontextchanged = c => { try { if (c && c.styles && c.styles.css && c.styles.css.fonts) applyHostFonts(c.styles.css.fonts); } catch (e) {} };
const transport = new PostMessageTransport(window.parent, window.parent);
app.connect(transport).then(() => { ready = true; }).catch(e => { say = 'The board view could not reach the chat (' + (e && e.message || 'no answer') + ').'; render(); });
try { const q = new URLSearchParams(location.search).get('demo'); if (q) take(JSON.parse(q)); } catch (e) {}
window.__boardView = {take, state: () => ({view, say, bad, busy, words, ready})};
})();
`

let cached: string | null = null

/** The MCP App page for ui://council-board/board-view.html. Two scripts: the apps bundle and the view. */
export function boardAppHtml(): string {
  if (cached) return cached
  cached = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>Council Board view</title>'
    + '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
    + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Marcellus&display=swap">'
    + `<style>${STYLE}</style></head><body><main id="table"></main>`
    + `<script>${EXT_APPS_BUNDLE}</script><script>${SCRIPT}</script></body></html>`
  return cached
}

export function readBoardResource(uri: string) {
  if (uri !== BOARD_APP_URI) return null
  return { contents: [{ uri, mimeType: BOARD_APP_RESOURCE.mimeType, text: boardAppHtml(), _meta: BOARD_APP_META }] }
}
