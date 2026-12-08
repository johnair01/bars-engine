#!/usr/bin/env node
/* The frame half of the look gate: board row bld-gate-home-2, answered `a` on 2026-11-10, "a headless browser shot
   compared against the dataset on every push to public/between".

   What it does. Serves public/ as it is, opens a page in headless chromium that builds the hollow from hollow.js with
   the painterly shader installed, renders one still of the hearth, and then reads the values the frame was made with:
   the ramp the shader carries and every point light in the scene. Those are compared to the look dataset
   (public/between/look-data.js, hash 3d9fc55402a2) and the still is written beside them.

   The numbers are the gate and the still is the evidence.
   Tolerance, stated once here and printed on a pass:
     - a light's colour must equal its budget hex exactly;
     - its intensity, distance and decay must agree with the budget to within 0.005;
     - each ramp colour must equal its stop's hex exactly, and each stop must agree to within 1e-6.
   A budget light the scene does not build, or any drift past those numbers, is a finding and exit 1.

   Run:  node scripts/check-look-frame.mjs
         --post            put the still on the newest unanswered row of the look list between-hearth-frame (LOOK_LIST
                           names another list, LOOK_ROW one row), so the picture on /board/look is never older than
                           the last push; needs COUNCIL_MENU_TOKEN, and a post that cannot happen is reported without
                           failing the push
         OUT=<dir>         where the still goes (default .local-dev/look)
         SIZE=1280x720     the still's size
         THREE_BASE=<url>  where the bare "three" specifier resolves (default: the copy in node_modules)
         LD_LIBRARY_PATH   if chromium cannot find libnspr4 and friends on this machine, put them there

   Nothing here fails for want of a tool. It exits 2 and says why when there is no Playwright, when chromium does not
   launch, or when there is no copy of three in node_modules and the CDN does not answer; check.sh reads that as
   skipped (docs/LOCAL_FIRST_TESTING.md). Exit 2 is never a pass claim.
*/
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { pickRow, rowsOfList } from './look-row.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PUBLIC = path.join(ROOT, 'public')
const OUT = path.resolve(process.env.OUT || path.join(ROOT, '.local-dev', 'look'))
const [W, H] = (process.env.SIZE || '1280x720').split('x').map(Number)
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/'
const THREE_BASE = process.env.THREE_BASE || `${CDN}build/`
const LOCAL_THREE = path.join(ROOT, 'node_modules', 'three')
const LOCAL_BVH = path.join(ROOT, 'node_modules', 'three-mesh-bvh')
const TOLERANCE = { number: 0.005, stop: 1e-6 }
/* --post puts the still on the board look row that carries the room's pictures, so the picture is never older than the
   last push. It needs COUNCIL_MENU_TOKEN and a reachable bars-engine; a post that cannot happen is reported and the
   check still passes, because a board that is down is not a fault in public/between. */
const POST = process.argv.includes('--post') || !!process.env.LOOK_POST
const BOARD = (process.env.BARS_ENGINE_URL || 'https://bars-engine.vercel.app').replace(/\/$/, '')
const LIST = process.env.LOOK_LIST || 'between-hearth-frame'   // the look list this still belongs to
const ROW = process.env.LOOK_ROW || ''                         // one named row, when a caller wants that one

const skip = why => { console.error(`look frame check skipped: ${why}`); process.exit(2) }

/* The board's two stores: the content store (pictures, by hash) and the session store (the row that names one). */
async function board(method, url, body, headers = {}) {
  const token = process.env.COUNCIL_MENU_TOKEN
  const res = await fetch(BOARD + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'bars-engine check-look-frame', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
  })
  if (!res.ok) throw new Error(`${method} ${url} answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json().catch(() => ({}))
}

/* The row this still belongs on: the named one, else the newest row of the list that has no answer yet (pickRow in
   look-row.mjs, which its own suite checks). Reading before any write keeps a look he answered, and a list with nothing
   open, exactly as the board left them. */
async function targetRow() {
  if (ROW) {
    const held = await board('GET', `/api/board/session-writes?collection=steps&ids=${encodeURIComponent(`steps/${ROW}`)}`)
    const doc = held.docs?.[`steps/${ROW}`]
    return doc ? [ROW, doc] : [null, `the board holds no step ${ROW}`]
  }
  const ids = rowsOfList(Object.keys((await board('GET', '/api/board/session-writes?collection=steps')).hashes?.steps ?? {}), LIST)
  if (!ids.length) return [null, `the board holds no step in the list ${LIST}`]
  const keys = ids.map(i => encodeURIComponent(`steps/${i}`)).join(',')
  const docs = (await board('GET', `/api/board/session-writes?collection=steps&ids=${keys}`)).docs ?? {}
  const got = pickRow({ ids, docs, list: LIST })
  return [got.row, got.row ? got.doc : got.why]
}

async function postStill(still) {
  if (!process.env.COUNCIL_MENU_TOKEN) {
    console.log('not posted: no COUNCIL_MENU_TOKEN here, so the board row keeps its last picture')
    return
  }
  const [row, doc] = await targetRow()
  if (!row) { console.log(`posted nothing: ${doc}`); return }
  if (doc.done || doc.note) { console.log(`posted nothing: you already answered ${row}, so it keeps its picture`); return }
  const raw = fs.readFileSync(still)
  const sha = createHash('sha256').update(raw).digest('hex')
  const name = `${sha.slice(0, 16)}.png`            // the content store's own name for a picture: its hash
  const path = `board/stills/${name}`
  const served = `${BOARD}/board/stills/${name}`
  const manifest = await board('GET', '/api/board/content')
  if (manifest.files?.[path]?.sha !== sha) {
    await board('PUT', `/api/board/content?sha=${sha}&type=${encodeURIComponent('image/png')}`, gzipSync(raw, { level: 9 }), { 'Content-Type': 'application/gzip' })
    await board('POST', '/api/board/content', { set: { [path]: { sha, type: 'image/png', size: raw.length } }, remove: [] })
  }
  const title = doc.lookTitle || 'The Between: the hearth, as the frame check draws it'
  const href = `${BOARD}/board/look?t=${encodeURIComponent(title)}&i=${encodeURIComponent(name)}`
  const out = await board('POST', '/api/board/session-writes', { docs: [{ collection: 'steps', docId: row, mode: 'update', data: { still: served, files: [{ id: 'hearth-frame', src: served }], href } }] })
  console.log(`board row ${row} shows ${served}`)
  if (out.refused?.length) console.error(`board refused: ${out.refused.join('; ')}`)
}

/* Playwright: this repo's node_modules, a global install, or $HOME/pw (the way a cloud session installs it). */
const require = createRequire(import.meta.url)
let chromium
for (const from of [() => require('playwright'), () => createRequire('/')('playwright'), () => createRequire(path.join(process.env.HOME || '/', 'pw', 'x.js'))('playwright'), () => require(path.join(process.env.HOME || '/', 'pw', 'node_modules', 'playwright'))]) {
  try { ({ chromium } = from()); break } catch {}
}
if (!chromium) skip('Playwright is not installed here; `npm i -D playwright && npx playwright install chromium` installs it')
/* --available answers one question for scripts/local/check.sh: does a browser actually launch here? Resolving the
   module proves nothing, so this starts chromium and closes it. Exit 0 when it launched, 2 when it did not. */
if (process.argv.includes('--available')) {
  let probe
  try { probe = await chromium.launch(); await probe.close(); console.log('a browser launches here'); process.exit(0) }
  catch (e) { skip(`chromium did not launch (${String(e.message).split('\n')[0]}); \`npx playwright install-deps chromium\` installs its libraries`) }
}

const { LOOK, LOOK_HASH } = await import(path.join(PUBLIC, 'between', 'look-data.js'))
const BUDGET = ['lantern', 'crystals', 'hearth']
const BUDGET_LIGHT = {
  lantern: LOOK.budget.shells.hollow.lights.find(l => l.light === 'the two paper lanterns'),
  crystals: LOOK.budget.shells.hollow.lights.find(l => l.light === "the stream's crystals"),
  hearth: LOOK.budget.shells.hollow.lights.find(l => l.light === 'the hearth fire'),
}

/* Where three comes from. A copy in node_modules first, served beside the page, so a push with no network still renders;
   otherwise the CDN the page itself uses, and only after a probe says it answers, because a page whose library never
   loads fails to build the scene and that is not a look fault. Neither one is a skip, not a failure. */
let imports
if (fs.existsSync(path.join(LOCAL_THREE, 'build', 'three.module.js'))) {
  imports = { three: '/__vendor/three/build/three.module.js', 'three/addons/': '/__vendor/three/examples/jsm/', 'three-mesh-bvh': '/__vendor/three-mesh-bvh/build/index.module.js' }
} else {
  const reachable = await fetch(`${THREE_BASE}three.module.js`, { method: 'HEAD' }).then(r => r.ok).catch(() => false)
  if (!reachable) skip(`no copy of three in node_modules and ${THREE_BASE} does not answer, so nothing can render; \`npm i three@0.160.0\` puts a copy there, or THREE_BASE=<url> names another`)
  imports = { three: `${THREE_BASE}three.module.js`, 'three/addons/': THREE_BASE.replace(/\/build\/$/, '/examples/jsm/'), 'three-mesh-bvh': `${CDN}build/index.module.js` }
}

/* One scene, built the way garden.js builds it: the paint installed before anything renders, then the hollow. */
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">${JSON.stringify({ imports })}</script></head>
<body style="margin:0;background:#1d1007"><script type="module" src="/__look-frame.js"></script></body></html>`

const SCENE = `
import * as THREE from "three";
import { installPaint, paint } from "/between/paint.js";
import { buildHollow, HEARTH } from "/between/hollow.js";

installPaint();
const W = ${W}, H = ${H};
const scene = new THREE.Scene();
scene.background = new THREE.Color("#1d1007");
const camera = new THREE.PerspectiveCamera(55, W / H, 0.1, 60);
camera.position.set(HEARTH.x * 0.1, 1.75, HEARTH.z * 0.1);
camera.lookAt(HEARTH.x * 0.82, 0.85, HEARTH.z * 0.82);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;      // as garden.js sets it (line 321)
renderer.toneMapping = THREE.ACESFilmicToneMapping;    // and line 322
renderer.toneMappingExposure = 1.05;                   // and line 323
document.body.appendChild(renderer.domElement);
const room = buildHollow(scene, {});
renderer.render(scene, camera);                        // the still, and the frame the values belong to
renderer.render(scene, camera);
const lights = [];
scene.traverse(o => {
  if (!o.isPointLight) return;
  const p = o.getWorldPosition(new THREE.Vector3());
  lights.push({ colour: "#" + o.color.getHexString(), intensity: o.intensity, distance: o.distance, decay: o.decay,
                at: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] });
});
window.__lookFrame = {
  lights,
  ramp: paint.uRamp.value.map(c => "#" + c.getHexString()),
  stops: Array.from(paint.uStops.value),
  canvas: [renderer.domElement.width, renderer.domElement.height],
};
document.title = "look frame ready";
`

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary' }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname === '/__look-frame.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(HARNESS) }
  if (url.pathname === '/__look-frame.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(SCENE) }
  /* /__vendor/ serves node_modules, for the local copy of three; everything else is public/ as the page gets it. */
  const vendored = url.pathname.startsWith('/__vendor/')
  const under = vendored ? path.join(ROOT, 'node_modules') : PUBLIC
  const file = vendored ? path.join(under, url.pathname.slice('/__vendor/'.length)) : path.join(under, decodeURIComponent(url.pathname))
  if (!file.startsWith(under) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found') }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const origin = `http://127.0.0.1:${server.address().port}`

let browser
try {
  try { browser = await chromium.launch() } catch (e) {
    if (/Executable doesn't exist/.test(String(e.message))) skip('no Playwright browser is installed here; run `npx playwright install chromium` where downloads are allowed')
    if (!/libnspr4|libnss3|shared libraries/.test(String(e.message))) throw e
    skip('chromium cannot load its shared libraries here; run `npx playwright install-deps chromium` as root, or put the missing libraries on LD_LIBRARY_PATH')
  }
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(String(e).split('\n')[0]))
  await page.goto(`${origin}/__look-frame.html`, { waitUntil: 'load', timeout: 120_000 })
  await page.waitForFunction(() => window.__lookFrame, null, { timeout: 120_000 }).catch(() => {})

  const frame = await page.evaluate(() => window.__lookFrame || null)
  if (!frame) {
    console.error('look frame check: the scene did not build')
    for (const e of errors) console.error(`  page error: ${e}`)
    process.exit(1)
  }

  fs.mkdirSync(OUT, { recursive: true })
  const still = path.join(OUT, 'hearth.png')
  await page.screenshot({ path: still })

  const findings = []
  const close = (a, b, tol) => Math.abs(Number(a) - Number(b)) <= tol

  for (const name of BUDGET) {
    const want = BUDGET_LIGHT[name]
    const got = frame.lights.find(l => l.colour.toLowerCase() === want.colour.toLowerCase())
    if (!got) {
      const near = frame.lights.map(l => `${l.colour} ${l.intensity}/${l.distance}/${l.decay}`).join(', ') || 'none'
      findings.push(`no point light in the frame carries ${want.colour} (LIGHT.${name}); the frame has ${near}`)
      continue
    }
    for (const k of ['intensity', 'distance', 'decay']) {
      if (!close(got[k], want[k], TOLERANCE.number)) findings.push(`LIGHT.${name}.${k} is ${got[k]} in the frame, the dataset says ${want[k]} (tolerance ${TOLERANCE.number})`)
    }
  }

  const ramp = LOOK.ramp.colours
  if (frame.ramp.length !== ramp.length) findings.push(`the shader carries ${frame.ramp.length} ramp colours, the dataset holds ${ramp.length}`)
  ramp.forEach((want, i) => {
    const got = frame.ramp[i]
    if (!got || got.toLowerCase() !== want.toLowerCase()) findings.push(`ramp colour ${i} is ${got}, the dataset says ${want}`)
  })
  LOOK.ramp.stops.forEach((want, i) => {
    const got = frame.stops[i]
    if (got === undefined || !close(got, want, TOLERANCE.stop)) findings.push(`ramp stop ${i} is ${got}, the dataset says ${want} (tolerance ${TOLERANCE.stop})`)
  })

  console.log(`frame: ${frame.canvas[0]}x${frame.canvas[1]}, ${frame.lights.length} point light(s) in the scene`)
  for (const l of frame.lights) console.log(`  light ${l.colour} ${l.intensity}/${l.distance}/${l.decay} at ${l.at.join(',')}`)
  console.log(`  ramp ${frame.ramp.join(' ')} at stops ${frame.stops.join(' ')}`)
  console.log(`  still ${path.relative(ROOT, still)}`)
  if (errors.length) for (const e of errors) console.log(`  page error: ${e}`)

  if (findings.length) {
    console.error(`\n${findings.length} look drift(s) in the frame; the look hash is ${LOOK_HASH}.`)
    for (const f of findings) console.error(`  ${f}`)
    process.exit(1)
  }
  console.log(`\nthe frame reads the look dataset; look hash ${LOOK_HASH}. Tolerance: colour exact, numbers within ${TOLERANCE.number}, stops within ${TOLERANCE.stop}.`)
  if (POST) {
    try { await postStill(still) }
    catch (e) { console.error(`posted nothing: ${String(e.message).split('\n')[0]}`) }
  }
} finally {
  if (browser) await browser.close()
  server.close()
}
