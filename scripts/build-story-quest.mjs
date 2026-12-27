/**
 * Build the live files of the story quest: the runner bundled with the farm's own rules, and the pages beside it.
 *
 *   node scripts/build-story-quest.mjs <out folder> [grove|trail|help]
 *
 * The source is src/lib/story-quest: runner.ts and scenes.ts, live/ (the pages and the first walk) and grove/ and trail/ (the two rivalries, each of which
 * replaces the story and the two bindings). The folders are published to live/orientation-quest-004/ and live/grove-workshop-003/ and live/trail-gate-003/.
 * help/ is the villagers' days (live/village-days-001/): its own pages' script, and a runner built from src/lib/keepers/visit.ts.
 */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The page checks its story with these. The lines Wendell passed and the notes on each voice are for the writer, so they stay here. */
const MEASURES = ['id', 'resident', 'name', 'longest', 'habit', 'never']
const measuresOnly = life => ({
  name: 'voice-measures',
  setup: b => b.onLoad({ filter: /story-quest\/voices\.json$/ }, ({ path: f }) => {
    const { voices } = JSON.parse(readFileSync(f, 'utf8'))
    return { loader: 'json', contents: JSON.stringify({ voices: Object.fromEntries(Object.entries(voices).map(([k, v]) => [k, Object.fromEntries((life ? [...MEASURES, 'life'] : MEASURES).map(m => [m, v[m]]))])) }) }
  }),
})

/** `notes: true` keeps the whole of voices.json, for scripts/punch-up.mjs. */
export async function bundle({ notes = false, life = false, entry = 'src/lib/story-quest/runner.ts' } = {}) {
  const r = await build({
    entryPoints: [path.join(root, entry)], alias: { '@': path.join(root, 'src') }, bundle: true, minifySyntax: true,
    format: 'esm', target: 'es2020', write: false, legalComments: 'none', charset: 'utf8', plugins: notes ? [] : [measuresOnly(life)],
    banner: { js: `// Built by scripts/build-story-quest.mjs from ${entry} and src/lib/between/farm.ts. Do not edit.` },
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
  const js = await bundle(story === 'help' ? { entry: 'src/lib/keepers/visit.ts', life: true } : {})
  writeFileSync(path.join(out, 'runner.js'), js)
  console.log(`${out}: runner.js ${(js.length / 1024).toFixed(0)} KB, and the pages beside it`)
}
