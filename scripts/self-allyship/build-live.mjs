// Builds the playable Self-Allyship page: bundles the real resolver (with the real deck and contract JSON inlined)
// into one index.html. Usage: node scripts/self-allyship/build-live.mjs <out-dir>
import { build } from 'esbuild'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('usage: build-live.mjs <out-dir>')
const root = path.resolve(new URL('../..', import.meta.url).pathname)
const res = await build({
  entryPoints: [path.join(root, 'src/lib/self-allyship/live-entry.ts')],
  bundle: true, write: false, format: 'iife', minify: true, target: 'es2019', loader: { '.json': 'json' },
})
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const tpl = readFileSync(path.join(root, 'scripts/self-allyship/live-template.html'), 'utf8')
mkdirSync(out, { recursive: true })
writeFileSync(path.join(out, 'index.html'), tpl.replace('/*__BUNDLE__*/', () => js))
console.log('wrote', path.join(out, 'index.html'), 'bundle bytes', js.length)
