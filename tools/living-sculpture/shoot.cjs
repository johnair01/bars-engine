// node shoot.cjs <out dir> <jobs json>: jobs = [{subject, pose, ph, view, file, opts}]
const { chromium } = require('playwright'); const fs = require('fs'); const http = require('http'); const path = require('path');
const root = process.env.LSC_ROOT || '/tmp/lsc/www', types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
(async () => {
  const out = process.argv[2], jobs = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')); fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const pg = await b.newPage();
  pg.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 300)); }); pg.on('pageerror', e => console.log('[pageerror]', e.message));
  await pg.goto(`http://localhost:${srv.address().port}/${process.env.PAGE || 'lsc.html'}`); await pg.waitForFunction(() => window.READY, null, { timeout: 60000 });
  let cur = null; const log = [];
  if (process.env.LSCVARS) await pg.evaluate(v => Object.assign(globalThis, JSON.parse(v)), process.env.LSCVARS);
  for (const j of jobs) {
    if (j.subject !== cur) { const r = await pg.evaluate(s => LSC.load(s), j.subject); cur = j.subject; console.log('loaded', cur, JSON.stringify(r)); }
    const p = j.clip ? await pg.evaluate(([n, t]) => LSC.clip(n, t), [j.clip, j.t || 0]) : await pg.evaluate(([n, ph]) => LSC.pose(n, ph), [j.pose, j.ph || 0]);
    const extra = j.pokes ? await pg.evaluate(() => LSC.pokes()) : null; const hem = await pg.evaluate(() => LSC.LS.hemStats ? LSC.LS.hemStats(LSC.S().F) : null); console.log('hem', j.file, JSON.stringify(hem));
    const url = await pg.evaluate(([v, o]) => LSC.shot(v, o), [j.view, j.opts || {}]);
    fs.writeFileSync(path.join(out, j.file), Buffer.from(url.split(',')[1], 'base64')); log.push({ ...j, ...p, pokes: extra, hem });
  }
  fs.writeFileSync(path.join(out, 'log.json'), JSON.stringify(log, null, 1)); await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
