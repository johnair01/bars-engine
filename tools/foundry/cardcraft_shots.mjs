// Cultivation Cardcraft 001: phone-size screenshots of the six storyboard frames (plus the kept-BAR moment) and one
// touch playthrough from an empty save, with a receipt. Usage: node tools/foundry/cardcraft_shots.mjs <outDir>
// Serves public/ itself; no database. Fonts come from Google Fonts when the network allows, else fall back.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const out = process.argv[2] || '/tmp/cardcraft-shots'; fs.mkdirSync(out, { recursive: true })
const root = path.resolve('public')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r) })
await new Promise((res) => srv.listen(0, res)); const base = `http://127.0.0.1:${srv.address().port}/foundry/cultivation/cardcraft.html`
const b = await chromium.launch(); const receipt = []
const ok = (name, cond) => { receipt.push(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) process.exitCode = 1 }
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.DSF || 2), hasTouch: true, isMobile: true })
const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && errs.push(m.text()))
const settle = async () => { await pg.evaluate(() => document.fonts && document.fonts.ready); await pg.waitForTimeout(2800) }

const names = ['', '1-plant', '2-want', '3-feel', '4-moves', '5-practice', '6-bar', '7-kept']
for (let f = 1; f <= 7; f++) {
  await pg.goto(`${base}?frame=${f}`); await pg.waitForSelector('.cc'); await settle()
  await pg.screenshot({ path: path.join(out, `${names[f]}.png`) })
  await pg.screenshot({ path: path.join(out, `${names[f]}-full.png`), fullPage: true })
}
ok('frame 3 keeps two Metal feelings apart', await pg.goto(`${base}?frame=3`).then(() => pg.locator('.why').count()) === 4)

// Playthrough from nothing, by touch.
await pg.goto(base); await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForSelector('#cc-q1')
const tap = (name, scope = pg) => scope.getByRole('button', { name, exact: true }).first().tap()
await pg.fill('#cc-q1', 'A supper where the street meets'); await tap('Plant this creation')
await tap('Delighted'); await tap('Take Direct Action'); await tap('Next: how it feels now')
ok('Q2 saved with the exact word', JSON.stringify(await pg.evaluate(() => Object.values(window.cardcraft.store.creations)[0].answers.q2)) === '["wood:delighted"]')
await tap('Isolated'); await tap('Overwhelmed'); await tap('Anxiety'); await tap('None of these'); await tap('See the moves')
const cur = await pg.evaluate(() => Object.values(window.cardcraft.store.creations)[0].answers.q4)
ok('Q4 keeps two same-element words', cur.includes('metal:overwhelmed') && cur.includes('metal:anxiety'))
ok('Renew Vitality offered with its fixture', (await pg.getByRole('button', { name: /Try the Renew Vitality fixture/ }).count()) === 1)
await pg.getByRole('button', { name: /Try the Renew Vitality fixture/ }).tap()
await pg.fill('#cc-obs', 'Lighter, and still a bit much'); await tap('Delighted'); await tap('Overwhelmed'); await tap('Something moved')
await pg.locator('.barcard textarea').fill('Lighter, still a bit much. Worth it.'); await tap('Keep as a BAR')
await pg.waitForTimeout(650); await pg.screenshot({ path: path.join(out, 'play-ritual.png') })
await pg.waitForTimeout(2200)
const st = await pg.evaluate(() => window.cardcraft.store)
const bar = Object.values(st.bars)[0]
ok('BAR kept with the edited words and exact mixed feelings', bar && bar.text === 'Lighter, still a bit much. Worth it.' && bar.feelings.satisfied[0] === 'wood:delighted' && bar.feelings.dissatisfied[0] === 'metal:overwhelmed')
ok('one simulated vibeulon linked to the BAR', st.mints.length === 1 && st.mints[0].barId === bar.id && st.mints[0].wallet === null)
await pg.screenshot({ path: path.join(out, 'play-kept.png') })
await pg.reload(); await pg.waitForSelector('.cc')
ok('reload keeps the save and the parent open', await pg.evaluate(() => { const s = window.cardcraft.store; return Object.keys(s.bars).length === 1 && Object.values(s.creations)[0].status === 'open' }))
// touch targets
const small = await pg.evaluate(() => [...document.querySelectorAll('button, textarea, input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44) }).map((e) => e.textContent.trim().slice(0, 20)))
ok(`every control is at least 44px (${small.join(', ') || 'none small'})`, small.length === 0)
ok(`no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`, errs.length === 0)
fs.writeFileSync(path.join(out, 'receipt.txt'), receipt.join('\n') + '\n')
console.log(receipt.join('\n'))
await b.close(); srv.close()
