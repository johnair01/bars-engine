// Capture 3/4 proof: the in-place surface/voxel toggle on /live/deterministic-pixel-001/ keeps the camera
// (position, orientation, fov, zoom, orbit target) and the run logs load, first-toggle and cached-toggle times.
// Runs against a served page: node tests/live-toggle-camera.mjs [baseUrl] [timingsOut.json]. Needs playwright + WebGL.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const base = process.argv[2] || 'https://bars-engine.vercel.app'
const out = process.argv[3]
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1 }

const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] })
const p = await b.newPage({ viewport: { width: 1000, height: 700 } })
await p.goto(`${base}/live/deterministic-pixel-001/index.html?prewarm=0`, { waitUntil: 'load' })
await p.waitForFunction(() => window.__macroSwitch && window.__loadTimings, null, { timeout: 240000 })
const load = await p.evaluate(() => window.__loadTimings)

// Move the camera first, so "where it last was" is not the start pose.
await p.mouse.move(500, 350); await p.mouse.down(); await p.mouse.move(620, 300, { steps: 8 }); await p.mouse.up()
await p.waitForTimeout(500)

const toggles = []
for (let i = 0; i < 3; i++) {
  toggles.push(await p.evaluate(async () => window.__macroSwitch(window.__macroMode() === 'voxel' ? 'surface' : 'voxel')))
}
await b.close()

toggles.forEach((t, i) => { if (!t) fail(`toggle ${i + 1} returned nothing`); else if (t.poseDelta !== 0) fail(`toggle ${i + 1} moved the camera by ${t.poseDelta}`) })
if (toggles[0] && toggles[0].cached) fail('first toggle was already cached')
if (toggles[1] && !toggles[1].cached) fail('second toggle was not cached')
const rec = {
  page: '/live/deterministic-pixel-001/', at: new Date().toISOString(), camera: 'position, quaternion, fov, zoom and orbit target compared across each toggle; max delta ' + Math.max(...toggles.map(t => t.poseDelta)),
  loadMs: load.readyMs, assembleMs: load.assembleMs,
  firstToggleMs: toggles[0]?.totalMs, cachedToggleMs: toggles.slice(1).map(t => t.totalMs), toggles,
}
console.log(JSON.stringify(rec, null, 1))
if (out) writeFileSync(out, JSON.stringify(rec, null, 1))
