/* eslint-disable @typescript-eslint/no-require-imports -- a standalone local script, run with node */
// Bot-walk of the dojo guide hooks (Master Yun, Community Garden, Mission Board). Runs public/wa/calrunian-dojo/dojo.js
// under a stub WorkAdventure, presses Space at each area, opens the URL the hook asks for on a LOCAL dev server and
// plays capture, plant, tend and quest. Local only. Needs the dev server started with WA_ROOM_TOKEN_SECRET=<secret>
// and the same secret in WA_SECRET here:  WA_ROOM_TOKEN_SECRET=s scripts/local/dev.sh dev; WA_SECRET=s node scripts/local/wa-guide-walk.cjs
const { chromium } = require('playwright');
const crypto = require('crypto');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const head = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ identifier: process.env.WA_PLAYER || 'test-admin', exp: Math.floor(Date.now() / 1000) + 3600 });
const TOKEN = head + '.' + crypto.createHmac('sha256', process.env.WA_SECRET || 'local-walk-secret').update(head).digest('base64url');
const fs = require('fs');
const SRC = require('path').join(__dirname, '../../public/wa/calrunian-dojo/dojo.js');
const BASE = process.env.BASE || 'http://localhost:3202';
const OUT = process.env.OUT || require('os').tmpdir();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 420, height: 760 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'bars_player_id', value: 'test-admin', url: BASE }]);
  const log = [];
  // 1. the map script under a stub WorkAdventure: the same dojo.js bytes from the repo
  const host = await ctx.newPage();
  await host.setContent('<html><body>dojo host</body></html>');
  await host.evaluate(() => {
    const subs = { enter: {}, leave: {} };
    window.__opened = []; window.__action = null; window.__removed = 0;
    const sub = (kind) => (name) => ({ subscribe: (fn) => { (subs[kind][name] ||= []).push(fn); } });
    window.WA = {
      onInit: () => Promise.resolve(),
      ui: { registerMenuCommand() {}, banner: { openBanner() {}, closeBanner() { return Promise.resolve(); } },
        displayActionMessage(o) { window.__action = o; return { remove() {} }; }, removeActionMessage() { window.__removed++; } },
      nav: { goToRoom() {}, openCoWebSite(u) { window.__opened.push(u); } },
      room: { showLayer() {}, hideLayer() {}, area: { onEnter: sub('enter'), onLeave: sub('leave') } },
      player: { state: { saveVariable: async () => {} }, userRoomToken: TOKEN },
    };
    window.__walk = (kind, name) => (subs[kind][name] || []).forEach((f) => f());
  });
  await host.addScriptTag({ content: fs.readFileSync(SRC, 'utf8') });
  await host.waitForTimeout(300);
  const stages = [
    ['Master Yun', 'yun'], ['Community Garden', 'garden'], ['Mission Board', 'board'],
  ];
  const urls = {};
  for (const [area, g] of stages) {
    await host.evaluate((a) => window.__walk('enter', a), area);
    const msg = await host.evaluate(() => window.__action && window.__action.message);
    await host.evaluate(() => window.__action.callback());
    const opened = await host.evaluate(() => window.__opened.slice(-1)[0]);
    log.push({ area, actionMessage: msg, opened });
    urls[g] = opened;
    await host.evaluate((a) => window.__walk('leave', a), area);
  }
  fs.writeFileSync(OUT + '/hooks.json', JSON.stringify(log, null, 2));
  // 2. the panel each hook opens. The token is the stub, so the page falls back to the session cookie (test-admin).
  const open = async (g) => {
    const u = urls[g].replace('https://bars-engine.vercel.app', BASE);
    const p = await ctx.newPage();
    await p.setViewportSize({ width: 420, height: 760 });
    await p.goto(u); await p.waitForTimeout(1500);
    return p;
  };
  const yun = await open('yun');
  await yun.fill('input[placeholder]', 'I am afraid to tell people about my project');
  await yun.click('text=Capture it'); await yun.waitForTimeout(1500);
  await yun.screenshot({ path: OUT + '/1-yun.png' });
  const garden = await open('garden');
  await garden.screenshot({ path: OUT + '/2a-garden-before.png' });
  await garden.click('button:has-text("Plant")'); await garden.waitForTimeout(1500);
  await garden.click('button:has-text("Tend")'); await garden.waitForTimeout(1500);
  await garden.screenshot({ path: OUT + '/2b-garden-after.png' });
  await yun.fill('input[placeholder]', 'I do not know how to ask for the first donation'); await yun.click('text=Capture it'); await yun.waitForTimeout(1500);
  const board = await open('board');
  await board.screenshot({ path: OUT + '/3a-board-before.png' });
  const bq = board.locator('button:has-text("Quest for")');
  console.log('quest buttons', await bq.count());
  if (await bq.count()) { await bq.first().click(); await board.waitForTimeout(1500); }
  await board.screenshot({ path: OUT + '/3b-board-after.png' });
  console.log(JSON.stringify(log, null, 1));
  console.log('board text:', (await board.innerText('main')).slice(0, 400));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
