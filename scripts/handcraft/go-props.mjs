// Writes the Go set's models from the sizes in public/go/stone.js: public/go/{stone-black,stone-white,bowl,board-9x9}.glb.
//   node scripts/handcraft/go-props.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
globalThis.FileReader ||= class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend() }) } } // the exporter wants the browser's reader
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/go')
const { stoneProfile, BOARD, BOWL } = await import(pathToFileURL(path.join(out, 'stone.js')))
const mat = (name, color, roughness) => Object.assign(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 }), { name })
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), seg)
const mesh = (name, geo, m) => Object.assign(new THREE.Mesh(geo, m), { name })
const models = {}
models['stone-black'] = mesh('stone', lathe(stoneProfile(8, 4), 32), mat('slate', 0x1d1f23, 0.42)) // slate and shell, as real stones are
models['stone-white'] = mesh('stone', lathe(stoneProfile(8, 4), 32), mat('shell', 0xf1eadb, 0.28))
{ // the bowl: a turned wooden bowl, round in the belly, open at the top; its foot stands on y = 0
  const { r, h, wall } = BOWL, o = [], i = [], belly = (t) => (0.62 + 0.38 * Math.sin(Math.PI * (0.12 + 0.62 * t)) ** 0.8)
  for (let k = 0; k <= 16; k++) { const t = k / 16; o.push([r * belly(t), h * t]); i.push([r * belly(t) - wall, Math.max(wall, h * t)]) }
  models.bowl = mesh('bowl', lathe([[0, 0], ...o, [r * belly(1) - wall / 2, h + 0.0012], ...i.reverse(), [0, wall]], 40), mat('chestnut', 0x6b3a22, 0.55))
}
{ // the board: a kaya block, its top at y = 0, the lines and star points laid 0.2 mm proud of it
  const { n, dx, dz, margin, thick } = BOARD, W = (n - 1) * dx, D = (n - 1) * dz, g = new THREE.Group(); g.name = 'board'
  const block = new THREE.BoxGeometry(W + 2 * margin, thick, D + 2 * margin); block.translate(0, -thick / 2, 0); g.add(mesh('block', block, mat('kaya', 0xd9a95f, 0.6)))
  const quads = [], q = (x0, z0, x1, z1) => quads.push([x0, z0, x1, z1]), w = 0.0005
  for (let k = 0; k < n; k++) { const x = -W / 2 + k * dx, z = -D / 2 + k * dz; q(x - w, -D / 2 - w, x + w, D / 2 + w); q(-W / 2 - w, z - w, W / 2 + w, z + w) }
  const pos = [], idx = []; for (const [a, b, c, d] of quads) { const k = pos.length / 3; pos.push(a, 0.0002, b, a, 0.0002, d, c, 0.0002, d, c, 0.0002, b); idx.push(k, k + 1, k + 2, k, k + 2, k + 3) }
  const disc = (x, z) => { const k = pos.length / 3; pos.push(x, 0.00025, z); for (let a = 0; a < 16; a++) pos.push(x + 0.0019 * Math.sin((a / 8) * Math.PI), 0.00025, z + 0.0019 * Math.cos((a / 8) * Math.PI)); for (let a = 0; a < 16; a++) idx.push(k, k + 1 + a, k + 1 + ((a + 1) % 16)) }
  for (const [c, r] of [[-2, -2], [2, -2], [0, 0], [-2, 2], [2, 2]]) disc(c * dx, r * dz)
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setIndex(idx); lg.computeVertexNormals(); g.add(mesh('lines', lg, mat('ink', 0x2a1b10, 0.9)))
  models['board-9x9'] = g
}
for (const [name, m] of Object.entries(models)) {
  const buf = Buffer.from(await new GLTFExporter().parseAsync(m, { binary: true, trs: true }))
  fs.writeFileSync(path.join(out, name + '.glb'), buf); console.log(name + '.glb', buf.length, 'bytes')
}
