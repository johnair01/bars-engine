// Writes one figure's swapped hands (both hands' meshes and finger bones, bind pose) as <out>/<key>-j<0|1>.glb for build-banks.mjs.
//   node scripts/handcraft/export-hands.mjs <figure key> <0|1 = swapHands joints> [out dir]
// It drives the live grip lab page through a local mirror of bars-engine.vercel.app/live served on :8200 and needs grip-lab2.html in
// that mirror: the live grip-lab.html with `swapHands(p)` changed to `swapHands(p, { joints: Q.get('joints') === '1' })`.
import fs from 'node:fs'
import { open } from './export-lib.mjs'
const [who, joints = '0', out = '/tmp/mirror'] = process.argv.slice(2)
const { b, pg } = await open(`http://localhost:8200/live/sect-courts/foundry/people/grip-lab2.html?joints=${joints}&who=${who}`)
await pg.waitForFunction('window.__G&&window.__G.ready', null, { timeout: 180000 })
const b64 = await pg.evaluate(async () => {
  const { p } = window.__G
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const hidden = []
  p.holder.traverse((o) => { if (o.isMesh && !/^hand-/.test(o.name)) { hidden.push([o, o.visible]); o.visible = false } })
  p.holder.updateMatrixWorld(true)
  const buf = await new GLTFExporter().parseAsync(p.holder, { binary: true, trs: true, onlyVisible: true, animations: [] })
  hidden.forEach(([o, v]) => { o.visible = v })
  let s = ''
  const u = new Uint8Array(buf)
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))
  return btoa(s)
})
fs.writeFileSync(`${out}/${who}-j${joints}.glb`, Buffer.from(b64, 'base64'))
console.log(who, Buffer.from(b64, 'base64').length, 'bytes')
await b.close()
