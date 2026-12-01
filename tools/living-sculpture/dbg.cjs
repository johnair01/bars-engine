const { chromium } = require('playwright'); const fs = require('fs'); const http = require('http'); const path = require('path');
const root = '/tmp/lsc/www', types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const pg = await b.newPage();
  await pg.goto(`http://localhost:${srv.address().port}/ls.html`); await pg.waitForFunction(() => window.READY);
  await pg.evaluate(v => Object.assign(globalThis, JSON.parse(v)), process.env.LSCVARS);
  await pg.evaluate(() => LSC.load('DR')); console.log(JSON.stringify(await pg.evaluate(process.argv[2] || '(LSC.dbg())')));
  await b.close(); srv.close(); })();
