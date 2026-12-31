// Fit every body preset with the vendored Face Lab, all carrying the same face and neck.
//   node fit-bodies.cjs <face.json> <bodies.json> <out-dir>   -> body-ref.json and body-<name>.json
const fs = require('node:fs'), path = require('node:path')
const F = require(path.join(__dirname, '../../vendor/face-lab/Face_Lab/Wrap/fit.cjs'))
const [face, bodies, out] = process.argv.slice(2)
const base = JSON.parse(fs.readFileSync(face, 'utf8'))
const write = (name, input) => {
  const r = F.fit(input, 'final'), c = F.connect(r)
  fs.writeFileSync(path.join(out, `body-${name}.json`), JSON.stringify({ p: c.positions, f: c.f, r: c.regions, neck: r.neck }))
}
write('ref', base) // the body the head is placed against
for (const [name, body] of Object.entries(JSON.parse(fs.readFileSync(bodies, 'utf8')))) write(name, { ...base, body })
