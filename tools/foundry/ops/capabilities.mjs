#!/usr/bin/env node
/**
 * Can this machine run foundry/browser-verify@1? One JSON answer, and the gate a runner reads before it claims work.
 *
 *   node tools/foundry/ops/capabilities.mjs
 *   ... --base http://127.0.0.1:3217 --with-fixtures --json
 *
 * Every check is a fact about this machine, not a promise: a browser is launched and closed, a WebGL context is asked
 * for and read back, a font is waited for with a bound, and both fixture accounts are resolved through the database when
 * --with-fixtures is given. Nothing here writes gameplay data, calls a model or opens the open web.
 *
 * Exit 0 when every required check passes; 4 with the missing list otherwise. A missing evidence token is reported and
 * does not fail the run: it means evidence cannot be published from here, which the caller must know but which does not
 * stop the browser.
 *
 * Spec: .specify/specs/foundry-bridge-003/, FR-014.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const REGISTRY_FILE = path.join(ROOT, 'tools', 'foundry', 'ops', 'registry.json')
const REGISTRY_ID = 'foundry/browser-verify@1'

const argv = process.argv.slice(2)
const flag = name => argv.includes(`--${name}`)
const value = name => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined
}

const firstLine = error => String((error?.message ?? String(error))).split('\n')[0].slice(0, 300)

const registry = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'))
const operation = registry.operations['browser-verify']
if (!operation || operation.id !== REGISTRY_ID) {
  console.error(`the registry does not name ${REGISTRY_ID}`)
  process.exit(2)
}

const base = (value('base') ?? process.env.BARS_LOCAL_URL ?? readDevUrl() ?? '').replace(/\/$/, '') || null
const checks = []
const check = (name, required, ok, detail) => checks.push({ name, required, ok: Boolean(ok), detail })

function readDevUrl() {
  try {
    return fs.readFileSync(path.join(ROOT, '.local-dev', 'url'), 'utf8').trim() || null
  } catch {
    return null
  }
}

const git = (...gitArgs) => {
  try {
    return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8' }).trim()
  } catch (e) {
    return `!${firstLine(e.stderr || e.message)}`
  }
}

/* node */
const [major] = process.versions.node.split('.').map(Number)
check('node', true, major >= 20, `node ${process.versions.node}`)

/* playwright */
const require = createRequire(import.meta.url)
let chromium
for (const from of [
  () => require('playwright'),
  () => createRequire('/')('playwright'),
  () => require(path.join(process.env.HOME || '/', 'pw', 'node_modules', 'playwright')),
]) {
  try {
    chromium = from().chromium
    if (chromium) break
  } catch {}
}
check('playwright', true, Boolean(chromium), chromium ? 'the playwright module resolves' : 'not installed; npm i -D playwright && npx playwright install chromium')

/* chromium, WebGL and fonts: three facts that need the browser itself */
let browser = null
if (chromium) {
  try {
    browser = await chromium.launch({ args: operation.chromium?.args ?? [] })
    check('chromium', true, true, `chromium ${browser.version()} with ${(operation.chromium?.args ?? []).join(' ')}`)
  } catch (e) {
    check('chromium', true, false, firstLine(e))
  }
}

if (browser) {
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
    await page.setContent('<body><canvas id="c" width="16" height="16"></canvas><p style="font:15px system-ui">probe</p></body>')
    const gl = await page.evaluate(() => {
      const canvas = document.getElementById('c')
      const context = canvas.getContext('webgl2') || canvas.getContext('webgl')
      if (!context) return { ok: false, why: 'no WebGL context' }
      const debug = context.getExtension('WEBGL_debug_renderer_info')
      return { ok: true, renderer: String(debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER)).slice(0, 120) }
    })
    check('webgl', true, gl.ok, gl.ok ? gl.renderer : gl.why)

    const began = Date.now()
    const fonts = await page
      .waitForFunction(() => document.fonts && document.fonts.status === 'loaded', null, { timeout: 10000 })
      .then(() => true, () => false)
    check('fonts', true, fonts, fonts ? `document.fonts reached loaded in ${Date.now() - began}ms` : 'document.fonts.status never reached loaded within 10s')
    await page.close()
  } catch (e) {
    check('webgl', true, false, firstLine(e))
    check('fonts', true, false, firstLine(e))
  } finally {
    await browser.close().catch(() => {})
  }
} else {
  check('webgl', true, false, 'no browser to ask')
  check('fonts', true, false, 'no browser to ask')
}

/* the database, by the same rule the operation refuses on (src/lib/local-db-guard.ts) */
const databaseUrl = process.env.DATABASE_URL ?? ''
const hostOf = url => {
  try {
    return (new URL(url.replace(/^prisma\+postgres(ql)?:/i, 'https:')).hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}
const host = databaseUrl ? hostOf(databaseUrl) : null
const localDatabase = host === 'localhost' || host === '127.0.0.1' || host === '::1' || (host ?? '').endsWith('.localhost')
check('database', true, databaseUrl ? localDatabase : false,
  databaseUrl ? `DATABASE_URL host ${host ?? 'unparseable'}` : 'DATABASE_URL is not set; scripts/local/dev.sh run -- sets a disposable local one')

/* the app under test */
check('base', true, Boolean(base), base ?? 'no base URL: scripts/local/dev.sh dev writes .local-dev/url, or pass --base')

/* the evidence door */
const token = process.env.COUNCIL_MENU_TOKEN ?? ''
check('evidence-token', false, Boolean(token),
  token ? 'COUNCIL_MENU_TOKEN is set, so stills and the receipt can be published' : 'no COUNCIL_MENU_TOKEN; a run can verify but cannot publish its evidence')

/* the two fixture accounts, only when asked: proving them needs the local database and Prisma */
if (flag('with-fixtures')) {
  try {
    const out = execFileSync('bash', ['scripts/local/dev.sh', 'run', '--', 'npx', 'tsx', 'scripts/local/foundry-fixtures.ts', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 180000,
    })
    const line = out.trim().split('\n').filter(l => l.trim().startsWith('{')).pop()
    const parsed = JSON.parse(line)
    check('fixture-accounts', true, parsed.ok === true, parsed.ok ? `${parsed.accounts.map(a => a.playerId).join(', ')} on ${parsed.database}` : (parsed.why ?? 'not resolved'))
  } catch (e) {
    check('fixture-accounts', true, false, firstLine(e))
  }
}

const required = checks.filter(c => c.required)
const missing = required.filter(c => !c.ok).map(c => `${c.name}: ${c.detail}`)
const answer = {
  operation: 'browser-verify',
  registry: REGISTRY_ID,
  commit: git('rev-parse', 'HEAD'),
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  node: process.versions.node,
  ok: missing.length === 0,
  checks,
  missing,
  checkedAt: new Date().toISOString(),
  modelTokens: 0,
}

console.log(JSON.stringify(answer, null, flag('json') ? 0 : 1))
process.exit(answer.ok ? 0 : 4)
