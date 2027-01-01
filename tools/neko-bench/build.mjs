#!/usr/bin/env node
// Builds the Neko Animator bench for the Commons Animation exhibit into public/vendor/neko-animation-bench-001/ (the UI Bible gate skips vendored code).
// Ticket cmyd8ih0v05o234gpi2gf0rdo. Upstream is MIT: https://github.com/neko-legends/neko-animator
//
//   node tools/neko-bench/build.mjs
//
// It clones upstream at one pinned commit, applies commons.patch (the sect cultivator in the Examples menu, the
// ninja out of it), swaps the 4.5 MB ninja model for the sect body Wendell passed in Casting 002, builds with
// upstream's own `npm ci && npm test && npm run build`, and writes the static site here with LICENSE beside it.
// next.config.ts serves the folder under the live store's sandbox header, so the page gets the live store's
// storage shim too (src/lib/live/store.ts), and behaves as a /live/ game does.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const COMMIT = '55d3d5fe547ad563016947c393b7f550a66cd360'
const REPO = 'https://github.com/neko-legends/neko-animator.git'
const BODY = { file: 'public/foundry/characters/sect-man-a.glb', sha256: 'b6b28a7481b3dd717660b3d564ef18115b8f7900664be40b96f4b1c5feec52e4' }

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const out = path.join(root, 'public/vendor/neko-animation-bench-001')
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })
const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

const body = path.join(root, BODY.file)
if (sha(body) !== BODY.sha256) throw new Error(`${BODY.file} is not revision ${BODY.sha256.slice(0, 8)}; the bench pins the approved body`)

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neko-bench-'))
const src = path.join(work, 'neko-animator')
run('git', ['init', '-q', src])
run('git', ['fetch', '-q', '--depth', '1', REPO, COMMIT], src)
run('git', ['checkout', '-q', 'FETCH_HEAD'], src)
run('git', ['apply', path.join(here, 'commons.patch')], src)
fs.rmSync(path.join(src, 'public/characters/ninja.glb'))
fs.rmSync(path.join(src, 'public/characters/ninja.json'))
fs.copyFileSync(body, path.join(src, 'public/characters/sect-man-a.glb'))
fs.copyFileSync(path.join(here, 'sect-man-a.json'), path.join(src, 'public/characters/sect-man-a.json'))

run('npm', ['ci', '--no-audit', '--no-fund', '--ignore-scripts'], src)
run('npm', ['test'], src)
run('npm', ['run', 'build'], src)

// The live store's storage shim, first in <head>, exactly as src/app/live/[...path]/route.ts serves a /live/ page.
const store = fs.readFileSync(path.join(root, 'src/lib/live/store.ts'), 'utf8')
const block = /export const STORAGE_SHIM = ([\s\S]*?)\n\n/.exec(store)
if (!block) throw new Error('STORAGE_SHIM not found in src/lib/live/store.ts')
const shim = [...block[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join('')
const indexFile = path.join(src, 'dist/index.html')
const html = fs.readFileSync(indexFile, 'utf8')
const head = /<head[^>]*>/i.exec(html)
fs.writeFileSync(indexFile, html.slice(0, head.index + head[0].length) + shim + html.slice(head.index + head[0].length))

fs.rmSync(out, { recursive: true, force: true })
fs.cpSync(path.join(src, 'dist'), out, { recursive: true })
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENSE.txt'))
fs.copyFileSync(path.join(here, 'VENDOR.md'), path.join(out, 'VENDOR.md'))
fs.rmSync(work, { recursive: true, force: true })
console.log(`Neko ${COMMIT.slice(0, 7)} built into ${path.relative(root, out)}`)
