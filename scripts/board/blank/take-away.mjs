/**
 * Find what breaks before taking something away (Quest 1, Grow Up, the Challenger's capacity).
 *
 * Opens the page twice in a real browser, as it is and with the named things gone, and says what changed: errors, tabs
 * that would not open, words, links and pictures, what is in view, and tabs it could not see at all. It also reads the
 * page's code for any line that still asks for a thing nothing serves, because a fault behind a button shows only there.
 *   node scripts/board/blank/take-away.mjs --page page.html --data live.json [--part decided.json] --take part,projects
 * `--take` names baked list keys, or `part` for the settled file. `--data` is what /board/data.js would answer.
 * Prints JSON. Exit 0: it found nothing broken. 1: something broke. 2: the check could not run, a name it does not know included.
 * It presses no buttons and waits about a second a tab, so a change that comes later than that is not seen. The code read
 * knows `DATA.key` and `DATA['key']` only: a key taken out of DATA another way is not seen either.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { withoutComments } from './page.mjs'

const BAKED = /(<script id="board-data"[^>]*>)([\s\S]*?)(<\/script>)/
const keyOf = (k) => (k === 'part' ? 'decided_part' : k)

export function compare(before, after) {
  const broke = []
  for (const [e, n] of Object.entries(after.errors)) if (n > (before.errors[e] ?? 0)) broke.push({ what: 'error', detail: e })
  for (const [tab, was] of Object.entries(before.tabs)) {
    const now = after.tabs[tab]
    // A tab this check could not read on the untouched page is a blind spot, and a blind spot never passes as sound.
    if (was.failed) { broke.push({ what: 'unseen', tab, detail: was.failed }); continue }
    if (!now || now.failed) { broke.push({ what: 'tab', tab, detail: now?.failed ?? 'gone' }); continue }
    if (now.words < was.words) broke.push({ what: 'lost', tab, detail: `${was.words} words became ${now.words}` })
    else for (const [part, why] of [['text', 'the words are not the same'], ['links', 'a link or a picture is not the same'], ['seen', 'what is in view is not the same']])
      if (now[part] !== was[part]) { broke.push({ what: 'changed', tab, detail: why }); break }
  }
  return broke
}

/** The page with keys missing from its baked tag. A name the tag does not hold is refused: taking nothing proves nothing. */
export function take(html, keys) {
  if (!BAKED.test(html)) throw new Error('the page has no baked data to take from')
  return html.replace(BAKED, (_, a, body, c) => {
    const data = JSON.parse(body)
    for (const k of keys) {
      if (!(keyOf(k) in data)) throw new Error(`the page bakes nothing called ${k}`)
      delete data[keyOf(k)]
    }
    return a + JSON.stringify(data).replace(/<\//g, '<\\/') + c
  })
}

/** Lines of code that ask for a taken key that the live data does not serve either. `DATA.key || x` and `DATA.key?.` have their answer. */
export function stillAsks(html, keys, live) {
  const code = withoutComments(html.replace(BAKED, '')).split('\n')
  return keys.map(keyOf).filter((k) => !(k in live)).flatMap((k) => {
    const re = new RegExp(`\\bDATA(?:\\.${k}\\b|\\[["']${k}["']\\])(?!\\s*(?:\\|\\||\\?\\?|\\?\\.|&&))`)
    const at = code.map((l) => l.trim()).filter((l) => re.test(l))
    return at.length ? [{ what: 'asks', key: k, detail: `${at.length} lines of code still ask for it`, first: at[0].slice(0, 120) }] : []
  })
}

export async function visit(browser, { html, data, part }, tabs) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } })
  const seen = { errors: {}, tabs: {} }
  const wrong = (m) => { const line = String(m).split('\n')[0]; seen.errors[line] = (seen.errors[line] ?? 0) + 1 }
  page.on('pageerror', wrong)
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) wrong('console: ' + m.text()) })
  // One clock and one run of chance for both visits, so a page that shows either is not called changed.
  await page.clock.setFixedTime(new Date('2026-12-26T18:00:00Z'))
  await page.addInitScript(() => { let s = 1; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; try { localStorage.setItem('ttv-skip', '1') } catch { /* no storage */ } })
  await page.route('**/*', (route) => {
    const at = new URL(route.request().url()).pathname
    if (at === '/board/council') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>` })
    if (at === '/board/data.js') return route.fulfill({ contentType: 'text/javascript', body: `window.__BOARD_DATA__=${data}` })
    if (at.startsWith('/board/council/part/') && part) return route.fulfill({ contentType: 'application/json', body: part })
    return route.fulfill({ status: 404, body: '' })
  })
  await page.goto('https://board.test/board/council', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  const look = async (tab) => {
    if (tab) {
      // Each tab starts with the harbour shut, or the harbour would be read in the next tab's place.
      await page.evaluate(() => { if (!document.getElementById('hbl')?.hidden) window.hbClose?.() })
      await page.evaluate((t) => { const b = document.getElementById('tab-' + t); if (!b) throw new Error('no such tab'); b.click() }, tab)
      await page.waitForTimeout(1200)
    }
    // Projects opens the harbour, a page in a frame over the board, in place of its own view.
    const frame = tab && await page.evaluate(() => { const h = document.getElementById('hbl'); return !!h && !h.hidden })
    const got = await (frame ? page.frame('hbl') : page).evaluate(([id, whole]) => {
      const r = id ? document.getElementById(id) : document.body
      if (id && (!r || r.hidden)) throw new Error('did not open')
      // Outside the tabs: the page with every tab's view and all its code left out, so a header or a count is seen too.
      const c = r.cloneNode(true)
      c.querySelectorAll('script,style' + (whole ? ',[id^="view-"]' : '')).forEach((e) => e.remove())
      return { text: c.textContent, seen: whole ? '' : r.innerText, links: [...c.querySelectorAll('a[href],img[src]')].map((e) => e.getAttribute('href') ?? e.getAttribute('src')).join('\n') }
    }, [frame || !tab ? null : 'view-' + tab, !tab])
    const words = got.text.match(/\S+/g) || [], mark = (s) => createHash('sha256').update((s.match(/\S+/g) || []).join(' ')).digest('hex').slice(0, 16)
    if (tab && !words.length) throw new Error('opened with no words to compare')
    return { words: words.length, text: mark(got.text), links: mark(got.links), seen: mark(got.seen), ...(frame ? { frame } : {}) }
  }
  for (const tab of [null, ...tabs]) {
    try { seen.tabs[tab ?? '(outside the tabs)'] = await look(tab) } catch (e) { seen.tabs[tab ?? '(outside the tabs)'] = { failed: String(e.message ?? e).split('\n')[0] } }
  }
  await page.close()
  return seen
}

async function main() {
  const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined }
  const html = readFileSync(arg('page'), 'utf8'), data = readFileSync(arg('data'), 'utf8'), part = arg('part') && readFileSync(arg('part'), 'utf8')
  const keys = (arg('take') ?? '').split(',').filter(Boolean)
  const tabs = [...html.matchAll(/<section[^>]*\bid="view-([\w-]+)"/g)].map((m) => m[1])
  if (!tabs.length) throw new Error('the page has no tabs to open')
  const less = take(html, keys), asks = stillAsks(html, keys, JSON.parse(data))
  let chromium
  try { ({ chromium } = createRequire(import.meta.url)('playwright')) } catch { throw new Error('no Playwright here') }
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  const [before, after] = await Promise.all([visit(browser, { html, data, part }, tabs), visit(browser, { html: less, data, part: keys.includes('part') ? null : part }, tabs)])
  await browser.close()
  const broke = [...compare(before, after), ...asks]
  console.log(JSON.stringify({ took: keys, broke, before, after }, null, 1))
  process.exit(broke.length ? 1 : 0)
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(String(e.message ?? e)); process.exit(2) })
