/* Chat on the Council Board (board-chat-wrapper, 2026-12-13). One floating button opens a sheet that talks about the card
   he last touched: his words save as chat/<card>--<time> through /api/board/saves (which wakes a Claude session), and
   replies appear here within seconds because the sheet asks /api/board/chat every 4 seconds while it is open and the tab
   is visible. Phone first: the sheet is a bottom sheet with 44px targets. No framework; it never reads or edits the page. */
(function () {
  if (window.__boardChat) return; window.__boardChat = true;
  var about = 'general', seen = {}, after = 0, timer = null, open = false;
  var css = document.createElement('style');
  css.textContent = '.bc-fab{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:40;min-width:56px;height:48px;border-radius:24px;border:1px solid var(--line,#999);background:var(--accent,#2b5c9e);color:var(--accent-ink,#fff);font:600 .95rem system-ui,sans-serif;cursor:pointer;padding:0 16px}'
    + '.bc{position:fixed;left:0;right:0;bottom:0;z-index:50;max-height:78vh;display:none;flex-direction:column;background:var(--panel,#fff);color:var(--ink,#111);border-top:2px solid var(--accent,#2b5c9e);padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));font:16px/1.4 system-ui,sans-serif}'
    + '.bc.on{display:flex}.bc-h{display:flex;gap:8px;align-items:center;justify-content:space-between}.bc-h b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.bc-x{width:44px;height:44px;border:1px solid var(--line,#999);border-radius:4px;background:none;color:inherit;font-size:1.3rem;cursor:pointer}'
    + '.bc-log{overflow:auto;flex:1;min-height:120px;margin:8px 0}.bc-m{margin:6px 0;padding:8px 10px;border-radius:10px;max-width:88%;white-space:pre-wrap;word-wrap:break-word}'
    + '.bc-m.me{background:var(--accent,#2b5c9e);color:var(--accent-ink,#fff);margin-left:auto}.bc-m.cl{background:rgba(127,127,127,.18)}.bc-w{opacity:.6;font-size:.85rem}'
    + '.bc-f{display:flex;gap:8px}.bc-f textarea{flex:1;font:inherit;min-height:44px;max-height:120px;border:1px solid var(--line,#999);border-radius:8px;padding:8px;background:inherit;color:inherit}'
    + '.bc-f button{min-width:64px;min-height:44px;border:0;border-radius:8px;background:var(--accent,#2b5c9e);color:var(--accent-ink,#fff);font:600 1rem system-ui,sans-serif;cursor:pointer}';
  document.head.appendChild(css);
  var fab = el('button', 'bc-fab', 'Chat'); fab.type = 'button'; fab.setAttribute('aria-label', 'Chat about a card');
  var box = el('div', 'bc'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Chat');
  var head = el('div', 'bc-h'), title = el('b', '', 'Chat'), x = el('button', 'bc-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close chat');
  head.appendChild(title); head.appendChild(x);
  var log = el('div', 'bc-log'); log.setAttribute('aria-live', 'polite');
  var form = el('form', 'bc-f'), ta = el('textarea'), go = el('button', '', 'Send'); ta.placeholder = 'Ask why this is here, answer it, or steer it'; ta.rows = 1; go.type = 'submit';
  form.appendChild(ta); form.appendChild(go);
  box.appendChild(head); box.appendChild(log); box.appendChild(form);
  document.body.appendChild(fab); document.body.appendChild(box);
  function el(t, c, txt) { var e = document.createElement(t); if (c) e.className = c; if (txt) e.textContent = txt; return e; }
  // The card he last touched: the nearest element carrying a card id. Taps on the chat itself are ignored.
  document.addEventListener('pointerdown', function (e) {
    var t = e.target; if (!t || !t.closest || t.closest('.bc,.bc-fab')) return;
    var n = t.closest('[data-id],[data-up-card],[data-iv-card],[data-step],[data-card],[data-row]');
    if (n) { var id = n.getAttribute('data-id') || n.getAttribute('data-up-card') || n.getAttribute('data-iv-card') || n.getAttribute('data-step') || n.getAttribute('data-card') || n.getAttribute('data-row'); if (id && id.length < 160) about = id; }
  }, true);
  function show(m) {
    if (seen[m.id]) return; seen[m.id] = 1;
    var d = el('div', 'bc-m ' + (m.from === 'wendell' ? 'me' : 'cl'), m.text); log.appendChild(d); log.scrollTop = log.scrollHeight;
  }
  function pull() {
    if (!open || document.hidden) return;
    fetch('/api/board/chat?about=' + encodeURIComponent(about) + '&after=' + after, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (!j || j.about !== about) return; (j.messages || []).forEach(show); after = j.next || after; })
      .catch(function () {});
  }
  function load() { log.textContent = ''; seen = {}; after = 0; title.textContent = about === 'general' ? 'Chat: the board' : 'Chat: ' + about; pull(); }
  function toggle(on) {
    open = on; box.classList.toggle('on', on); fab.style.display = on ? 'none' : '';
    clearInterval(timer); if (on) { load(); timer = setInterval(pull, 4000); ta.focus(); }
  }
  fab.addEventListener('click', function () { toggle(true); }); x.addEventListener('click', function () { toggle(false); });
  document.addEventListener('visibilitychange', pull);
  form.addEventListener('submit', function (e) {
    e.preventDefault(); var text = ta.value.trim(); if (!text) return;
    var now = new Date(), id = about + '--' + now.getTime().toString(36);
    go.disabled = true;
    fetch('/api/board/saves', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ board: 'council', collection: 'chat', docId: id, mode: 'set', data: { about: about, from: 'wendell', text: text, savedAt: now.toISOString() } }) })
      .then(function (r) { if (!r.ok) throw new Error(r.status); ta.value = ''; var w = el('div', 'bc-w', 'Sent. Claude replies here when it has read it.'); log.appendChild(w); setTimeout(function () { w.remove(); }, 6000); pull(); })
      .catch(function () { var w = el('div', 'bc-w', 'Not sent. Check your connection and try again.'); log.appendChild(w); })
      .then(function () { go.disabled = false; });
  });
})();
