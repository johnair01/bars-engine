#!/usr/bin/env node
/**
 * Knows when interface work is happening, and holds it to the UI Bible. Wendell, 2026-12-25: "Every game interface fails
 * if it doesn't cite the UI bible in its components", and "we need to figure out a way to intelligently know we're doing
 * this kind of work so we don't keep reinventing the wheel".
 *
 *   node scripts/ui-bible.mjs            check this branch: exit 1 when a new interface file cites no rule
 *   node scripts/ui-bible.mjs --brief    print the rules and the shared pieces to build with
 *   node scripts/ui-bible.mjs --hook     Claude Code hook (stdin JSON): say the rules when his words or a file just
 *                                        written show interface work. Once per session for words and once per file.
 *
 * Nobody has to label the work. The files are read: a page, component or stylesheet that makes or styles a control is an
 * interface. A file cites with `@ui-bible <record id>` in a comment, an id from src/lib/ui/ui-bible.json, and has to use
 * a shared piece too (a `ub-` class, a `--ui-` token or card-tokens), so a pasted comment alone does not pass.
 *
 * Fails: a new interface file, or an older one that gains a control. An older uncited file that was only touched is named
 * and does not fail. The check proves a rule was cited and shared pieces are used. Whether it looks right is a look.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const BIBLE = JSON.parse(readFileSync(join(ROOT, 'src/lib/ui/ui-bible.json'), 'utf8'))
const IDS = new Set([...BIBLE.rules, ...BIBLE.avoid].map(r => r.id))

export const isInterfaceWork = text => new RegExp(BIBLE.words, 'i').test(text)

const PLACE = /^(public|content)\/.+\.(html|css|js|mjs)$|^src\/(app|components)\/.+\.(tsx|css)$/
// Wendell's own tools, vendored code and tests are not game interfaces.
const SKIP = /(^|\/)(admin|board|vendor|node_modules|__tests__)\/|\.(test|min)\.|^public\/ui\/tokens\.css$/
const TAGS = '(?:button|dialog|input|select|textarea)'
const MAKES = new RegExp(`<${TAGS}\\b|<Button\\b|createElement\\(\\s*['"\`]${TAGS}['"\`]|role=["'](?:button|dialog|menu|menuitem|slider)["']`, 'g')
const STYLES = new RegExp(`(?:^|[\\s,}>])(?:${TAGS}|\\.[\\w-]*(?:btn|button|panel|dialog|hud|card)[\\w-]*)(?=[\\s.,:#\\[{>])[^{};]*\\{`, 'gm')

/** How many controls a file makes or styles; 0 means it is not an interface. */
export function controls(path, text) {
  if (!PLACE.test(path) || SKIP.test(path)) return 0
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, ' ')
  return (path.endsWith('.css') ? bare.match(STYLES) : bare.match(MAKES))?.length ?? 0
}

/** What is wrong with a file's citation, or null. */
export function citationFault(text) {
  const cited = [...text.matchAll(/@ui-bible\s+([a-z0-9-]+)/g)].map(m => m[1])
  if (!cited.length) return 'cites no UI Bible rule'
  const unknown = cited.filter(id => !IDS.has(id))
  if (unknown.length) return `cites ${unknown.join(', ')}, which is not in src/lib/ui/ui-bible.json`
  if (!/\bub-[a-z]|--ui-[a-z]|card-tokens/.test(text)) return 'cites a rule but uses no shared piece (a ub- class, a --ui- token or card-tokens)'
  return null
}

const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64e6 })
const tryGit = (cwd, ...a) => { try { return git(cwd, ...a) } catch { return '' } }

/** Interface files changed since `base`, each with its fault and whether it fails or is older debt. */
export function findings(cwd, base) {
  const list = s => s.split('\n').filter(Boolean)
  const paths = new Set([...list(tryGit(cwd, 'diff', '--name-only', '--diff-filter=d', base)), ...list(tryGit(cwd, 'ls-files', '--others', '--exclude-standard'))])
  const out = []
  for (const path of paths) {
    if (!PLACE.test(path) || !existsSync(join(cwd, path))) continue
    const text = readFileSync(join(cwd, path), 'utf8')
    const now = controls(path, text)
    if (!now) continue
    const fault = citationFault(text)
    if (fault) out.push({ path, fault, fails: now > controls(path, tryGit(cwd, 'show', `${base}:${path}`)) })
  }
  return out
}

export function brief() {
  return ['This is interface work, so it follows the UI Bible and cites it. Wendell, 2026-12-25: "Every game interface fails if it doesn\'t cite the UI bible in its components".',
    'Start from the shared pieces: link /ui/tokens.css and /ui/bible.css (ub-panel, ub-card, ub-button, ub-title, ub-rule). Add a missing piece there, not in your page.',
    ...BIBLE.rules.map(r => `- ${r.id}: ${r.rule} (${r.use})`),
    ...BIBLE.avoid.map(r => `- avoid, ${r.id}: ${r.rule}`),
    'Cite in each file that makes or styles a control: a comment with @ui-bible and the record id. Check with: node scripts/ui-bible.mjs'].join('\n')
}

function hook() {
  const h = JSON.parse(readFileSync(0, 'utf8'))
  const dir = join(process.env.UI_BIBLE_STATE || join(homedir(), '.claude', 'ui-bible')), file = join(dir, `${String(h.session_id || 'none').replace(/[^\w-]/g, '')}.json`)
  const told = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  const say = (keys, text) => {
    mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify([...told, ...keys]))
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: h.hook_event_name, additionalContext: text } }))
  }
  if (h.hook_event_name === 'UserPromptSubmit') {
    if (isInterfaceWork(h.prompt || '') && !told.includes('words')) say(['words'], brief())
    return
  }
  const input = h.tool_input || {}
  // A shell command may write into another worktree than the one it was started from, so a path it names counts too.
  const near = input.file_path ? dirname(input.file_path) : null
  const named = near ? [near] : [h.cwd, ...String(input.command || '').match(/\/[\w./-]+/g) || []].slice(0, 12)
  const tops = new Set(named.filter(p => p && existsSync(p)).map(p => tryGit(p, 'rev-parse', '--show-toplevel').trim()).filter(t => t && existsSync(join(t, 'src/lib/ui/ui-bible.json'))))
  for (const top of tops) {
    const fresh = findings(top, 'HEAD').filter(f => f.fails && !told.includes(join(top, f.path)))
    if (!fresh.length) continue
    say(fresh.map(f => join(top, f.path)), `${fresh.map(f => `${f.path} ${f.fault}.`).join('\n')}\n${told.length ? 'The rules: node scripts/ui-bible.mjs --brief' : brief()}`)
    return
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--hook')) { try { hook() } catch { /* a hook never breaks a turn */ } }
  else if (process.argv.includes('--brief')) console.log(brief())
  else {
    const cwd = process.cwd(), base = tryGit(cwd, 'merge-base', 'HEAD', 'origin/main').trim()
    if (!base) { console.log('ui-bible: origin/main is not fetched, so there is no branch to compare'); process.exit(2) }
    const all = findings(cwd, base), bad = all.filter(f => f.fails)
    for (const f of all.filter(f => !f.fails)) console.log(`older file, not failed: ${f.path} ${f.fault}`)
    for (const f of bad) console.log(`FAIL ${f.path} ${f.fault}`)
    console.log(bad.length ? `\n${brief()}` : 'ui-bible: every new interface file cites the UI Bible.')
    process.exit(bad.length ? 1 : 0)
  }
}
