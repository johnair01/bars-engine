// Drives the shared-cultivation pages in a phone-size Chromium and writes screenshots + a receipt.
// Usage: node tools/foundry/cultivation_shots.mjs <outDir>   (serves public/ itself; no database, no network)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const out = process.argv[2] || '/tmp/cult-shots'; fs.mkdirSync(out, { recursive: true })
const root = path.resolve('public')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r) })
await new Promise((res) => srv.listen(0, res)); const base = `http://127.0.0.1:${srv.address().port}`
const b = await chromium.launch(); const receipt = []
const ok = (name, cond) => { receipt.push(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) process.exitCode = 1 }
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
const shot = (n) => pg.screenshot({ path: path.join(out, n + '.png'), fullPage: true })
const chip = (t) => pg.getByRole('button', { name: t, exact: true }).first()

// ---- First Tree adapter ----
await pg.goto(base + '/foundry/first-tree/cultivate.html'); await pg.waitForSelector('#b-say')
await pg.fill('#say', 'A hall where friends can rest after the long walk'); await pg.click('#b-say')
await shot('1-first-tree-intention')
await chip('Wonder').click().catch(() => {})
await pg.locator('.cc [role=group]').nth(0).getByRole('button', { name: 'Joy' }).waitFor().catch(() => {})
// wanted: Bliss (wood) + Peace (earth); felt now: Fear (metal) + Anger (fire)
const g0 = pg.locator('.cc [role=group]').nth(0), g1 = pg.locator('.cc [role=group]').nth(1)
await g0.getByRole('button', { name: 'Bliss' }).click(); await g0.getByRole('button', { name: 'Peace' }).click()
await g1.getByRole('button', { name: 'Fear' }).click(); await g1.getByRole('button', { name: 'Anger' }).click()
await pg.getByRole('button', { name: 'Set these feelings' }).click()
await shot('2-first-tree-moves')
ok('moves listed incl. experimental Activate Hope and Integrate Gains', (await pg.getByRole('button', { name: /Activate Hope: Activate Hope prompt/ }).count()) === 1 && (await pg.getByRole('button', { name: /Integrate Gains: Integrate Gains prompt/ }).count()) === 1)
// insight alone must not tend a tree
await pg.getByRole('button', { name: /Tend tree-1/ }).click(); ok('insight alone refused', (await pg.locator('#line').innerText()).includes('Certify an action'))
await pg.getByRole('button', { name: /Activate Hope: Activate Hope prompt/ }).click()
await pg.fill('.cc textarea', 'Delight, with the worry still in my chest')
const s0 = pg.locator('.cc [role=group]'); await s0.nth(0).getByRole('button', { name: 'Bliss' }).click(); await s0.nth(1).getByRole('button', { name: 'Fear' }).click()
await shot('3-first-tree-practice')
await pg.getByRole('button', { name: 'Something moved' }).click()
await pg.getByRole('button', { name: 'Save as a BAR' }).click()
await shot('4-first-tree-bar-saved')
ok('first BAR saved with simulated coin', (await pg.locator('.cc .done').innerText()).includes('simulated coin'))
// second round
await pg.getByRole('button', { name: /Integrate Gains: Integrate Gains prompt/ }).click(); await pg.fill('.cc textarea', 'Peace, next to the frustration')
await pg.getByRole('button', { name: 'Something moved' }).click(); await pg.getByRole('button', { name: 'Save as a BAR' }).click()
ok('two saved rounds, two coins', (await pg.locator('.cc .done').count()) === 2 && (await pg.locator('.cc .done:has-text("simulated coin")').count()) === 2)
// certify the action, then tend + harvest
await pg.fill('.cc input', 'Sent the invitation'); await pg.getByRole('button', { name: 'I took the action' }).click()
await shot('5-first-tree-certified')
await pg.getByRole('button', { name: /Tend tree-1/ }).click(); await pg.getByRole('button', { name: /Swing the axe at tree-1/ }).click()
await pg.getByRole('button', { name: 'Carry timber to the house' }).click()
await shot('6-first-tree-timber')
ok('world shows 4/6 timber with evidence lineage', (await pg.locator('#world').innerText()).includes('4/6') && (await pg.locator('#world').innerText()).includes('lineage'))
// reload keeps everything, parent still open
await pg.reload(); await pg.waitForSelector('#b-say')
ok('reload resumes both rounds', (await pg.locator('.cc .done').count()) === 2)
await shot('7-first-tree-after-reload')
// baseline unchanged
await pg.goto(base + '/foundry/first-tree/index.html'); await pg.waitForSelector('#b-cult')
await pg.fill('#say', 'A hall where friends can rest after the long walk'); await pg.click('#b-say'); await pg.click('#b-cult')
ok('original baseline still tends a tree with its fixture ids', (await pg.locator('#line').innerText()).includes('tree answers'))
// ---- harness (second adapter) ----
await pg.goto(base + '/foundry/cultivation/index.html'); await pg.waitForSelector('#new'); await pg.click('#new')
const h0 = pg.locator('.cc [role=group]').nth(0), h1 = pg.locator('.cc [role=group]').nth(1)
await h0.getByRole('button', { name: 'Bliss' }).click(); await h1.getByRole('button', { name: 'Fear' }).click(); await pg.getByRole('button', { name: 'Set these feelings' }).click()
await pg.getByRole('button', { name: /Activate Hope: Activate Hope prompt/ }).click(); await pg.fill('.cc textarea', 'Delight and worry together')
await pg.getByRole('button', { name: 'Something moved' }).click(); await pg.getByRole('button', { name: 'Save as a BAR' }).click()
await shot('8-harness-saved'); ok('harness drives the same core to a saved BAR', (await pg.locator('#log').innerText()).includes('simulated coins 1'))
ok('no page errors', errs.length === 0); if (errs.length) receipt.push(...errs)
fs.writeFileSync(path.join(out, 'receipt.txt'), receipt.join('\n') + '\n'); console.log(receipt.join('\n'))
await b.close(); srv.close()
