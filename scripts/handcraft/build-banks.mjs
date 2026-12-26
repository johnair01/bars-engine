// Fit the vendored handcraft finger motions (MIT, Kevin Ngo 2026, public/handcraft/vendor) onto each figure's swapped MPFB
// hands and write one small bank per figure: public/handcraft/banks/<key>.json.
//   node scripts/handcraft/build-banks.mjs <handcraft-checkout> <hands-dir> [figure key]   (one figure, or all five)
// <handcraft-checkout> holds library/hands.glb (8.7 MB, not vendored). <hands-dir> holds <key>-j<0|1>.glb, each the figure's two
// swapped hands and their bones exported with three's GLTFExporter ({trs: true}); see scripts/handcraft/export-hands.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Quaternion } from 'three'
const here = path.dirname(fileURLToPath(import.meta.url)), V = path.join(here, '../../public/handcraft/vendor/retarget/')
const { unpack } = await import(V + 'glb.js'), { adapter } = await import(V + 'adapter.js')
const [src, dir, only] = process.argv.slice(2)
const bank = unpack(fs.readFileSync(path.join(src, 'library/hands.glb')))
const cat = JSON.parse(fs.readFileSync(path.join(here, '../../public/handcraft/vendor/library/catalog.json')))
export const TAKES = ['Rest', 'Fidget', 'Point', 'Wave', 'Beckon', 'Halt', 'Approve', 'Rail', 'Handle', 'Loop', 'Line', 'Cup', 'Pinch', 'Card', 'Case', 'Stylus']
// figure key -> swapHands mode it is fitted for (1 = {joints: true}, the homestead hands)
export const FIGURES = { 'sect-man-a': 0, 'sect-woman-b': 0, 'sect-woman-c': 0, 'vsix-joiner': 1, 'village-joiner': 1, 'vsix-lamp': 1, 'vsix-seed': 1, 'vsix-tea': 1, 'vsix-gate': 1, 'vsix-road': 1 }
// takes only some figures carry: Token closes on the Go stone (public/go, 2026-12-25), tried on one body first
export const EXTRA = { 'sect-woman-b': ['Token'] }
const fing = { index: 'Index', middle: 'Mid', ring: 'Ring', pinky: 'Pinky', thumb: 'Thumb' }
const mapFor = (s) => { const m = { ['hand_' + s]: s.toUpperCase() + '_Hand' }; for (const [d, n] of Object.entries(fing)) for (let j = 1; j <= 3; j++) m[`${d}_0${j}_${s}`] = `${s.toUpperCase()}_${n}${j}`; return m }
// handcraft's fitter pushes neighbouring fingers apart frame by frame, and on our hands that correction can pop (a thumb turned 30
// degrees in one frame, measured 2026-12-23). The correction is the fitted rotation divided by the unfitted one; smooth it over
// time (7-tap binomial) and put it back on the unfitted track, so the fingers still clear each other without the pop.
const TAPS = [1, 6, 15, 20, 15, 6, 1].map((x) => x / 64)
function smoothFit(fit, raw) {
  const n = raw.keys[0].times.length
  return { ...fit, keys: fit.keys.map((k, j) => {
    const r = raw.keys[j], c = []
    for (let f = 0; f < n; f++) { const a = new Quaternion().fromArray(r.values, f * 4).invert().multiply(new Quaternion().fromArray(k.values, f * 4)); if (a.w < 0) a.set(-a.x, -a.y, -a.z, -a.w); c.push(a) }
    const values = new Float32Array(n * 4), out = new Quaternion(), q = new Quaternion()
    for (let f = 0; f < n; f++) {
      let x = 0, y = 0, z = 0, w = 0
      TAPS.forEach((t, i) => { const g = c[Math.min(Math.max(f + i - 3, 0), n - 1)]; x += t * g.x; y += t * g.y; z += t * g.z; w += t * g.w })
      out.set(x, y, z, w).normalize(); q.fromArray(r.values, f * 4).multiply(out)
      if (f > 0 && q.dot(new Quaternion().fromArray(values, f * 4 - 4)) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      q.toArray(values, f * 4)
    }
    return { ...k, values } }) }
}
const byId = Object.fromEntries(cat.takes.map((t) => [t.id, t]))
for (const [key, joints] of Object.entries(FIGURES).filter(([k]) => !only || k === only)) {
  const dest = unpack(fs.readFileSync(path.join(dir, `${key}-j${joints}.glb`)))
  const out = { schema: 'handcraft-bank/1', source: 'github.com/kevintngo/handcraft (MIT)', figure: key, swap: joints ? 'joints' : 'default', rate: 30, bones: null, clips: {} }
  for (const s of ['r', 'l']) {
    const a = adapter(bank, dest, s, { map: mapFor(s) }), a0 = adapter(bank, dest, s, { map: mapFor(s), fit: false })
    for (const id of [...TAKES, ...(EXTRA[key] || [])]) {
      const o = smoothFit(a.track(id + '_' + s), a0.track(id + '_' + s)), n60 = o.keys[0].times.length
      const idx = []; for (let f = 0; f < n60; f += 2) idx.push(f); if (idx[idx.length - 1] !== n60 - 1) idx.push(n60 - 1)
      const buf = new Int16Array(idx.length * 15 * 4)
      o.keys.forEach((k, i) => idx.forEach((f, fi) => { for (let c = 0; c < 4; c++) buf[(fi * 15 + i) * 4 + c] = Math.round(k.values[f * 4 + c] * 32767) }))
      out.bones ||= o.keys.map((k) => dest.doc.nodes[k.node].name.replace(/^[LR]_/, ''))
      const t = byId[id]
      out.clips[id + '_' + s] = { frames: idx.length, last: (n60 - 1) / 60, loop: !!t.loop, events: (t.events || []).map((e) => ({ t: +(e.frame / 60).toFixed(3), label: e.label })), q: Buffer.from(buf.buffer).toString('base64') }
    }
  }
  const text = JSON.stringify(out); out.sha256 = createHash('sha256').update(text).digest('hex')
  fs.writeFileSync(path.join(here, `../../public/handcraft/banks/${key}.json`), JSON.stringify(out))
  console.log(key, Object.keys(out.clips).length, 'clips', (text.length / 1024).toFixed(0), 'KB')
}
