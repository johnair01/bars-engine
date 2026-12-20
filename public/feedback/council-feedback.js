/* In-game feedback note window for game pages we serve, wired to the Council Board MCP.
 *
 * Press F1 while playing: the current frame is captured first, then this note window opens on top.
 *   Mark area    drag a numbered box over the page
 *   Mark object  click a page element to tag it (selector, tag, text and box)
 *   Undo         remove the last mark
 *   Enter        send      Shift+Enter  new line      Esc  cancel (or cancel a mark in progress)
 * The last 20 seconds of play input (pointer, wheel and game keys) ride along. Nothing typed in the note box is
 * recorded: events inside the window are ignored. The page carries the surface, URL, viewport and marks; each mark's
 * x, y, w and h are fractions of the viewport (0 to 1).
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
 * Options (all optional) go on window.CouncilFeedback or the script tag: token, endpoint, surface, capture().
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
  var DEFAULT_HINT = 'Marks: 1, 2… in the note. Enter sends, Shift+Enter new line, Esc cancels.'
  var cfg = W.CouncilFeedback || {}
  var scriptEl = D.currentScript || (function () {
    var all = D.querySelectorAll('script[src*="council-feedback"]')
    return all.length ? all[all.length - 1] : null
  })()
  var sandboxed = W.location.origin === 'null' || W.origin === 'null'

  var state = { open: false, sending: false, shot: null, marks: [], mode: null, hovered: null, lastMove: 0 }
  var trail = []
  var pickHandlers = null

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

  // ---- style block -------------------------------------------------------------------------------------------

  var CSS = [
    '#cf-root{position:fixed;inset:0;z-index:2147483000;pointer-events:none;font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f4efe4}',
    '#cf-root *{box-sizing:border-box}',
    '#cf-root .cf-marks{position:absolute;inset:0;pointer-events:none}',
    '#cf-root.cf-drawing .cf-marks{pointer-events:auto;cursor:crosshair}',
    '#cf-root .cf-box{position:absolute;border:2px solid #ffd166;background:rgba(255,209,102,.14);border-radius:4px;box-shadow:0 0 0 1px rgba(0,0,0,.55)}',
    '#cf-root .cf-box b{position:absolute;left:-10px;top:-10px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#ffd166;color:#15181c;font:700 12px/20px system-ui,sans-serif;text-align:center}',
    '#cf-root .cf-win{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);width:min(580px,calc(100vw - 16px));max-height:min(74vh,600px);display:flex;flex-direction:column;background:#14181d;border:1px solid #3a4452;border-radius:12px;box-shadow:0 14px 44px rgba(0,0,0,.6);pointer-events:auto;overflow:hidden}',
    '#cf-root.cf-picking .cf-win{display:none}',
    '#cf-root .cf-pickbar{display:none;position:absolute;left:50%;top:14px;transform:translateX(-50%);padding:9px 16px;border-radius:999px;background:#14181d;border:1px solid #ffd166;color:#f4efe4;font:600 13px system-ui,sans-serif;pointer-events:none;white-space:nowrap;box-shadow:0 6px 22px rgba(0,0,0,.5)}',
    '#cf-root.cf-picking .cf-pickbar{display:block}',
    '#cf-root .cf-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px 6px}',
    '#cf-root .cf-title{font:700 14px system-ui,sans-serif}',
    '#cf-root .cf-chip{display:inline-block;margin-top:2px;font:12px system-ui,sans-serif;color:#9fb0c3}',
    '#cf-root .cf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:4px 12px 8px}',
    '#cf-root button{font:600 13px system-ui,sans-serif;color:#f4efe4;background:#232c37;border:1px solid #445163;border-radius:8px;padding:7px 11px;cursor:pointer;min-height:34px}',
    '#cf-root button:hover{background:#2c3847}',
    '#cf-root button:disabled{opacity:.55;cursor:default}',
    '#cf-root button.cf-on{background:#ffd166;color:#15181c;border-color:#ffd166}',
    '#cf-root .cf-thumb{margin-left:auto;display:flex;align-items:center;color:#9fb0c3;font:12px system-ui,sans-serif}',
    '#cf-root .cf-thumb img{height:34px;width:auto;border-radius:5px;border:1px solid #445163;display:block}',
    '#cf-root .cf-list{list-style:none;margin:0;padding:0 12px;max-height:110px;overflow:auto;display:flex;flex-direction:column;gap:3px}',
    '#cf-root .cf-list li{font:12px system-ui,sans-serif;color:#d7dee7;display:flex;gap:6px;align-items:baseline}',
    '#cf-root .cf-list li b{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#ffd166;color:#15181c;font:700 11px/18px system-ui,sans-serif;text-align:center}',
    '#cf-root .cf-note{margin:8px 12px 0;min-height:64px;max-height:160px;resize:vertical;background:#0f1317;color:#f4efe4;border:1px solid #445163;border-radius:8px;padding:9px 10px;font:14px/1.4 system-ui,sans-serif;outline:none}',
    '#cf-root .cf-note:focus{border-color:#ffd166}',
    '#cf-root .cf-status{margin:6px 12px 0;font:12px/1.35 system-ui,sans-serif;color:#9fb0c3;white-space:pre-wrap;word-break:break-word;max-height:76px;overflow:auto}',
    '#cf-root .cf-status:empty{display:none}',
    '#cf-root .cf-status[data-kind="ok"]{color:#8fe3a8}',
    '#cf-root .cf-status[data-kind="warn"]{color:#ffcf7a}',
    '#cf-root .cf-foot{display:flex;align-items:center;gap:8px;padding:8px 12px 12px}',
    '#cf-root .cf-hint{flex:1;font:12px system-ui,sans-serif;color:#9fb0c3}',
    '#cf-root .cf-hot{outline:2px solid #ffd166 !important;outline-offset:1px !important;cursor:crosshair !important}',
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
  root.style.display = 'none'
  var layer = el('div', 'cf-marks')
  var pickbar = el('div', 'cf-pickbar', 'Click the object to tag it. Esc cancels.')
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
  head.appendChild(headText)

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
  ta.placeholder = 'Write a short note. Use the mark numbers, like "1" or "2". Enter sends, Shift+Enter is a new line, Esc cancels.'

  var statusEl = el('div', 'cf-status')
  statusEl.setAttribute('role', 'status')
  statusEl.setAttribute('aria-live', 'polite')

  var foot = el('div', 'cf-foot')
  var hint = el('span', 'cf-hint', DEFAULT_HINT)
  var sendBtn = button('Send', 'cf-send')
  foot.appendChild(hint)
  foot.appendChild(sendBtn)

  win.appendChild(head)
  win.appendChild(bar)
  win.appendChild(list)
  win.appendChild(ta)
  win.appendChild(statusEl)
  win.appendChild(foot)
  root.appendChild(layer)
  root.appendChild(pickbar)
  root.appendChild(win)
  ;(D.body || D.documentElement).appendChild(root)

  function setStatus(text, kind) {
    statusEl.textContent = text || ''
    if (kind) statusEl.setAttribute('data-kind', kind)
    else statusEl.removeAttribute('data-kind')
  }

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
    state.mode = m
    root.classList.toggle('cf-drawing', m === 'area')
    root.classList.toggle('cf-picking', m === 'object')
    if (m === 'object') startPick()
    hint.textContent = m === 'area' ? 'Drag a box on the page. Esc cancels.'
      : m === 'object' ? 'Click the object to tag it. Esc cancels.'
      : DEFAULT_HINT
    render()
  }

  layer.addEventListener('mousedown', function (e) {
    if (state.mode !== 'area' || e.button !== 0) return
    e.preventDefault()
    var x0 = e.clientX
    var y0 = e.clientY
    var box = el('div', 'cf-box')
    layer.appendChild(box)
    function moveBox(x1, y1) {
      box.style.left = Math.min(x0, x1) + 'px'
      box.style.top = Math.min(y0, y1) + 'px'
      box.style.width = Math.abs(x1 - x0) + 'px'
      box.style.height = Math.abs(y1 - y0) + 'px'
    }
    function move(ev) { moveBox(ev.clientX, ev.clientY) }
    function up(ev) {
      W.removeEventListener('mousemove', move, true)
      W.removeEventListener('mouseup', up, true)
      if (box.parentNode) box.parentNode.removeChild(box)
      var left = Math.min(x0, ev.clientX)
      var top = Math.min(y0, ev.clientY)
      var w = Math.abs(ev.clientX - x0)
      var h = Math.abs(ev.clientY - y0)
      var vw = W.innerWidth || 1
      var vh = W.innerHeight || 1
      setMode(null)
      if (w >= 8 && h >= 8) addMark({ kind: 'area', x: left / vw, y: top / vh, w: w / vw, h: h / vh })
    }
    W.addEventListener('mousemove', move, true)
    W.addEventListener('mouseup', up, true)
  })

  // ---- object picking ----------------------------------------------------------------------------------------

  function unhover() {
    if (state.hovered) {
      try { state.hovered.classList.remove('cf-hot') } catch (e) { /* not an element with a class list */ }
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

  function startPick() {
    state.hovered = null
    var block = function (e) { e.stopPropagation() }
    var move = function (e) {
      var t = e.target
      if (!t || t.nodeType !== 1 || t === root || root.contains(t)) return
      if (t === state.hovered) return
      unhover()
      state.hovered = t
      try { t.classList.add('cf-hot') } catch (err) { /* ignore */ }
    }
    var click = function (e) {
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
      var t = state.hovered || e.target
      var target = t && t.nodeType === 1 && t !== root && !root.contains(t) && t !== D.documentElement && t !== D.body ? t : null
      setMode(null)
      if (target) pickElement(target)
    }
    pickHandlers = { block: block, move: move, click: click }
    W.addEventListener('mousemove', move, true)
    W.addEventListener('pointerdown', block, true)
    W.addEventListener('pointerup', block, true)
    W.addEventListener('mousedown', block, true)
    W.addEventListener('mouseup', block, true)
    W.addEventListener('click', click, true)
  }

  function endPick() {
    unhover()
    if (!pickHandlers) return
    var h = pickHandlers
    pickHandlers = null
    W.removeEventListener('mousemove', h.move, true)
    W.removeEventListener('pointerdown', h.block, true)
    W.removeEventListener('pointerup', h.block, true)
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

  W.addEventListener('pointermove', function (e) {
    if (inUi(e.target)) return
    var ts = e.timeStamp || Date.now()
    if (ts >= state.lastMove && ts - state.lastMove < 70) return
    state.lastMove = ts
    pushEvent({ type: 'move', x: fx(e), y: fy(e) })
  }, true)
  W.addEventListener('pointerdown', function (e) {
    if (inUi(e.target)) return
    pushEvent({ type: 'down', x: fx(e), y: fy(e), button: e.button || 0 })
  }, true)
  W.addEventListener('pointerup', function (e) {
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
    hint.textContent = DEFAULT_HINT
    render()
    root.style.display = 'block'
    setTimeout(function () { try { ta.focus() } catch (e) { /* ignore */ } }, 0)
  }

  function closeWindow(clearNote) {
    if (state.mode) setMode(null)
    state.open = false
    state.marks = []
    state.shot = null
    root.style.display = 'none'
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
    if (e.target === ta && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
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
      try { ta.focus() } catch (e) { /* ignore */ }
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
      else if (res.via === 'none') msg2 = 'No token is available. This note is held on this page only (' + held + ' held), not sent. Pass ?token= or sign in to the board.'
      else msg2 = 'Not sent' + (res.status ? ' (' + res.status + ')' : '') + '.' + heldLine + (res.detail ? ' ' + res.detail : '')
      setStatus(msg2, 'warn')
      try { W.dispatchEvent(new CustomEvent('council-feedback:held', { detail: { status: res.status, via: res.via, detail: res.detail } })) } catch (e) { /* old browser */ }
    })
  }

  bArea.addEventListener('click', function () { setMode(state.mode === 'area' ? null : 'area') })
  bObj.addEventListener('click', function () { setMode(state.mode === 'object' ? null : 'object') })
  bUndo.addEventListener('click', undoMark)
  sendBtn.addEventListener('click', sendNote)

  // ---- public handle -----------------------------------------------------------------------------------------

  W.CouncilFeedback = Object.assign({}, cfg, {
    version: '1.0.0',
    open: function () { if (!state.open) captureFrame(openWindow) },
    close: function () { if (state.open) closeWindow(true) },
    markArea: function () { if (state.open) setMode('area') },
    markObject: function () { if (state.open) setMode('object') },
    undo: undoMark,
    state: function () {
      var t = tokenInfo()
      return {
        open: state.open, marks: state.marks.slice(), trail: trail.length, sandboxed: sandboxed,
        token: t ? t.from : null, endpoint: endpoint(), surface: surface(),
      }
    },
    held: function () {
      try { return JSON.parse(W.localStorage.getItem(HOLD_KEY) || '[]') } catch (e) { return [] }
    },
  })
  D.documentElement.setAttribute('data-council-feedback', 'on')
})()
