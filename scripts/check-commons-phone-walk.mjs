/* Phone walk of the signed-in Commons (board ticket cmyashr20000234gpw5cmdw50).

   What it proves, and nothing more: on a 390x664 phone, the Commons scene that /board/creations/commons frames
   (commonsScene() in src/lib/live/commons-account-bridge.ts) draws with WebGL, asks its host for the player's account
   through the commons-account bridge, lets the player walk to the first resident in the composition, shows that
   resident's "Talk to" prompt, and opens the talk sheet when the prompt is tapped. It saves a screenshot at the prompt
   and at the open talk sheet, and prints every console error and warning, every failed request and the scene's own
   receipt of failed parts.

   The host here is a stand-in for the signed-in page: it frames the same scene URL and answers the bridge the way a
   brand-new player's account does (no creations, no owned BARs, no grants, no quest seed). It does not prove what a
   real account answers; the newcomer CI tests and the live test-player run cover that.

   Run:    node scripts/check-commons-phone-walk.mjs
   Env:    COMMONS_LIVE      where /live is served from (default https://bars-engine.vercel.app). Set it to a local
                             server that mirrors the live store when this machine cannot reach the site.
           THREE_LOCAL       a folder holding three@0.170.0 (its package root). When set, requests for
                             cdn.jsdelivr.net/npm/three@0.170.0/ are answered from it, for networks that block the CDN.
           CHROMIUM_PATH     a Chromium to launch, when Playwright's own browser is not installed.
           OUT_DIR           where the screenshots and result.json go (default the current folder).

   Exit codes: 0 passed, 1 failed (the scene loaded and the walk, prompt or talk sheet failed), 2 skipped (no
   Playwright, no Chromium, or the live store did not answer; says why). */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const LIVE = (process.env.COMMONS_LIVE || 'https://bars-engine.vercel.app').replace(/\/$/, '')
const THREE_LOCAL = process.env.THREE_LOCAL || ''
const OUT = process.env.OUT_DIR || '.'
const SCENE = '/live/commons-shared-foundation-001/candidate/first-adventure-owned-bars.html?native=1'

const skip = why => { console.log(`SKIP check-commons-phone-walk: ${why}`); process.exit(2) }
const fail = why => { console.error(`FAIL check-commons-phone-walk: ${why}`); process.exit(1) }

const require = createRequire(import.meta.url)
let chromium
for (const from of [() => require('playwright'), () => require('playwright-core'), () => createRequire('/')('playwright')]) {
  try { ({ chromium } = from()); break } catch {}
}
if (!chromium) skip('Playwright is not installed here; `npm i -D playwright && npx playwright install chromium` installs it')

/* A stand-in for /board/creations/commons: the same framed scene, and a new player's empty account on the bridge. */
const HOST = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%}</style>
<iframe id=f src="${LIVE}${SCENE}" style="width:100%;height:100%;border:0"></iframe>
<script>
const empty = { '/api/creations': {ok:true, creations:[]}, '/api/creations/owned-bars': {ok:true, bars:[]},
  '/api/creations/insight-grants': {ok:true, grants:[]}, '/api/creations/quest-seed': {ok:true, seed:null} }
window.__bridge = []
addEventListener('message', e => { const d = e.data; if (!d || d.kind !== 'commons-account-request-v1') return
  const body = d.method === 'GET' ? (empty[String(d.path).split('?')[0]] || {ok:true}) : {ok:true}
  window.__bridge.push({ method: d.method, path: d.path })
  e.source.postMessage({ kind: 'commons-account-response-v1', requestId: d.requestId, status: 200, body }, '*') })
</script>`
const host = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(HOST) })
await new Promise(r => host.listen(0, '127.0.0.1', r))
const hostUrl = `http://127.0.0.1:${host.address().port}/board/creations/commons`

let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
} catch (e) { host.close(); skip(`chromium did not launch (${String(e.message).split('\n')[0]})`) }

const out = { at: new Date().toISOString(), live: LIVE, scene: SCENE, viewport: '390x664' }
const consoleLines = [], pageErrors = [], failed = []
const done = async code => { await browser.close(); host.close(); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(out, null, 1)); process.exit(code) }
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  if (THREE_LOCAL) await ctx.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => {
    const f = path.join(THREE_LOCAL, new URL(r.request().url()).pathname.replace('/npm/three@0.170.0/', ''))
    return fs.existsSync(f) ? r.fulfill({ path: f, headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' } }) : r.fulfill({ status: 404 })
  })
  const page = await ctx.newPage()
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') consoleLines.push(`[${m.type()}] ${m.text()}`.slice(0, 400)) })
  page.on('pageerror', e => pageErrors.push(String(e.message).slice(0, 400)))
  page.on('response', r => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`) })
  try { await page.goto(hostUrl, { waitUntil: 'load', timeout: 30000 }) } catch (e) { skip(`the host page did not load (${String(e.message).split('\n')[0]})`) }

  const scene = () => page.frames().find(f => f.url().includes('first-adventure-owned-bars'))
  let ready = false
  for (let i = 0; i < 180 && !ready; i++) { await page.waitForTimeout(1000); try { ready = await scene().evaluate(() => !!(window.__env && window.__env.ready)) } catch {} }
  out.ready = ready
  out.consoleErrors = consoleLines; out.pageErrors = pageErrors; out.failed = [...new Set(failed)]
  if (!ready) { if (!scene()) skip('the live store did not serve the Commons scene'); await page.screenshot({ path: path.join(OUT, 'commons-phone-not-ready.png') }); fail('the scene never reported ready within 180 s') }
  const f = scene()
  out.webgl = await f.evaluate(() => { const g = window.__env.renderer.getContext(); return g.getParameter(g.VERSION) })
  out.residents = await f.evaluate(() => [...window.__env.npcs.keys()])
  const first = await f.evaluate(() => { const n = (window.__env.comp.npcs || []).find(x => window.__env.npcs.has(x.id)); return n && { id: n.id, at: n.at } })
  if (!first) fail('no resident was placed in the Commons')
  out.first = first
  /* The autopilot takes the player's own step (adventure-kernel walkTo); stop 1.6 m short of the resident. */
  out.walk = await f.evaluate(at => { const P = window.__env.walker.A.position, dx = at[0] - P.x, dz = at[2] - P.z, d = Math.hypot(dx, dz)
    return window.__env.walkTo([[at[0] - dx / d * 1.6, at[2] - dz / d * 1.6]]) }, first.at)
  await page.waitForTimeout(1500)
  out.prompt = await f.evaluate(() => { const b = document.querySelector('#talkbtn'), s = b && getComputedStyle(b)
    return b ? { text: b.textContent, shown: s.display !== 'none' && s.visibility !== 'hidden' && b.getBoundingClientRect().width > 0 } : null })
  await page.screenshot({ path: path.join(OUT, 'commons-phone-prompt.png') })
  if (!out.prompt?.shown || !/^Talk to /.test(out.prompt.text)) fail(`no "Talk to" prompt beside ${first.id} (${JSON.stringify(out.prompt)})`)
  await f.locator('#talkbtn').tap()
  await page.waitForTimeout(1500)
  out.talk = await f.evaluate(() => { const t = document.querySelector('#talk'); return t ? { shown: getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 0, text: t.innerText.slice(0, 400) } : null })
  await page.screenshot({ path: path.join(OUT, 'commons-phone-talk.png') })
  out.receipt = await f.evaluate(async () => { const r = await window.__env.receipt(); return { failures: r.failures, residents: r.npcs.map(n => n.name), buildings: r.buildings.length } })
  out.bridge = await page.evaluate(() => window.__bridge)
  out.consoleErrors = consoleLines; out.pageErrors = pageErrors; out.failed = [...new Set(failed)]
  if (!out.talk?.shown) fail('the talk sheet did not open after the prompt was tapped')
  console.log(`PASS check-commons-phone-walk: ${LIVE} at 390x664 drew with ${out.webgl}, walked to ${first.id}, showed "${out.prompt.text}" and opened its talk sheet; ${pageErrors.length} page errors, ${consoleLines.length} console errors and warnings (result.json)`)
  await done(0)
} catch (e) { out.error = String(e.message || e); console.error(`FAIL check-commons-phone-walk: ${out.error}`); await done(1) }
