/**
 * Build the live files of the story quest: the runner bundled with the farm's own rules, and the pages beside it.
 *
 *   node scripts/build-story-quest.mjs <out folder> [grove|trail]
 *
 * The source is src/lib/story-quest: runner.ts and scenes.ts, live/ (the pages and the first walk) and grove/ and trail/ (the two rivalries, each of which
 * replaces the story and the two bindings). The folders are published to live/orientation-quest-004/ and live/grove-workshop-003/ and live/trail-gate-002/.
 */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export async function bundle() {
  const r = await build({
    entryPoints: [path.join(root, 'src/lib/story-quest/runner.ts')], alias: { '@': path.join(root, 'src') }, bundle: true, minifySyntax: true,
    format: 'esm', target: 'es2020', write: false, legalComments: 'none', charset: 'utf8',
    banner: { js: '// Built by scripts/build-story-quest.mjs from src/lib/story-quest/runner.ts and src/lib/between/farm.ts. Do not edit.' },
  })
  return r.outputFiles[0].text
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2]
  if (!out) { console.error('Name an out folder'); process.exit(1) }
  mkdirSync(out, { recursive: true })
  cpSync(path.join(root, 'src/lib/story-quest/live'), out, { recursive: true })
  const story = process.argv[3]
  if (story) {
    cpSync(path.join(root, 'src/lib/story-quest', story), out, { recursive: true })
    const { title } = JSON.parse(readFileSync(path.join(out, 'quest.json'), 'utf8'))
    for (const page of ['village.html', 'commons.html', 'home.html']) {
      const f = path.join(out, page), html = readFileSync(f, 'utf8')
      writeFileSync(f, html.replace('The first walk,', title + ',').replaceAll('/live/orientation-quest-004/', `/live/${path.basename(out)}/`))
    }
  }
  const js = await bundle()
  writeFileSync(path.join(out, 'runner.js'), js)
  console.log(`${out}: runner.js ${(js.length / 1024).toFixed(0)} KB, and the pages beside it`)
}
