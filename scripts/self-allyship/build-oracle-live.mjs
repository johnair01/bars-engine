// Builds the phone page for the Self-Allyship oracle: bundles the real oracle module into one index.html. The die, deck
// and contract go in without their card wording (scripts/lib/strip-copy.ts); the page asks /api/card-copy for that.
// Usage: npx tsx scripts/self-allyship/build-oracle-live.mjs <out-dir>
import { build } from 'esbuild'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const loaded = await import('../lib/strip-copy.ts')
const { stripContract, stripDeck, stripFaces } = loaded.default ?? loaded

const out = process.argv[2]
if (!out) throw new Error('usage: build-oracle-live.mjs <out-dir>')
const root = path.resolve(new URL('../..', import.meta.url).pathname)
const STRIP = { 'faces-001.json': stripFaces, 'bar-cultivation.json': stripContract, 'allyship-deck.json': stripDeck }
const stripCopy = {
  name: 'strip-copy',
  setup(b) {
    b.onLoad({ filter: /\.json$/ }, (a) => {
      const strip = STRIP[path.basename(a.path)]
      return strip ? { contents: JSON.stringify(strip(JSON.parse(readFileSync(a.path, 'utf8')))), loader: 'json' } : undefined
    })
  },
}
const res = await build({
  entryPoints: [path.join(root, 'src/lib/self-allyship/oracle-live-entry.ts')],
  bundle: true, write: false, format: 'iife', minify: true, target: 'es2019', loader: { '.json': 'json' }, plugins: [stripCopy],
})
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const tpl = readFileSync(path.join(root, 'scripts/self-allyship/oracle-live-template.html'), 'utf8')
mkdirSync(out, { recursive: true })
writeFileSync(path.join(out, 'index.html'), tpl.replace('/*__BUNDLE__*/', () => js))
console.log('wrote', path.join(out, 'index.html'), 'bundle bytes', js.length)
