/**
 * Bundle the Go rules and the simple opponent for the plain page public/go/play.html.
 *
 *   node scripts/build-go-rules.mjs          writes public/go/rules.js
 *
 * The source is src/lib/go. src/lib/go/__tests__/rules-bundle.test.ts fails when the file is out of date.
 */
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const OUT = path.join(root, 'public/go/rules.js')

export async function bundle() {
  const r = await build({
    stdin: { contents: "export * from '@/lib/go/game'\nexport { chooseTurn } from '@/lib/go/opponent'\n", resolveDir: root, loader: 'ts' },
    alias: { '@': path.join(root, 'src') }, bundle: true, minify: true, format: 'esm', target: 'es2020', write: false, legalComments: 'none',
    banner: { js: '// Built by scripts/build-go-rules.mjs from src/lib/go. Do not edit.' },
  })
  return r.outputFiles[0].text
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const js = await bundle()
  writeFileSync(OUT, js)
  console.log(`public/go/rules.js ${(js.length / 1024).toFixed(0)} KB`)
}
