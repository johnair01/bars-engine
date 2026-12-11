// Builds the phone page for the Self-Allyship oracle: bundles the real oracle module (die, deck and contract JSON inlined)
// into one index.html. Usage: node scripts/self-allyship/build-oracle-live.mjs <out-dir>
import { build } from 'esbuild'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('usage: build-oracle-live.mjs <out-dir>')
const root = path.resolve(new URL('../..', import.meta.url).pathname)
const res = await build({
  entryPoints: [path.join(root, 'src/lib/self-allyship/oracle-live-entry.ts')],
  bundle: true, write: false, format: 'iife', minify: true, target: 'es2019', loader: { '.json': 'json' },
})
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const tpl = readFileSync(path.join(root, 'scripts/self-allyship/oracle-live-template.html'), 'utf8')
mkdirSync(out, { recursive: true })
writeFileSync(path.join(out, 'index.html'), tpl.replace('/*__BUNDLE__*/', () => js))
console.log('wrote', path.join(out, 'index.html'), 'bundle bytes', js.length)
