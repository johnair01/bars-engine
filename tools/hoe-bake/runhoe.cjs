/* eslint-disable @typescript-eslint/no-require-imports */
// node runhoe.cjs <landmarks> <jobjson> <out prefix>
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const [lmf, jobf, out] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const pg = await b.newPage();
  pg.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); }); pg.on('pageerror', e => console.error('pageerror', e.message));
  await pg.goto('http://localhost:8765/bake.html'); await pg.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const job = Object.assign({ lm: JSON.parse(fs.readFileSync(lmf)) }, JSON.parse(fs.readFileSync(jobf)));
  const r = await pg.evaluate(j => window.bake(j), job);
  fs.writeFileSync(out + '.clip.json', JSON.stringify(r.index)); fs.writeFileSync(out + '.report.json', JSON.stringify(r.report, null, 1));
  const h = r.report.hoe; console.log(JSON.stringify(h ? { gripDriftMm: h.gripDriftMm, footMm: h.footMm, contact: h.contact, penetration: h.penetration, jerk: { rmsAll: h.jerkDegPerS3.rmsAll, maxAll: h.jerkDegPerS3.maxAll, top3: h.jerkDegPerS3.top3 }, seam: [r.report.loopSeamDegBefore, h.loopSeamDegAfter], frames: h.frames, bodyMinY: h.bodyMinY, hoeLocal: h.hoeLocal } : r.report).slice(0, 3500));
  if (process.env.GLB) { const g = await pg.evaluate(async () => { const { GLTFExporter } = await import('/three/examples/jsm/exporters/GLTFExporter.js'); const k = window.hoeKit; const buf = await new Promise((res, rej) => new GLTFExporter().parse(k.root, res, rej, { binary: true, animations: [k.clip], onlyVisible: true })); let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }); fs.writeFileSync(out + '.glb', Buffer.from(g, 'base64')); console.log('glb bytes', fs.statSync(out + '.glb').size); }
  if (process.env.SHOTS) { const list = JSON.parse(fs.readFileSync(process.env.SHOTS)); fs.mkdirSync(out + '-shots', { recursive: true });
    for (const sh of list) { const d = await pg.evaluate(([i, o]) => window.shotFrame(i, o), [sh.i, sh.o]); fs.writeFileSync(out + '-shots/' + sh.name + '.png', Buffer.from(d.split(',')[1], 'base64')); } console.log('shots', list.length); }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
