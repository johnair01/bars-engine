// Cultivation Cardcraft 002: phone-size screenshots of Done for now, the creations list, the thread and the quest
// draft, and a touch playthrough with a receipt. Usage: node tools/foundry/cardcraft002_shots.mjs <outDir> [v2save.json]
// Serves public/ itself; no database, no wallet. The optional v2 save is a Cardcraft 001 store, seeded into the v2 key
// to check the one-way copy.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const out = process.argv[2] || '/tmp/cardcraft002-shots'; fs.mkdirSync(out, { recursive: true })
const v2save = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : null
const root = path.resolve('public')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' }
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r) })
await new Promise((res) => srv.listen(0, res)); const base = `http://127.0.0.1:${srv.address().port}/foundry/cultivation/cardcraft.html`
const b = await chromium.launch(); const receipt = []
const ok = (name, cond) => { receipt.push(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) process.exitCode = 1 }
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.DSF || 2), hasTouch: true, isMobile: true })
const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(String(e))); pg.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && errs.push(m.text()))
const settle = async () => { await pg.evaluate(() => document.fonts && document.fonts.ready); await pg.waitForTimeout(600) }
const store = () => pg.evaluate(() => window.cardcraft.store)
const tap = (name) => pg.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).first().tap()
const shot = async (name) => { await settle(); await pg.screenshot({ path: path.join(out, `${name}.png`) }); await pg.screenshot({ path: path.join(out, `${name}-full.png`), fullPage: true }) }

for (const [f, name] of [[8, '8-done'], [9, '9-list'], [10, '10-thread'], [11, '11-quest'], [12, '12-campaign']]) {
  await pg.goto(`${base}?frame=${f}`); await pg.waitForSelector('.cc'); await shot(name)
}

// Playthrough from nothing, by touch.
await pg.goto(base); await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForSelector('#cc-q1')
ok('no Done for now before anything is planted', (await pg.getByRole('button', { name: 'Done for now' }).count()) === 0)
await pg.fill('#cc-q1', 'A supper where the street meets'); await tap('Plant this creation')
// Done for now before any round: allowed, ends a session, mints nothing.
await tap('Done for now'); await shot('p1-done-empty')
ok('preview before any round says no moves and no BAR', /Moves this session: none yet/.test(await pg.textContent('main')) && /No BAR kept/.test(await pg.textContent('main')))
await tap('Done')
let st = await store(); let c = Object.values(st.creations)[0]
ok('empty session ended, creation open, nothing minted', c.sessions.length === 1 && !!c.sessions[0].endedSeq && c.status === 'open' && st.mints.length === 0)
ok('standalone Done returns to the list', (await pg.textContent('h1')) === 'Your creations'); await shot('p2-list')
await tap(/^Resume/); await pg.waitForSelector('.scene-want')
await tap('Delighted'); await tap('Next: how it feels now')
await tap('Isolated'); await tap('Anxiety'); await tap('See the moves')
// Round 1: fixture, kept. Round 2: declined. Round 3: canonical, left mid-practice.
await pg.getByRole('button', { name: /Try the Renew Vitality fixture/ }).tap()
await pg.fill('#cc-obs', 'Lighter when I picture the kids'); await tap('Delighted'); await tap('Something moved')
await tap('Keep as a BAR'); await pg.waitForTimeout(2600)
await tap('Another round'); await pg.getByRole('button', { name: /^Play / }).first().tap(); await tap('Rather not say')
await tap('Another round'); await pg.getByRole('button', { name: /^Play / }).first().tap()
await pg.fill('#cc-obs', 'Half a thought about Dana')
await tap('Done for now'); await shot('p3-done-pending')
ok('pending practice asks keep or let go', (await pg.getByRole('button', { name: 'Keep it for next time' }).count()) === 1)
await tap('Done'); ok('Done refused until the draft choice is made', /Keep the unfinished words/.test(await pg.textContent('.alert')))
await tap('Keep it for next time'); await pg.fill('[aria-label="Your next step, optional"]', 'Ask Dana'); await tap('Done')
st = await store(); c = Object.values(st.creations)[0]
ok('two sessions, the second records rounds in order', c.sessions.length === 2 && c.sessions[1].events.filter((e) => e.kind === 'round').length === 3)
ok('one BAR, one simulated mint, no extra', Object.keys(st.bars).length === 1 && st.mints.length === 1)
ok('kept draft stored privately, practice still open', c.pendingDraft && c.pendingDraft.report.text === 'Half a thought about Dana' && c.rounds[2].status === 'practicing')
ok('no certificate, no closing, no quest from insight', st.certs.length === 0 && c.status === 'open' && Object.keys(st.quests).length === 0)
await pg.reload(); await pg.waitForSelector('.cc')
ok('reload lands on the list with the save', (await pg.textContent('h1')) === 'Your creations' && /unfinished words kept/.test(await pg.textContent('main')))
await tap(/^Resume/); await pg.waitForSelector('#cc-obs')
ok('resume returns to the open practice with the kept words', (await pg.inputValue('#cc-obs')) === 'Half a thought about Dana')
st = await store(); ok('resume replays nothing', Object.values(st.creations)[0].rounds.length === 3 && Object.keys(st.bars).length === 1)
await tap('Something moved'); await tap('Keep as a BAR'); await pg.waitForTimeout(400)
// Child creation: plant inside, back goes to the parent.
await tap('Done for now'); await tap('Done'); await tap(/^Thread/); await shot('p4-thread')
await tap('Plant a creation inside this one'); await pg.fill('#cc-q1', 'Ask Dana to co-host'); await tap('Plant this creation')
ok('child shows its parent', /Inside: A supper/.test(await pg.textContent('header')))
await tap('Done for now'); await tap('Done')
ok('child Done returns to the parent, not the child', (await pg.textContent('h1')) === 'A supper where the street meets')
// Quest from two BARs, then a second related one.
await tap('Done for now'); await tap('Make a quest from these BARs'); await shot('p5-quest-empty')
st = await store(); const bars = Object.keys(st.bars)
await tap('An action I can take')
for (const id of bars) { const t = st.bars[id].text; const ch = pg.getByRole('button', { name: t.length > 48 ? t.slice(0, 46) + '…' : t, exact: true }); if ((await ch.getAttribute('aria-pressed')) !== 'true') await ch.tap() }
await pg.fill('#cc-goal', 'Host the first street supper with Dana'); await pg.fill('#cc-crit', 'Six neighbours sit down to eat on the corner')
await tap('Show Up'); await shot('p6-quest-filled'); await tap('Accept this quest')
await tap('Done'); await tap(/^Thread/)
await tap('Make a quest from its BARs'); await tap('Something I need to learn')
ok('from the thread, no BAR is picked for the player', (await pg.locator('.barchip[aria-pressed="true"]').count()) === 0)
await tap('Accept this quest'); ok('a quest needs a goal, a criterion and a source BAR', (await pg.locator('.alert').count()) === 1)
await pg.locator('.barchip').first().tap()
await pg.fill('#cc-goal', 'Learn the names on my block'); await pg.fill('#cc-crit', 'I greet ten neighbours by name'); await tap('Open Up')
await tap('Host the first street supper with Dana'); await tap('Accept this quest'); await shot('p7-thread-quests')
st = await store()
const qs = Object.values(st.quests); const camps = Object.values(st.campaigns)
ok('two quest drafts in one local campaign, second related, not sequenced', qs.length === 2 && camps.length === 1 && camps[0].local && camps[0].questIds.length === 2 && qs[1].relatesTo[0] === qs[0].id)
ok('quests keep source BAR provenance and the criterion', qs[0].sourceBarIds.length === 2 && qs[0].completionConditions[0] === 'Six neighbours sit down to eat on the corner')
ok('no BAR duplicated, no mint, nothing published or completed', Object.keys(st.bars).length === 2 && st.mints.length === 1 && qs.every((q) => q.status === 'draft' && q.reviewStatus === 'local_draft') && st.certs.length === 0)

// Adapter exit contract.
await pg.goto(`${base}?adapter=echo`); await pg.waitForSelector('.cc'); await tap(/^Resume/); await tap('Done for now'); await tap('Done')
const ex = await pg.evaluate(() => window.cardcraft.exits)
ok('onExit gets returnTo exactly as passed, with the ended session id or null', ex.length === 1 && ex[0].reason === 'done_for_now' && ex[0].returnTo.pose === 'kneel' && ex[0].returnTo.target === 'seed-bed' && (ex[0].sessionId === null || /^ss-/.test(ex[0].sessionId)))
await shot('p8-adapter-echo')

// v2 save copy, one way.
if (v2save) {
  await pg.goto(base); await pg.evaluate((x) => { localStorage.clear(); localStorage.setItem('cultivation-cardcraft-v2', x) }, v2save); await pg.reload(); await pg.waitForSelector('.cc')
  const after = await pg.evaluate(() => ({ from: window.cardcraftSaveFrom, v2: localStorage.getItem('cultivation-cardcraft-v2'), s: window.cardcraft.store }))
  ok('v2 save copied in and upgraded to v3', after.from === 'v2' && after.s.v === 3 && Object.keys(after.s.bars).length === Object.keys(JSON.parse(v2save).bars).length)
  await tap(/^Resume/); await tap('Done for now'); await tap('Done')
  ok('v2 key never written', (await pg.evaluate(() => localStorage.getItem('cultivation-cardcraft-v2'))) === v2save)
  await tap(/^Thread/); await shot('p9-migrated-thread')
  ok('migrated rounds show as earlier, no session invented for them', /Before sessions were kept/.test(await pg.textContent('main')))
}
const small = await pg.evaluate(() => [...document.querySelectorAll('button, textarea, input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44) }).map((e) => e.textContent.trim().slice(0, 20)))
ok(`every control is at least 44px (${small.join(', ') || 'none small'})`, small.length === 0)
ok(`no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`, errs.length === 0)
fs.writeFileSync(path.join(out, 'receipt.txt'), receipt.join('\n') + '\n')
console.log(receipt.join('\n'))
await b.close(); srv.close()
