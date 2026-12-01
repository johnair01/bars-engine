/* eslint-disable @typescript-eslint/no-require-imports -- standalone node diagnostic script */
// Loads each Vesper variant with the existing Foundry runtime (public/foundry/core.js), carries the shared Idle and Walk
// clips with the existing 'ual-tripo' adapter, and samples the skinned vertices of the hair part and the collar region.
// node foundry_runtime_check.js <baseURL> <out.json> name=path ...
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [base, out, ...vs] = process.argv.slice(2);
  const br = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const pg = await br.newPage();
  pg.on('pageerror', e => console.log('PAGEERR', e.message));
  pg.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await pg.goto(base + '/foundry/proving-grounds.html'); // brings the importmap (three) in
  await pg.waitForFunction(() => window.__foundry && window.__foundry.state.loaded, null, { timeout: 120000 }).catch(() => console.log('proving-grounds did not report loaded'));
  const res = {};
  for (const v of vs) {
    const [name, file] = v.split('=');
    res[name] = await pg.evaluate(async ({ file }) => {
      const core = await import('/foundry/core.js'), T = await import('three');
      const { gltf, bytes } = await core.loadGLB(file); const info = core.measure(gltf);
      const fig = core.stand(gltf, 1.7, 0);
      const b = await core.bakeShared(fig, 'ual-tripo', ['Idle_Loop', 'Walk_Loop']);
      const clips = { ...Object.fromEntries(gltf.animations.map(a => [a.name, a])), ...Object.fromEntries(b.clips.map(c => [c.name, c])) };
      const mixer = new T.AnimationMixer(fig.figure);
      const hair = fig.meshes.find(m => m.name === 'tripo_part_13'), col = fig.meshes.find(m => m.name === 'tripo_part_3');
      const tmp = new T.Vector3();
      const pos = (m, idx) => { m.skeleton.update(); return idx.map(i => { m.getVertexPosition(i, tmp); return [tmp.x, tmp.y, tmp.z]; }); };
      const all = m => [...Array(m.geometry.attributes.position.count).keys()];
      fig.figure.updateMatrixWorld(true);
      const restH = pos(hair, all(hair));
      const edges = []; const ix = hair.geometry.index.array; for (let i = 0; i < ix.length; i += 3) edges.push([ix[i], ix[i + 1]], [ix[i + 1], ix[i + 2]]);
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const restC = pos(col, all(col)); const sel = restC.map((p, i) => (p[1] > 0.74 && Math.abs(p[0]) < 0.075) ? i : -1).filter(i => i >= 0);
      const outc = { info, bytes, shared: b.report, clips: {} };
      for (const [cn, clip] of Object.entries(clips)) {
        mixer.stopAllAction(); const act = mixer.clipAction(clip); act.play();
        let worst = 0; const collar = []; const n = Math.max(8, Math.round(clip.duration * 12));
        for (let k = 0; k <= n; k++) {
          mixer.setTime(k * clip.duration / n); fig.figure.updateMatrixWorld(true);
          const P = pos(hair, all(hair)); for (const [u, w] of edges) { const r = d(P[u], P[w]) / Math.max(d(restH[u], restH[w]), 1e-6); if (r > worst) worst = r; }
          collar.push(pos(col, sel));
        }
        outc.clips[cn] = { hairMaxEdgeRatio: +worst.toFixed(2), frames: n + 1, collar, selN: sel.length };
      }
      return outc;
    }, { file: base + '/' + file });
    console.log(name, 'loaded', JSON.stringify({ tris: res[name].info.triangles, joints: res[name].info.joints, clips: res[name].info.clips.map(c => c.name) }));
  }
  fs.writeFileSync(out, JSON.stringify(res)); await br.close();
})();
