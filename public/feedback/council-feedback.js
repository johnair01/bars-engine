/* In-game feedback note window for game pages we serve, wired to the Council Board MCP.
 *
 * Open it any of these ways:
 *   - On a phone or tablet: tap the "Feedback" button in the bottom corner (shown on touch devices; set
 *     window.CouncilFeedback.launcher or <script data-launcher="off"> to change it).
 *   - On a computer: press F1 while playing.
 * The current frame is captured first, then this note window opens on top.
 *   Mark area    drag (touch or mouse) a numbered box over the page
 *   Mark object  tap or click a page element to tag it (selector, tag, text and box)
 *   Undo         remove the last mark
 *   Put it down  close the window and clear the note: the header button, a tap or press outside the sheet, a swipe
 *                down on its header, or Esc (Esc, the pick bar and the buttons also cancel a mark in progress)
 *   Send to the Board  send the note; it lands as a work ticket on the Council Board. On a computer Enter also sends
 *                and Shift+Enter adds a new line. On a touch device Enter adds a new line, because the on-screen
 *                keyboard has no Shift+Enter.
 * The last 20 seconds of play input (pointer, wheel and game keys) ride along. Nothing typed in the note box is
 * recorded: events inside the window are ignored. The page carries the surface, URL, viewport and marks; each mark's
 * x, y, w and h are fractions of the viewport (0 to 1).
 *
 * The look follows the merged unified UI work (Six-faces-council pass unified-ui-1 and builds 1 to 3) through the
 * shared UI tokens (public/ui/tokens.css, --ui-*): colours, the two font families, the 14px reading floor, the 44px
 * touch target, spacing, one ease and the focus ring. Each colour read has the token's dusk value and light value as
 * fallbacks, so a /live page with no token stylesheet still follows the phone: light on a light phone, dusk on a dark
 * one. No global page style is changed.
 *
 * Sending goes to the MCP tool post_feedback (Council Board, https://bars-engine.vercel.app/api/mcp):
 *   1. a signed-in board session, through the same-origin bridge POST /api/feedback/note (never from a sandboxed
 *      /live page, whose opaque origin sends no cookie);
 *   2. else a token the page already holds: window.CouncilFeedback.token, <script data-token>, a
 *      <meta name="council-feedback-token"> tag, or ?token= / ?council_token= / ?menu_token= in the page URL, held for
 *      the tab in sessionStorage. No token is ever hardcoded here;
 *   3. else the note is held on the page (localStorage key council-feedback-held) and the window says plainly that no
 *      token is available.
 *
 * Include it with one tag: <script src="/feedback/council-feedback.js" defer></script>
 * Options (all optional) go on window.CouncilFeedback or the script tag: token, endpoint, surface, capture(),
 * launcher (true, false or leave unset to show the button on touch devices only).
 * This file is loaded only by development builds: the /live shell adds it when src/lib/live/feedback.ts says so.
 */
(function () {
  'use strict'

  var W = window
  var D = document
  if (W.__councilFeedbackLoaded) return
  W.__councilFeedbackLoaded = true

  var DEFAULT_MCP = 'https://bars-engine.vercel.app/api/mcp'
  var TRAIL_MS = 20000
  var MAX_TRAIL = 300
  var MAX_NOTE = 4000
  var HOLD_KEY = 'council-feedback-held'
  var TOKEN_KEY = 'council-feedback-token'
  var DEFAULT_HINT = 'Marks: 1, 2… in the note. Send to the Board files a work ticket. Enter sends, Shift+Enter new line, Esc puts it down.'
  var TOUCH_HINT = 'Marks: 1, 2… in the note. Send to the Board files a work ticket.'
  var cfg = W.CouncilFeedback || {}
  var scriptEl = D.currentScript || (function () {
    var all = D.querySelectorAll('script[src*="council-feedback"]')
    return all.length ? all[all.length - 1] : null
  })()
  var sandboxed = W.location.origin === 'null' || W.origin === 'null'

  var state = { open: false, sending: false, shot: null, marks: [], mode: null, hovered: null, lastMove: 0, lastPointer: null }
  var trail = []
  var pickHandlers = null
  var areaDrag = null
  var clickSwallow = null

  // ---- config -------------------------------------------------------------------------------------------------

  // An option read live off window.CouncilFeedback, so a page can set it before or after this script loads.
  function opt(name) {
    var c = W.CouncilFeedback
    if (c && c[name] !== undefined && c[name] !== null && c[name] !== '') return c[name]
    return cfg[name]
  }

  function endpoint() {
    if (opt('endpoint')) return String(opt('endpoint'))
    if (scriptEl && scriptEl.getAttribute('data-mcp')) return scriptEl.getAttribute('data-mcp')
    if (W.location.hostname === 'localhost' || W.location.hostname === '127.0.0.1') return W.location.origin + '/api/mcp'
    return DEFAULT_MCP
  }

  function surface() {
    if (opt('surface')) return String(opt('surface'))
    if (scriptEl && scriptEl.getAttribute('data-surface')) return scriptEl.getAttribute('data-surface')
    var m = /^\/live\/([^/]+)/.exec(W.location.pathname || '')
    if (m) return m[1]
    return String(W.location.pathname || 'page').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'page'
  }

  function tokenInfo() {
    if (opt('token')) return { token: String(opt('token')), from: 'page config' }
    if (scriptEl && scriptEl.getAttribute('data-token')) return { token: scriptEl.getAttribute('data-token'), from: 'script tag' }
    var meta = D.querySelector('meta[name="council-feedback-token"]')
    if (meta && meta.getAttribute('content')) return { token: meta.getAttribute('content'), from: 'meta tag' }
    try {
      var q = new URLSearchParams(W.location.search || '')
      var qt = q.get('council_token') || q.get('token') || q.get('menu_token')
      if (qt) return { token: qt, from: 'page URL' }
    } catch (e) { /* no URLSearchParams: keep looking */ }
    try {
      var st = W.sessionStorage.getItem(TOKEN_KEY)
      if (st) return { token: st, from: 'this tab' }
    } catch (e) { /* storage unavailable */ }
    return null
  }

  function tokenChip() {
    var t = tokenInfo()
    if (t) return 'token: ' + t.from
    return sandboxed ? 'no token on this page' : 'board session, else page token, else held'
  }

  /** A phone or tablet: no hover, coarse pointer. It gets the Feedback button and the bottom sheet. */
  function isTouch() {
    try {
      return !!(W.matchMedia && W.matchMedia('(hover: none), (pointer: coarse)').matches)
    } catch (e) { return false }
  }

  function touchMode() {
    if (state.lastPointer === 'touch') return true
    if (state.lastPointer === 'mouse' || state.lastPointer === 'pen') return false
    return isTouch()
  }

  function wantsLauncher() {
    var o = opt('launcher')
    if (o === false) return false
    if (o === true) return true
    if (scriptEl && scriptEl.hasAttribute('data-launcher')) {
      var dl = String(scriptEl.getAttribute('data-launcher')).toLowerCase()
      if (dl === 'off' || dl === '0' || dl === 'false') return false
      if (dl === 'on' || dl === '1' || dl === 'true') return true
    }
    if (isTouch()) return true
    return !!(W.navigator && W.navigator.maxTouchPoints > 0)
  }

  // ---- style block -------------------------------------------------------------------------------------------
  // Every colour, font, size, radius, space, ease and touch target comes from a --ui-* token in /ui/tokens.css. The
  // colour reads are aliased on #cf-root as --cf-*: the token value wins when the stylesheet is linked, and the
  // fallback follows the phone when it is not (dusk by default, light under prefers-color-scheme). All selectors are
  // rooted in #cf-root (or the temporary [data-cf-hot] outline), so the page's own styles are never touched.

  var BODY = 'var(--ui-body, "Atkinson Hyperlegible", "Segoe UI", system-ui, sans-serif)'
  var DISPLAY = 'var(--ui-display, "Marcellus", Georgia, serif)'
  var READ = 'var(--ui-read-min, 14px)'
  var TOUCH = 'var(--ui-touch, 44px)'
  var S1 = 'var(--ui-s1, 4px)'
  var S2 = 'var(--ui-s2, 8px)'
  var S3 = 'var(--ui-s3, 12px)'
  var S4 = 'var(--ui-s4, 16px)'
  var S5 = 'var(--ui-s5, 24px)'
  var EASE = 'var(--ui-ease, cubic-bezier(.2,.8,.2,1))'

  var TOKEN_ALIASES = '--cf-bg:var(--ui-bg, #140e0b);--cf-panel:var(--ui-panel, #2b1e16);--cf-ink:var(--ui-ink, #f6ecdc);--cf-muted:var(--ui-muted, #c9b49a);--cf-line:var(--ui-line, #4a3828);--cf-accent:var(--ui-accent, #5fc2ba);--cf-accent-ink:var(--ui-accent-ink, #0f1a19);--cf-warn:var(--ui-warn, #e8a06e);--cf-ok:var(--ui-ok, #7cc488);--cf-brass:var(--ui-brass, #b8914a);--cf-brass-hi:var(--ui-brass-hi, #e6c98a);--cf-shade:color-mix(in srgb, black 55%, transparent);--cf-shade-soft:color-mix(in srgb, black 40%, transparent)'
  var LIGHT_ALIASES = '--cf-bg:var(--ui-bg, #f6f5f1);--cf-panel:var(--ui-panel, #ffffff);--cf-ink:var(--ui-ink, #1d1f1e);--cf-muted:var(--ui-muted, #5d625f);--cf-line:var(--ui-line, #d9d8d1);--cf-accent:var(--ui-accent, #1f6f6a);--cf-accent-ink:var(--ui-accent-ink, #ffffff);--cf-warn:var(--ui-warn, #9a4b1e);--cf-ok:var(--ui-ok, #2f7a3b);--cf-brass:var(--ui-brass, #b8914a);--cf-brass-hi:var(--ui-brass-hi, #e6c98a)'

  var CSS = [
    '#cf-root{position:fixed;inset:0;z-index:2147483000;pointer-events:none;color:var(--cf-ink);font:400 ' + READ + '/1.4 ' + BODY + ';-webkit-tap-highlight-color:transparent;' + TOKEN_ALIASES + '}',
    '@media (prefers-color-scheme: light){#cf-root{' + LIGHT_ALIASES + '}}',
    '#cf-root *{box-sizing:border-box}',
    '#cf-root .cf-marks{position:absolute;inset:0;pointer-events:none}',
    '#cf-root.cf-drawing .cf-marks{pointer-events:auto;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none}',
    '#cf-root .cf-box{position:absolute;border:2px solid var(--cf-brass-hi);background:color-mix(in srgb, var(--cf-brass-hi) 16%, transparent);border-radius:var(--ui-r-card, 10px);box-shadow:0 0 0 1px var(--cf-shade-soft),0 0 calc(12px * var(--ui-loud, .92)) color-mix(in srgb, var(--cf-brass-hi) 35%, transparent)}',
    '#cf-root .cf-box b{position:absolute;left:calc(-1 * ' + S3 + ');top:calc(-1 * ' + S3 + ');min-width:24px;height:24px;padding:0 ' + S2 + ';border-radius:var(--ui-r-pill, 999px);background:var(--cf-brass-hi);color:var(--cf-bg);font:700 14px/24px ' + BODY + ';text-align:center}',
    '#cf-root .cf-launch{display:none;position:absolute;right:calc(' + S4 + ' + env(safe-area-inset-right, 0px));bottom:calc(' + S4 + ' + env(safe-area-inset-bottom, 0px));align-items:center;justify-content:center;min-height:' + TOUCH + ';min-width:' + TOUCH + ';padding:0 ' + S4 + ';border-radius:var(--ui-r-pill, 999px);background:var(--cf-panel);color:var(--cf-ink);border:2px solid var(--cf-brass);box-shadow:0 ' + S2 + ' 22px var(--cf-shade);font:600 ' + READ + '/1 ' + BODY + ';pointer-events:auto}',
    '#cf-root.cf-has-launcher:not(.cf-open):not(.cf-picking):not(.cf-drawing) .cf-launch{display:inline-flex}',
    '#cf-root .cf-win{position:absolute;left:50%;bottom:' + S4 + ';transform:translateX(-50%);width:min(580px,calc(100vw - ' + S4 + '));max-height:min(74vh,600px);display:none;flex-direction:column;background:var(--cf-panel);color:var(--cf-ink);border:1px solid var(--cf-line);border-radius:var(--ui-r-card, 10px);box-shadow:0 14px 44px var(--cf-shade);pointer-events:auto;overflow:hidden}',
    '#cf-root.cf-open .cf-win{display:flex}',
    '#cf-root.cf-picking .cf-win{display:none}',
    '#cf-root .cf-pickbar{display:none;position:absolute;left:50%;top:calc(' + S4 + ' + env(safe-area-inset-top, 0px));transform:translateX(-50%);align-items:center;justify-content:center;max-width:calc(100vw - ' + S5 + ');min-height:' + TOUCH + ';padding:' + S3 + ' ' + S4 + ';border-radius:var(--ui-r-pill, 999px);background:var(--cf-panel);border:1px solid var(--cf-brass-hi);color:var(--cf-ink);font:600 ' + READ + '/1.3 ' + BODY + ';text-align:center;pointer-events:auto;cursor:pointer;box-shadow:0 ' + S2 + ' 22px var(--cf-shade)}',
    '#cf-root.cf-picking .cf-pickbar{display:flex}',
    '#cf-root .cf-head{display:flex;align-items:flex-start;justify-content:space-between;gap:' + S2 + ';padding:' + S3 + ' ' + S3 + ' ' + S2 + ';touch-action:none}',
    '#cf-root .cf-title{font:700 16px/1.25 ' + DISPLAY + '}',
    '#cf-root .cf-chip{display:inline-block;margin-top:' + S1 + ';font:400 ' + READ + '/1.3 ' + BODY + ';color:var(--cf-muted)}',
    '#cf-root .cf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:' + S2 + ';padding:' + S1 + ' ' + S3 + ' ' + S2 + '}',
    '#cf-root button{font:600 ' + READ + '/1.2 ' + BODY + ';color:var(--cf-ink);background:var(--cf-bg);border:1px solid var(--cf-line);border-radius:var(--ui-r-card, 10px);padding:' + S2 + ' ' + S3 + ';min-height:' + TOUCH + ';min-width:' + TOUCH + ';cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;pointer-events:auto;transition:border-color .15s ' + EASE + ',background-color .15s ' + EASE + ',transform .08s ' + EASE + '}',
    '#cf-root button:hover{border-color:var(--cf-brass-hi)}',
    '#cf-root button:active:not(:disabled){transform:scale(.97)}',
    '#cf-root button:disabled{opacity:.45;cursor:default}',
    '#cf-root button:focus-visible,#cf-root .cf-note:focus-visible{outline:2px solid var(--cf-ink);outline-offset:2px}',
    '#cf-root button.cf-on{background:var(--cf-accent);color:var(--cf-accent-ink);border-color:var(--cf-accent);box-shadow:0 0 calc(10px * var(--ui-loud, .92)) color-mix(in srgb, var(--cf-accent) 40%, transparent)}',
    '#cf-root .cf-thumb{margin-left:auto;display:flex;align-items:center;color:var(--cf-muted);font:400 ' + READ + '/1.3 ' + BODY + '}',
    '#cf-root .cf-thumb img{height:' + TOUCH + ';width:auto;border-radius:var(--ui-r-card, 10px);border:1px solid var(--cf-line);display:block}',
    '#cf-root .cf-list{list-style:none;margin:0;padding:0 ' + S3 + ';max-height:110px;overflow:auto;display:flex;flex-direction:column;gap:' + S1 + '}',
    '#cf-root .cf-list:empty{display:none}',
    '#cf-root .cf-list li{font:400 ' + READ + '/1.35 ' + BODY + ';color:var(--cf-ink);display:flex;gap:' + S2 + ';align-items:baseline}',
    '#cf-root .cf-list li b{display:inline-block;min-width:22px;height:22px;border-radius:var(--ui-r-pill, 999px);background:var(--cf-brass-hi);color:var(--cf-bg);font:700 14px/22px ' + BODY + ';text-align:center}',
    '#cf-root .cf-note{margin:' + S2 + ' ' + S3 + ' 0;min-height:64px;max-height:160px;resize:vertical;background:var(--cf-bg);color:var(--cf-ink);border:1px solid var(--cf-line);border-radius:var(--ui-r-card, 10px);padding:' + S3 + ';font:400 16px/1.4 ' + BODY + ';outline:none}',
    '#cf-root .cf-note:focus{border-color:var(--cf-brass-hi)}',
    '#cf-root .cf-note::placeholder{color:var(--cf-muted);opacity:1}',
    '#cf-root .cf-status{margin:' + S2 + ' ' + S3 + ' 0;font:400 ' + READ + '/1.35 ' + BODY + ';color:var(--cf-muted);white-space:pre-wrap;word-break:break-word;max-height:90px;overflow:auto}',
    '#cf-root .cf-status:empty{display:none}',
    '#cf-root .cf-status[data-kind="ok"]{color:var(--cf-ok)}',
    '#cf-root .cf-status[data-kind="warn"]{color:var(--cf-warn)}',
    '#cf-root .cf-foot{display:flex;align-items:center;gap:' + S2 + ';padding:' + S3 + '}',
    '#cf-root .cf-hint{flex:1;font:400 ' + READ + '/1.35 ' + BODY + ';color:var(--cf-muted)}',
    '#cf-root .cf-send{min-width:88px}',
    '[data-cf-hot]{outline:2px solid var(--ui-brass-hi, #e6c98a) !important;outline-offset:1px !important;cursor:crosshair !important}',
    '@media (max-width:640px){',
    '#cf-root .cf-win{left:0;right:0;bottom:0;transform:none;width:100%;max-height:min(88vh,88dvh);border-radius:var(--ui-r-face, 18px) var(--ui-r-face, 18px) 0 0;border-left:0;border-right:0;border-bottom:0;padding-bottom:env(safe-area-inset-bottom, 0px)}',
    '#cf-root .cf-bar{gap:' + S2 + ';padding:' + S1 + ' ' + S3 + ' ' + S2 + '}',
    '#cf-root .cf-bar button{flex:1 1 30%;padding:' + S2 + ' ' + S2 + '}',
    '#cf-root .cf-thumb{margin-left:0;width:100%}',
    '#cf-root .cf-thumb img{height:calc(' + TOUCH + ' - ' + S1 + ')}',
    '#cf-root .cf-list{max-height:84px}',
    '#cf-root .cf-note{min-height:84px;max-height:30vh;resize:none}',
    '#cf-root .cf-hint{display:none}',
    '#cf-root .cf-send{flex:1;min-width:96px}',
    '}',
    '@media (prefers-reduced-motion:reduce){#cf-root button{transition:none}}',
  ].join('\n')

  // ---- dom ---------------------------------------------------------------------------------------------------

  function el(tag, cls, text) {
    var e = D.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    return e
  }
  function button(label, cls) {
    var b = el('button', cls || '', label)
    b.type = 'button'
    return b
  }

  var style = el('style')
  style.id = 'council-feedback-style'
  style.textContent = CSS
  ;(D.head || D.documentElement).appendChild(style)

  var root = el('div')
  root.id = 'cf-root'
  var launch = button('Feedback', 'cf-launch')
  launch.setAttribute('aria-label', 'Open feedback note')
  var layer = el('div', 'cf-marks')
  var pickbar = button('', 'cf-pickbar')
  var win = el('div', 'cf-win')
  win.setAttribute('role', 'dialog')
  win.setAttribute('aria-label', 'Feedback note')

  var head = el('div', 'cf-head')
  var title = el('div', 'cf-title', 'Feedback note — ' + surface())
  var chip = el('span', 'cf-chip')
  chip.textContent = tokenChip()
  var headText = el('div')
  headText.appendChild(title)
  headText.appendChild(chip)
  var closeBtn = button('Put it down', 'cf-close')
  closeBtn.setAttribute('aria-label', 'Put it down: close the feedback note and clear it')
  head.appendChild(headText)
  head.appendChild(closeBtn)

  var bar = el('div', 'cf-bar')
  var bArea = button('Mark area')
  var bObj = button('Mark object')
  var bUndo = button('Undo')
  var thumb = el('div', 'cf-thumb')
  bar.appendChild(bArea)
  bar.appendChild(bObj)
  bar.appendChild(bUndo)
  bar.appendChild(thumb)

  var list = el('ol', 'cf-list')
  var ta = el('textarea', 'cf-note')
  ta.rows = 2
  ta.maxLength = MAX_NOTE
  ta.setAttribute('aria-label', 'Feedback note text')

  var statusEl = el('div', 'cf-status')
  statusEl.setAttribute('role', 'status')
  statusEl.setAttribute('aria-live', 'polite')

  var foot = el('div', 'cf-foot')
  var hint = el('span', 'cf-hint', DEFAULT_HINT)
  var sendBtn = button('Send to the Board', 'cf-send')
  foot.appendChild(hint)
  foot.appendChild(sendBtn)

  win.appendChild(head)
  win.appendChild(bar)
  win.appendChild(list)
  win.appendChild(ta)
  win.appendChild(statusEl)
  win.appendChild(foot)
  root.appendChild(launch)
  root.appendChild(layer)
  root.appendChild(pickbar)
  root.appendChild(win)
  ;(D.body || D.documentElement).appendChild(root)

  function refreshCopy() {
    var touch = touchMode()
    ta.placeholder = touch
      ? 'Write a short note. Use the mark numbers, like "1" or "2". Tap Send to the Board.'
      : 'Write a short note. Use the mark numbers, like "1" or "2". Enter sends, Shift+Enter is a new line, Esc puts it down.'
    pickbar.textContent = touch ? 'Tap the object to tag it. Tap here to cancel.' : 'Click the object to tag it. Click here to cancel.'
    hint.textContent = state.mode === 'area'
      ? (touch ? 'Drag a box on the page. Tap Mark area to stop.' : 'Drag a box on the page. Esc cancels.')
      : state.mode === 'object'
        ? (touch ? 'Tap the object to tag it.' : 'Click the object to tag it. Esc cancels.')
        : (touch ? TOUCH_HINT : DEFAULT_HINT)
  }

  function setStatus(text, kind) {
    statusEl.textContent = text || ''
    if (kind) statusEl.setAttribute('data-kind', kind)
    else statusEl.removeAttribute('data-kind')
  }

  root.classList.toggle('cf-has-launcher', wantsLauncher())
  refreshCopy()

  // ---- marks -------------------------------------------------------------------------------------------------

  function pct(v) { return Math.round(v * 100) + '%' }

  function describeMark(m) {
    var where = pct(m.x) + ', ' + pct(m.y)
    if (m.kind === 'object') return 'object · ' + (m.label || 'tagged object') + ' · at ' + where
    return 'area · ' + pct(m.w) + ' × ' + pct(m.h) + ' at ' + where
  }

  function render() {
    list.textContent = ''
    layer.textContent = ''
    state.marks.forEach(function (m) {
      var li = el('li')
      li.appendChild(el('b', '', String(m.n)))
      li.appendChild(el('span', '', describeMark(m)))
      list.appendChild(li)
      if (m.w > 0 && m.h > 0) {
        var box = el('div', 'cf-box')
        box.style.left = (m.x * 100) + '%'
        box.style.top = (m.y * 100) + '%'
        box.style.width = (m.w * 100) + '%'
        box.style.height = (m.h * 100) + '%'
        box.appendChild(el('b', '', String(m.n)))
        layer.appendChild(box)
      }
    })
    bUndo.disabled = state.marks.length === 0
    bArea.classList.toggle('cf-on', state.mode === 'area')
    bObj.classList.toggle('cf-on', state.mode === 'object')
    bArea.setAttribute('aria-pressed', state.mode === 'area' ? 'true' : 'false')
    bObj.setAttribute('aria-pressed', state.mode === 'object' ? 'true' : 'false')
    root.classList.toggle('cf-has-launcher', wantsLauncher())
  }

  function addMark(m) {
    m.n = state.marks.length + 1
    state.marks.push(m)
    render()
  }

  function undoMark() {
    if (!state.marks.length) return
    state.marks.pop()
    render()
  }

  function setMode(m) {
    if (state.mode === 'object') endPick()
    if (state.mode === 'area') endAreaDrag()
    state.mode = m
    root.classList.toggle('cf-drawing', m === 'area')
    root.classList.toggle('cf-picking', m === 'object')
    if (m === 'object') startPick()
    refreshCopy()
    render()
  }

  // ---- area marking: pointer events, so mouse, pen and touch drags all draw the box -------------------------

  function endAreaDrag() {
    if (!areaDrag) return
    var d = areaDrag
    areaDrag = null
    W.removeEventListener('pointermove', d.move, true)
    W.removeEventListener('pointerup', d.up, true)
    W.removeEventListener('pointercancel', d.cancel, true)
    if (d.box && d.box.parentNode) d.box.parentNode.removeChild(d.box)
  }

  layer.addEventListener('pointerdown', function (e) {
    if (state.mode !== 'area') return
    if (e.button !== undefined && e.button !== 0) return
    if (e.isPrimary === false) return
    e.preventDefault()
    endAreaDrag()
    var x0 = e.clientX
    var y0 = e.clientY
    var box = el('div', 'cf-box')
    layer.appendChild(box)
    try { layer.setPointerCapture(e.pointerId) } catch (err) { /* capture is optional */ }
    function moveBox(x1, y1) {
      box.style.left = Math.min(x0, x1) + 'px'
      box.style.top = Math.min(y0, y1) + 'px'
      box.style.width = Math.abs(x1 - x0) + 'px'
      box.style.height = Math.abs(y1 - y0) + 'px'
    }
    var id = e.pointerId
    function move(ev) {
      if (ev.pointerId !== id) return
      moveBox(ev.clientX, ev.clientY)
    }
    function up(ev) {
      if (ev.pointerId !== id) return
      var left = Math.min(x0, ev.clientX)
      var top = Math.min(y0, ev.clientY)
      var w = Math.abs(ev.clientX - x0)
      var h = Math.abs(ev.clientY - y0)
      var vw = W.innerWidth || 1
      var vh = W.innerHeight || 1
      endAreaDrag()
      setMode(null)
      if (w >= 8 && h >= 8) addMark({ kind: 'area', x: left / vw, y: top / vh, w: w / vw, h: h / vh })
    }
    function cancel(ev) {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== id) return
      endAreaDrag()
      if (state.mode === 'area') setMode(null)
    }
    areaDrag = { id: id, box: box, move: move, up: up, cancel: cancel }
    W.addEventListener('pointermove', move, true)
    W.addEventListener('pointerup', up, true)
    W.addEventListener('pointercancel', cancel, true)
  })

  // ---- object picking: tap or click an element to tag it ----------------------------------------------------

  function unhover() {
    if (state.hovered) {
      try { state.hovered.removeAttribute('data-cf-hot') } catch (e) { /* not an element */ }
      state.hovered = null
    }
  }

  function selectorFor(t) {
    var parts = []
    var node = t
    var depth = 0
    while (node && node.nodeType === 1 && node !== D.body && node !== D.documentElement && depth < 4) {
      var s = node.tagName.toLowerCase()
      if (node.id) {
        s += '#' + String(node.id).replace(/[^A-Za-z0-9_-]/g, '')
        parts.unshift(s)
        break
      }
      var cls = (typeof node.className === 'string' ? node.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
      if (cls.length) s += '.' + cls.map(function (c) { return c.replace(/[^A-Za-z0-9_-]/g, '') }).filter(Boolean).join('.')
      var idx = 1
      var sib = node
      while (sib && (sib = sib.previousElementSibling)) if (sib.tagName === node.tagName) idx++
      s += ':nth-of-type(' + idx + ')'
      parts.unshift(s)
      node = node.parentNode
      depth++
    }
    return parts.join(' > ').slice(0, 200)
  }

  function pickElement(t) {
    var r
    try { r = t.getBoundingClientRect() } catch (e) { return }
    var vw = W.innerWidth || 1
    var vh = W.innerHeight || 1
    var sel = selectorFor(t)
    var text = (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    var target = { tag: t.tagName.toLowerCase(), selector: sel }
    if (t.id) target.id = String(t.id).slice(0, 80)
    if (text) target.text = text
    addMark({
      kind: 'object',
      x: Math.max(0, r.left) / vw,
      y: Math.max(0, r.top) / vh,
      w: Math.max(0, r.width) / vw,
      h: Math.max(0, r.height) / vh,
      label: sel,
      target: target,
    })
  }

  /** Swallow the click or tap the browser synthesizes after the tagging press, so the page does not act on it. */
  function swallowNextClick() {
    if (clickSwallow) clickSwallow.end()
    var stop = function (e) {
      if (e.target && e.target.nodeType === 1 && (e.target === root || root.contains(e.target))) return
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
    }
    var timer = setTimeout(end, 500)
    function end() {
      clearTimeout(timer)
      W.removeEventListener('click', stop, true)
      W.removeEventListener('mouseup', stop, true)
      W.removeEventListener('touchend', stop, true)
      if (clickSwallow && clickSwallow.end === end) clickSwallow = null
    }
    clickSwallow = { end: end }
    W.addEventListener('click', stop, true)
    W.addEventListener('mouseup', stop, true)
    W.addEventListener('touchend', stop, true)
  }

  function pickable(t) {
    return !!(t && t.nodeType === 1 && t !== root && !root.contains(t) && t !== D.documentElement && t !== D.body)
  }

  function startPick() {
    state.hovered = null
    var block = function (e) {
      if (e.target && e.target.nodeType === 1 && (e.target === root || root.contains(e.target))) return
      e.stopPropagation()
      if (e.preventDefault && e.cancelable) e.preventDefault()
    }
    var over = function (e) {
      if (e.pointerType === 'touch') return
      var t = e.target
      if (!pickable(t) || t === state.hovered) return
      unhover()
      state.hovered = t
      try { t.setAttribute('data-cf-hot', '') } catch (err) { /* ignore */ }
    }
    var down = function (e) {
      var t = e.target
      if (t && t.nodeType === 1 && (t === root || root.contains(t))) return
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        var at = D.elementFromPoint && D.elementFromPoint(e.clientX, e.clientY)
        if (at) t = at
      }
      if (!pickable(t)) {
        if (state.mode === 'object') setMode(null)
        return
      }
      setMode(null)
      pickElement(t)
      swallowNextClick()
    }
    var click = function (e) {
      if (e.target && e.target.nodeType === 1 && (e.target === root || root.contains(e.target))) return
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
    }
    pickHandlers = { block: block, over: over, down: down, click: click }
    W.addEventListener('pointermove', over, true)
    W.addEventListener('pointerover', over, true)
    W.addEventListener('pointerdown', down, true)
    W.addEventListener('touchend', block, true)
    W.addEventListener('mousedown', block, true)
    W.addEventListener('mouseup', block, true)
    W.addEventListener('click', click, true)
  }

  function endPick() {
    unhover()
    if (!pickHandlers) return
    var h = pickHandlers
    pickHandlers = null
    W.removeEventListener('pointermove', h.over, true)
    W.removeEventListener('pointerover', h.over, true)
    W.removeEventListener('pointerdown', h.down, true)
    W.removeEventListener('touchend', h.block, true)
    W.removeEventListener('mousedown', h.block, true)
    W.removeEventListener('mouseup', h.block, true)
    W.removeEventListener('click', h.click, true)
  }

  // ---- frame capture -----------------------------------------------------------------------------------------

  function inUi(t) { return !!(t && t.closest && t.closest('#cf-root')) }

  function pickCanvas() {
    var best = null
    var area = 0
    var all = D.querySelectorAll('canvas')
    for (var i = 0; i < all.length; i++) {
      var c = all[i]
      if (inUi(c)) continue
      var r = c.getBoundingClientRect()
      if (r.width < 32 || r.height < 32) continue
      var vis = W.getComputedStyle(c).visibility
      if (vis === 'hidden' || vis === 'collapse') continue
      var a = Math.min(r.width, W.innerWidth || r.width) * Math.min(r.height, W.innerHeight || r.height)
      if (a > area) { area = a; best = c }
    }
    return best
  }

  function downscale(c, maxEdge) {
    try {
      var w = c.width || 1
      var h = c.height || 1
      var scale = Math.min(1, maxEdge / Math.max(w, h))
      var out = D.createElement('canvas')
      out.width = Math.max(1, Math.round(w * scale))
      out.height = Math.max(1, Math.round(h * scale))
      var ctx = out.getContext('2d')
      ctx.drawImage(c, 0, 0, out.width, out.height)
      return out.toDataURL('image/jpeg', 0.82)
    } catch (e) { return null }
  }

  function readCanvas(c) {
    var data = c.toDataURL('image/png')
    if (!data || data.length < 200) return null
    if (data.length > 2800000) {
      var small = downscale(c, 1400)
      if (small) data = small
    }
    return { data: data, type: data.indexOf('data:image/jpeg') === 0 ? 'image/jpeg' : 'image/png' }
  }

  function captureFrame(done) {
    if (typeof opt('capture') === 'function') {
      try {
        var custom = opt('capture')()
        if (custom && custom.data) { done(custom); return }
      } catch (e) { /* fall through to the canvas reader */ }
    }
    var c = pickCanvas()
    if (!c) { done(null); return }
    var finished = false
    function finish(shot) {
      if (finished) return
      finished = true
      done(shot)
    }
    // Read in the next animation frame, after the game's own draw callback for that frame and before compositing.
    if (W.requestAnimationFrame) {
      W.requestAnimationFrame(function () {
        try { finish(readCanvas(c)) } catch (e) { finish(null) }
      })
    }
    setTimeout(function () { finish(null) }, 250)
  }

  // ---- the last 20 seconds of play input ---------------------------------------------------------------------

  function pushEvent(ev) {
    var now = Date.now()
    ev.t = now
    trail.push(ev)
    var cut = now - TRAIL_MS
    while (trail.length && trail[0].t < cut) trail.shift()
    if (trail.length > MAX_TRAIL) trail.splice(0, trail.length - MAX_TRAIL)
  }
  function fx(e) { return Math.round(Math.min(1, Math.max(0, e.clientX / (W.innerWidth || 1))) * 10000) / 10000 }
  function fy(e) { return Math.round(Math.min(1, Math.max(0, e.clientY / (W.innerHeight || 1))) * 10000) / 10000 }

  W.addEventListener('pointerdown', function (e) {
    var p = e.pointerType || 'mouse'
    if (state.lastPointer !== p) {
      state.lastPointer = p
      refreshCopy()
    }
    if (inUi(e.target)) return
    pushEvent({ type: 'down', x: fx(e), y: fy(e), button: e.button || 0 })
  }, true)
  W.addEventListener('pointermove', function (e) {
    if (inUi(e.target)) return
    var ts = e.timeStamp || Date.now()
    if (ts >= state.lastMove && ts - state.lastMove < 70) return
    state.lastMove = ts
    pushEvent({ type: 'move', x: fx(e), y: fy(e) })
  }, true)
  W.addEventListener('pointerup', function (e) {
    if (inUi(e.target)) return
    pushEvent({ type: 'up', x: fx(e), y: fy(e), button: e.button || 0 })
  }, true)
  W.addEventListener('pointercancel', function (e) {
    if (inUi(e.target)) return
    pushEvent({ type: 'up', x: fx(e), y: fy(e), button: e.button || 0 })
  }, true)
  W.addEventListener('wheel', function (e) {
    if (inUi(e.target)) return
    pushEvent({ type: 'wheel', x: fx(e), y: fy(e), dy: Math.round(e.deltaY || 0), dx: Math.round(e.deltaX || 0) })
  }, { capture: true, passive: true })
  W.addEventListener('keydown', function (e) {
    if (inUi(e.target)) return // nothing typed in the note box is recorded
    pushEvent({ type: 'key', key: String(e.key || '').slice(0, 24) })
  }, true)

  // ---- window open / close -----------------------------------------------------------------------------------

  function openWindow(shot) {
    if (state.mode) setMode(null)
    state.open = true
    state.shot = shot || null
    state.marks = []
    setStatus('', '')
    thumb.textContent = ''
    if (state.shot) {
      var im = D.createElement('img')
      im.alt = 'Captured frame'
      im.src = state.shot.data
      thumb.appendChild(im)
    } else {
      thumb.textContent = 'no frame captured'
    }
    chip.textContent = tokenChip()
    refreshCopy()
    render()
    root.classList.add('cf-open')
    // On a phone, do not pop the on-screen keyboard over the sheet before the player has chosen a mark.
    if (!touchMode()) setTimeout(function () { try { ta.focus() } catch (e) { /* ignore */ } }, 0)
  }

  function closeWindow(clearNote) {
    if (state.mode) setMode(null)
    state.open = false
    state.marks = []
    state.shot = null
    root.classList.remove('cf-open')
    layer.textContent = ''
    list.textContent = ''
    if (clearNote) ta.value = ''
    setStatus('', '')
  }

  // ---- keys --------------------------------------------------------------------------------------------------

  W.addEventListener('keydown', function (e) {
    if (e.key !== 'F1') return
    e.preventDefault()
    e.stopPropagation()
    if (state.mode) { setMode(null); return }
    if (state.open) return
    captureFrame(openWindow)
  }, true)

  W.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.mode) {
      e.preventDefault()
      e.stopPropagation()
      setMode(null)
    }
  }, true)

  root.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeWindow(true)
      return
    }
    if (e.key === 'F1') { e.stopPropagation(); return }
    if (e.target === ta && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touchMode()) {
      e.preventDefault()
      sendNote()
    }
  }, true)

  // ---- sending -----------------------------------------------------------------------------------------------

  function buildPayload(noteText) {
    var now = Date.now()
    var events = trail.filter(function (e) { return e.t >= now - TRAIL_MS }).slice(-MAX_TRAIL)
    var payload = {
      note: noteText,
      surface: surface(),
      pageUrl: W.location.href,
      pageTitle: String(D.title || '').slice(0, 200),
      viewport: { w: W.innerWidth || 0, h: W.innerHeight || 0 },
      marks: state.marks.map(function (m) {
        var out = { n: m.n, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h }
        if (m.label) out.label = m.label
        if (m.target) out.target = m.target
        return out
      }),
      inputTrail: events,
      at: new Date(now).toISOString(),
      by: 'in-game-feedback-widget',
    }
    if (state.shot && state.shot.data) payload.screenshot = { data: state.shot.data, type: state.shot.type || 'image/png' }
    return payload
  }

  function clean(t) { return String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) }

  function callMcp(token, payload) {
    var body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'post_feedback', arguments: payload },
    }
    return fetch(endpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.text().then(function (text) {
        if (!r.ok) return { ok: false, status: r.status, detail: clean(text) }
        var j
        try { j = JSON.parse(text) } catch (e) { return { ok: false, status: r.status, detail: 'the MCP answer was not JSON' } }
        if (j.error) return { ok: false, status: r.status, detail: clean(j.error.message || JSON.stringify(j.error)) }
        var res = j.result || {}
        var t = res.content && res.content[0] && res.content[0].text ? res.content[0].text : ''
        if (res.isError) return { ok: false, status: r.status, detail: clean(t) }
        var parsed
        try { parsed = JSON.parse(t) } catch (e) { parsed = { raw: t } }
        return { ok: true, status: r.status, result: parsed }
      })
    }).catch(function (e) {
      return {
        ok: false, status: 0,
        detail: 'Could not reach the Council MCP at ' + endpoint() + ' (' + ((e && e.message) || 'network or CORS error') + ').',
      }
    })
  }

  function viaToken(payload, pt) {
    if (!pt) return Promise.resolve({ ok: false, via: 'none', status: 0, detail: '' })
    return callMcp(pt.token, payload).then(function (res) {
      res.via = 'page token (' + pt.from + ')'
      return res
    })
  }

  function deliver(payload) {
    var pt = tokenInfo()
    if (pt && pt.from === 'page URL') {
      try { W.sessionStorage.setItem(TOKEN_KEY, pt.token) } catch (e) { /* storage unavailable */ }
    }
    if (sandboxed) return viaToken(payload, pt)
    return fetch('/api/feedback/note', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(function (r) {
      if (r.ok) {
        return r.json().then(function (j) { return { ok: true, via: 'board session', result: j } })
      }
      if (r.status === 401 || r.status === 403) return viaToken(payload, pt)
      return r.text().then(function (t) { return { ok: false, via: 'board session', status: r.status, detail: clean(t) } })
    }).catch(function () { return viaToken(payload, pt) })
  }

  function hold(payload) {
    var list = []
    try { list = JSON.parse(W.localStorage.getItem(HOLD_KEY) || '[]') } catch (e) { list = [] }
    if (!Array.isArray(list)) list = []
    list.push(payload)
    list = list.slice(-10)
    try {
      W.localStorage.setItem(HOLD_KEY, JSON.stringify(list))
      return list.length
    } catch (e) {
      try {
        var slim = list.map(function (p) {
          var c = {}
          for (var k in p) if (k !== 'screenshot') c[k] = p[k]
          return c
        })
        W.localStorage.setItem(HOLD_KEY, JSON.stringify(slim))
        return slim.length
      } catch (e2) { return 0 }
    }
  }

  function sendNote() {
    if (state.sending) return
    var text = ta.value.trim()
    if (!text) {
      setStatus('Write a short note first.', 'warn')
      if (!touchMode()) { try { ta.focus() } catch (e) { /* ignore */ } }
      return
    }
    state.sending = true
    sendBtn.disabled = true
    setStatus('Sending…', '')
    var payload = buildPayload(text)
    deliver(payload).then(function (res) {
      state.sending = false
      sendBtn.disabled = false
      if (res.ok) {
        var r = res.result || {}
        var t = r.ticket || {}
        var msg = 'Saved as ticket ' + (t.id || '?') + (t.lane ? ' (' + t.lane + ')' : '') + ' via ' + res.via + '.'
        if (r.picture && r.picture.sha) msg += ' Picture ' + String(r.picture.sha).slice(0, 12) + '.'
        setStatus(msg, 'ok')
        try { W.dispatchEvent(new CustomEvent('council-feedback:sent', { detail: r })) } catch (e) { /* old browser */ }
        setTimeout(function () { if (state.open) closeWindow(true) }, 1500)
        return
      }
      var held = hold(payload)
      var heldLine = held ? ' Note held on this page only (' + held + ' held).' : ' The note could not be held on this page.'
      var msg2
      if (res.status === 401) msg2 = 'The token was refused (401).' + heldLine + (res.detail ? ' ' + res.detail : '')
      else if (res.status === 403) msg2 = 'This token may not post feedback (403).' + heldLine + (res.detail ? ' ' + res.detail : '')
      else if (res.via === 'none') msg2 = held
        ? 'No token is available. This note is held on this page only (' + held + ' held), not sent. Pass ?token= or sign in to the board.'
        : 'No token is available. This note was not sent and could not be held on this page. Pass ?token= or sign in to the board.'
      else msg2 = 'Not sent' + (res.status ? ' (' + res.status + ')' : '') + '.' + heldLine + (res.detail ? ' ' + res.detail : '')
      setStatus(msg2, 'warn')
      try { W.dispatchEvent(new CustomEvent('council-feedback:held', { detail: { status: res.status, via: res.via, detail: res.detail } })) } catch (e) { /* old browser */ }
    })
  }

  // ---- put it down: the shared back move (tap or press outside, swipe down on the header, Esc, the button) ------

  // A press on the page outside the sheet closes the window and does not act on the page.
  W.addEventListener('pointerdown', function (e) {
    if (!state.open || state.mode) return
    if (e.target && e.target.nodeType === 1 && (e.target === root || root.contains(e.target))) return
    e.preventDefault()
    e.stopPropagation()
    swallowNextClick()
    closeWindow(true)
  }, true)

  // A swipe down on the sheet header closes the window.
  var swipe = null
  head.addEventListener('pointerdown', function (e) {
    if (!state.open || state.mode) return
    if (e.button !== undefined && e.button !== 0) return
    if (e.isPrimary === false) return
    if (e.target && e.target.closest && e.target.closest('button')) return
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY }
    try { if (head.setPointerCapture) head.setPointerCapture(e.pointerId) } catch (err) { /* capture is optional */ }
  })
  head.addEventListener('pointermove', function (e) {
    if (!swipe || e.pointerId !== swipe.id) return
    if (e.clientY - swipe.y > 56 && Math.abs(e.clientX - swipe.x) < 60) {
      swipe = null
      closeWindow(true)
    }
  })
  function endSwipe(e) { if (swipe && (!e || e.pointerId === swipe.id)) swipe = null }
  head.addEventListener('pointerup', endSwipe)
  head.addEventListener('pointercancel', endSwipe)

  launch.addEventListener('click', function (e) {
    e.preventDefault()
    if (state.mode) { setMode(null); return }
    if (state.open) return
    captureFrame(openWindow)
  })
  closeBtn.addEventListener('click', function () { if (state.open) closeWindow(true) })
  pickbar.addEventListener('click', function (e) { e.preventDefault(); if (state.mode === 'object') setMode(null) })
  bArea.addEventListener('click', function () { setMode(state.mode === 'area' ? null : 'area') })
  bObj.addEventListener('click', function () { setMode(state.mode === 'object' ? null : 'object') })
  bUndo.addEventListener('click', undoMark)
  sendBtn.addEventListener('click', sendNote)

  // ---- public handle -----------------------------------------------------------------------------------------

  W.CouncilFeedback = Object.assign({}, cfg, {
    version: '1.2.0',
    open: function () { if (!state.open) captureFrame(openWindow) },
    close: function () { if (state.open) closeWindow(true) },
    markArea: function () { if (state.open) setMode('area') },
    markObject: function () { if (state.open) setMode('object') },
    undo: undoMark,
    showLauncher: function (on) {
      W.CouncilFeedback.launcher = on !== false
      root.classList.toggle('cf-has-launcher', wantsLauncher())
    },
    state: function () {
      var t = tokenInfo()
      return {
        open: state.open, marks: state.marks.slice(), trail: trail.length, sandboxed: sandboxed,
        token: t ? t.from : null, endpoint: endpoint(), surface: surface(),
        touch: touchMode(), launcher: wantsLauncher(),
      }
    },
    held: function () {
      try { return JSON.parse(W.localStorage.getItem(HOLD_KEY) || '[]') } catch (e) { return [] }
    },
  })
  D.documentElement.setAttribute('data-council-feedback', 'on')
})()
