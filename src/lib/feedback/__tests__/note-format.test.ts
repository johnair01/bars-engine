/**
 * Checks for the in-game feedback note payload, the /live feedback gate and the widget's token-free source.
 * Run: npx tsx src/lib/feedback/__tests__/note-format.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  feedbackBrief, feedbackSourceKey, feedbackTitle, parseFeedback, surfaceFromUrl, MAX_NOTE, TRAIL_WINDOW_MS,
} from '../note-format'
import { FEEDBACK_SCRIPT, feedbackEnabled, withFeedback } from '@/lib/live/feedback'
import { UI_TOKENS } from '@/lib/ui/tokens-link'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok ${passed} - ${name}`)
}

check('needs a note and takes the surface from the page URL', () => {
  assert.equal(parseFeedback({ surface: 'commons-graph', pageUrl: 'https://x/live/commons-graph/index.html' }).ok, false)
  assert.equal(parseFeedback({ note: '   ' }).ok, false)
  assert.equal(parseFeedback({ note: 'x'.repeat(MAX_NOTE + 1) }).ok, false)
  const parsed = parseFeedback({ note: '  make 1 warmer ', pageUrl: 'https://bars-engine.vercel.app/live/commons-graph/index.html' })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.note.note, 'make 1 warmer')
  assert.equal(parsed.note.surface, 'commons-graph')
  assert.equal(surfaceFromUrl('https://bars-engine.vercel.app/live/heaven-architecture-034/index.html'), 'heaven-architecture-034')
  assert.equal(surfaceFromUrl('not a url'), 'page')
})

check('renumbers marks in order and clamps coordinates to the viewport', () => {
  const parsed = parseFeedback({
    note: 'see 1 and 2',
    surface: 'commons-graph',
    pageUrl: 'https://x/live/commons-graph/index.html',
    marks: [
      { n: 9, kind: 'area', x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      { n: 9, kind: 'object', x: 2, y: -1, w: 0.5, h: 0.25, label: 'button#fog', target: { tag: 'button', id: 'fog', selector: 'button#fog', text: 'Fog' } },
      'junk',
    ],
    inputTrail: [],
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.deepEqual(parsed.note.marks.map((m) => m.n), [1, 2])
  assert.deepEqual(
    { kind: parsed.note.marks[0].kind, x: parsed.note.marks[0].x, y: parsed.note.marks[0].y, w: parsed.note.marks[0].w, h: parsed.note.marks[0].h },
    { kind: 'area', x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
  )
  assert.deepEqual(
    { kind: parsed.note.marks[1].kind, x: parsed.note.marks[1].x, y: parsed.note.marks[1].y, w: parsed.note.marks[1].w, h: parsed.note.marks[1].h, label: parsed.note.marks[1].label },
    { kind: 'object', x: 1, y: 0, w: 0.5, h: 0.25, label: 'button#fog' },
  )
  assert.deepEqual(parsed.note.marks[1].target, { tag: 'button', id: 'fog', selector: 'button#fog', text: 'Fog' })
})

check('keeps only the last 20 seconds of play input and drops note-box typing from the shape', () => {
  const end = 1_700_000_000_000
  const parsed = parseFeedback({
    note: 'trail',
    surface: 'commons-graph',
    pageUrl: 'https://x/live/commons-graph/index.html',
    inputTrail: [
      { t: end - TRAIL_WINDOW_MS - 500, type: 'key', key: 'w' },
      { t: end - 5000, type: 'move', x: 0.5, y: 0.25 },
      { t: end - 4000, type: 'wheel', x: 0.5, y: 0.5, dy: 120 },
      { t: end - 3000, type: 'key', key: '/', value: 'typed in a secret box' },
      { t: 'bad', type: 'move' },
      { t: end, type: 'up', x: 0.4, y: 0.4, button: 0 },
      { t: end + 1, type: 'nonsense' },
    ],
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.deepEqual(parsed.note.inputTrail.map((e) => e.type), ['move', 'wheel', 'key', 'up'])
  assert.deepEqual(parsed.note.inputTrail[0], { t: end - 5000, type: 'move', x: 0.5, y: 0.25 })
  assert.equal(JSON.stringify(parsed.note.inputTrail).includes('secret'), false)
})

check('takes a data:image screenshot only and types it', () => {
  const ok = parseFeedback({ note: 'shot', surface: 'g', pageUrl: 'u', screenshot: { data: PNG } })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.deepEqual(ok.note.screenshot, { data: PNG, type: 'image/png' })
  assert.equal(parseFeedback({ note: 'shot', surface: 'g', pageUrl: 'u', screenshot: { data: 'not-an-image' } }).ok, false)
})

check('files a readable title, brief and stable source key', () => {
  const parsed = parseFeedback({
    note: 'Make 1 look different, please.\nIt reads as stone.',
    surface: 'commons-graph',
    pageUrl: 'https://bars-engine.vercel.app/live/commons-graph/index.html',
    marks: [
      { kind: 'area', x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      { kind: 'object', x: 0.5, y: 0.6, w: 0.1, h: 0.1, label: 'button#fog', target: { selector: 'button#fog' } },
    ],
    at: '2026-12-20T12:00:00.000Z',
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const n = parsed.note
  assert.equal(feedbackTitle(n), 'In-game feedback (commons-graph): Make 1 look different, please.')
  assert.match(feedbackSourceKey(n), /^feedback\/[0-9a-f]{24}$/)
  const again = parseFeedback({ note: n.note, surface: n.surface, pageUrl: n.pageUrl, marks: n.marks, at: n.at })
  const other = parseFeedback({ note: n.note, surface: n.surface, pageUrl: n.pageUrl, marks: n.marks, at: '2026-12-20T12:00:05.000Z' })
  assert.equal(again.ok, true)
  assert.equal(other.ok, true)
  if (again.ok && other.ok) {
    assert.equal(feedbackSourceKey(again.note), feedbackSourceKey(n))
    assert.notEqual(feedbackSourceKey(other.note), feedbackSourceKey(n))
  }
  const brief = feedbackBrief(n, { sha: 'a'.repeat(64), type: 'image/png', size: 10, url: 'https://x/still.png' })
  assert.equal(brief.includes('1. area at x=0.1 y=0.2 w=0.3 h=0.4'), true)
  assert.equal(brief.includes('2. object "button#fog" (button#fog) at'), true)
  assert.equal(brief.includes('https://x/still.png'), true)
  assert.equal(brief.includes('basis.inputTrail'), true)
  assert.equal(feedbackBrief(n, null).includes('Screenshot: none readable'), true)
})

check('the /live shell carries the feedback window only in development builds', () => {
  assert.equal(feedbackEnabled({ NODE_ENV: 'test' }), false)
  assert.equal(feedbackEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production' }), false)
  assert.equal(feedbackEnabled({ NODE_ENV: 'development' }), true)
  assert.equal(feedbackEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'development' }), true)
  assert.equal(feedbackEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), true)
  assert.equal(feedbackEnabled({ NODE_ENV: 'production', VERCEL_ENV: 'production', FEEDBACK_WIDGET: '1' }), true)
  assert.equal(feedbackEnabled({ NODE_ENV: 'development', FEEDBACK_WIDGET: '0' }), false)
  const html = '<!doctype html><html><head><title>t</title></head><body><canvas></canvas></body></html>'
  assert.equal(withFeedback(html, false), html)
  assert.equal(withFeedback(html, false).includes('/ui/tokens.css'), false)
  const on = withFeedback(html, true)
  assert.equal(on, `<!doctype html><html><head><title>t</title>${UI_TOKENS}</head><body><canvas></canvas>${FEEDBACK_SCRIPT}</body></html>`)
  // The live shell links the shared UI tokens, the same two lines the board and look pages link (uu1-one-namespace).
  assert.equal(UI_TOKENS.includes('href="/ui/tokens.css"'), true)
  assert.equal(on.includes('href="/ui/tokens.css"'), true)
  // No data-theme is set, so tokens.css follows the phone (uu-theme-follow).
  assert.equal(on.includes('data-theme'), false)
  assert.equal(withFeedback('<h1>x</h1>', true), `${UI_TOKENS}<h1>x</h1>${FEEDBACK_SCRIPT}`)
  assert.equal(FEEDBACK_SCRIPT.includes('src="/feedback/council-feedback.js"'), true)
  assert.equal(FEEDBACK_SCRIPT.includes('data-mcp="/api/mcp"'), true)
})

check('the widget calls the MCP tool, tries the board-session bridge, and hardcodes no token', () => {
  const src = readFileSync(join(process.cwd(), 'public/feedback/council-feedback.js'), 'utf8')
  assert.equal(src.includes("name: 'post_feedback'"), true)
  assert.equal(src.includes("fetch('/api/feedback/note'"), true)
  assert.equal(src.includes("e.key !== 'F1'"), true)
  assert.equal(src.includes('council-feedback-held'), true)
  assert.equal(src.includes('COUNCIL_MENU_TOKEN'), false)
  assert.equal(/Bearer\s+[0-9a-f]{16,}/.test(src), false)
})

check('the widget has a touch-first opening and works without a keyboard', () => {
  const src = readFileSync(join(process.cwd(), 'public/feedback/council-feedback.js'), 'utf8')
  // A visible launcher button on touch devices, with a 44px target, and a visible Close button in the window.
  assert.equal(src.includes("button('Feedback', 'cf-launch')"), true)
  assert.equal(src.includes("matchMedia('(hover: none), (pointer: coarse)')"), true)
  // The shared back move is "Put it down", and the send control names where the note lands (uu1-one-grammar).
  assert.equal(src.includes("button('Put it down', 'cf-close')"), true)
  assert.equal(src.includes("button('Send to the Board', 'cf-send')"), true)
  assert.equal(src.includes("button('Close', 'cf-close')"), false)
  assert.equal(src.includes("button('Send', 'cf-send')"), false)
  // Put it down also works by a press on the page outside the sheet and by a swipe down on the sheet header.
  assert.equal(src.includes('swallowNextClick()\n    closeWindow(true)'), true)
  assert.equal(src.includes("head.addEventListener('pointermove'"), true)
  assert.equal(src.includes('touch-action:none'), true)
  assert.equal(src.includes('aria-label'), true)
  // Area drag and object tagging use pointer events (mouse, pen and touch), not mouse-only events.
  assert.equal(src.includes("layer.addEventListener('pointerdown'"), true)
  assert.equal(src.includes("W.addEventListener('pointerup', up, true)"), true)
  assert.equal(src.includes("D.elementFromPoint"), true)
  assert.equal(src.includes('touch-action:none'), true)
  assert.equal(src.includes('safe-area-inset-bottom'), true)
  // Enter sends only with a keyboard; a touch keyboard's Enter adds a line and Send sends.
  assert.equal(src.includes('!e.isComposing && !touchMode()'), true)
  // No mouse-only handlers are left for the marks.
  assert.equal(src.includes("addEventListener('mousedown'"), true)
  assert.equal(src.includes("layer.addEventListener('mousedown'"), false)
})

check('the widget keeps the shared UI tokens and leaks no global style', () => {
  const src = readFileSync(join(process.cwd(), 'public/feedback/council-feedback.js'), 'utf8')
  // Touch target, reading floor, fonts and colours come from the --ui-* tokens, with the token value as fallback.
  assert.equal(src.includes('var(--ui-touch, 44px)'), true)
  assert.equal(src.includes('var(--ui-read-min, 14px)'), true)
  assert.equal(src.includes('var(--ui-body,'), true)
  assert.equal(src.includes('var(--ui-display,'), true)
  for (const token of ['--ui-bg', '--ui-panel', '--ui-ink', '--ui-muted', '--ui-line', '--ui-accent', '--ui-accent-ink', '--ui-warn', '--ui-ok', '--ui-brass', '--ui-brass-hi', '--ui-s1', '--ui-s2', '--ui-s3', '--ui-s4', '--ui-s5', '--ui-ease', '--ui-loud', '--ui-r-card', '--ui-r-face', '--ui-r-pill']) {
    assert.equal(src.includes(`var(${token},`), true, `${token} is read through its token`)
  }
  // The window follows the phone with no stylesheet linked: dusk fallback, and light under prefers-color-scheme.
  assert.equal(src.includes('@media (prefers-color-scheme: light){#cf-root{'), true)
  assert.equal(src.includes('--cf-bg:var(--ui-bg, #140e0b)'), true)
  assert.equal(src.includes('--cf-bg:var(--ui-bg, #f6f5f1)'), true)
  // No raw rgba colour: shadows come from color-mix over a --cf-* alias.
  assert.equal(src.includes('rgba('), false, 'no raw rgba colour')
  // Every hex colour sits inside a var(--ui-..., #hex) fallback; no stray palette.
  const withoutTokenFallbacks = src.replace(/var\(--ui-[a-z-]+,\s*#[0-9a-f]{3,8}\)/gi, '')
  assert.equal(/#[0-9a-f]{3,8}/i.test(withoutTokenFallbacks), false, 'no hex colour outside a --ui-* fallback')
  // The only rule outside #cf-root is the temporary object outline, set by attribute (not a page class).
  const cssBlock = src.slice(src.indexOf('var CSS = ['), src.indexOf('].join', src.indexOf('var CSS = [')))
  const selectorMatches = [...cssBlock.matchAll(/'([^']*(?:\{[^']*)?)'/g)].map((m) => m[1]).filter((s) => s.includes('{'))
  const selectors = selectorMatches.flatMap((s) => s.split('}').filter((x) => x.includes('{')).map((x) => x.slice(0, x.indexOf('{')).trim()))
  assert.equal(selectors.length > 10, true)
  for (const sel of selectors) {
    if (sel.startsWith('@media')) continue
    assert.equal(sel.includes('#cf-root') || sel.includes('[data-cf-hot]'), true, `selector is scoped: ${sel}`)
  }
  assert.equal(src.includes('.cf-hot'), false, 'no bare class is added to page elements')
  assert.equal(src.includes('focus-visible'), true)
})

console.log(`\n${passed} checks passed`)
