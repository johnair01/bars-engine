#!/usr/bin/env node
/**
 * foundry/browser-verify@1 — an isolated, bounded browser verification of one commit.
 *
 *   node tools/foundry/ops/browser_verify.mjs --manifest tools/foundry/ops/manifests/first-spark-1174.json
 *   ... --base http://127.0.0.1:3217 --out .local-dev/foundry/first-spark-1174 [--publish] [--json]
 *   ... --allow-dirty --hosted --budget 600
 *
 * What it does, in order. Reads the registry (tools/foundry/ops/registry.json), validates the manifest
 * (lib/manifest.mjs), refuses before a browser opens if anything about the run is not what the manifest said — the
 * wrong commit, a dirty tree, a remote database, a base URL that is not loopback, an unreachable base — then drives one
 * Chromium through the journeys, one context per journey with its account's cookie, names every assertion, fingerprints
 * every still, and writes a receipt (lib/receipt.mjs).
 *
 * Why it is safe to pick up from a queue: a manifest cannot name a command, evaluate code, or reach a host the registry
 * does not allow. The step kinds are a closed set and an unknown one is refused. Nothing here writes production, calls a
 * model or merges anything.
 *
 * Exit: 0 pass, 1 an assertion failed, 2 refused or an invalid manifest, 3 the budget ran out, 4 a capability is missing.
 *
 * Spec: .specify/specs/foundry-bridge-003/. The font/WebGL screenshot timeout this operation exists partly to stop is
 * written up in that kit's research.md: no step waits on the page's load event, and fonts and webgl are assertions.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { validateManifest, assertionName, VIEWPORTS, LIMITS } from './lib/manifest.mjs'
import { buildReceipt, sealReceipt, sha256Hex } from './lib/receipt.mjs'
import { localSessionCookieValue } from '../../../scripts/local/session-cookie.mjs'

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const OPS = path.join(ROOT, 'tools', 'foundry', 'ops')
const REGISTRY_FILE = path.join(OPS, 'registry.json')
const OPERATION = 'browser-verify'
const REGISTRY_ID = 'foundry/browser-verify@1'

const argv = process.argv.slice(2)
const flag = name => argv.includes(`--${name}`)
const value = name => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined
}

const lines = []
const log = message => {
  lines.push(String(message))
  console.log(String(message))
}
const firstLine = error => {
  const text = typeof error === 'string' ? error : (error?.message ?? String(error))
  return String(text).split('\n')[0].slice(0, 300)
}

/* ── the registry: which operation, with which limits ─────────────────────────────────────────────────────────────── */

let registry
try {
  registry = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf8'))
} catch (e) {
  console.error(`the registry at tools/foundry/ops/registry.json does not read (${firstLine(e)})`)
  process.exit(2)
}
const operation = registry?.operations?.[OPERATION]
if (!operation || operation.id !== REGISTRY_ID) {
  console.error(`the registry does not name ${REGISTRY_ID}`)
  process.exit(2)
}

const startedAt = new Date().toISOString()
const startedMs = Date.now()

function readDevUrl() {
  try {
    return fs.readFileSync(path.join(ROOT, '.local-dev', 'url'), 'utf8').trim() || null
  } catch {
    return null
  }
}

const git = (...gitArgs) => {
  try {
    return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8', timeout: 5000 }).trim()
  } catch (e) {
    return `!${firstLine(e.stderr || e.message)}`
  }
}

const hostOf = url => {
  try {
    return (new URL(url).hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}
const isLoopback = host =>
  host === 'localhost' || host === '127.0.0.1' || host === '::1' || (host ?? '').endsWith('.localhost')

const out = path.resolve(value('out') ?? path.join(ROOT, '.local-dev', 'foundry', 'run'))
const shotsDir = path.join(out, 'shots')
const budgetSeconds = Number(value('budget') ?? LIMITS.budgetSeconds)
const deadline = startedMs + budgetSeconds * 1000

function writeReceipt(receipt) {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'receipt.json'), `${JSON.stringify(receipt, null, 1)}\n`)
  fs.writeFileSync(path.join(out, 'log.txt'), `${lines.join('\n')}\n`)
}

function emit(receipt, code) {
  writeReceipt(receipt)
  if (flag('json')) console.log(JSON.stringify(receipt))
  else {
    log(`\nverdict ${receipt.verdict}: ${receipt.counts.passed}/${receipt.counts.expected} assertions passed, ${receipt.counts.failed} failed, ${receipt.counts.skipped} skipped, in ${receipt.seconds}s`)
    log(`receipt ${path.relative(ROOT, path.join(out, 'receipt.json'))}  outputSha256 ${receipt.outputSha256}`)
  }
  process.exit(code)
}

function receiptFor({ commit, branch, dirty, manifest, isolation, exitCode, assertions = [], evidence = [], diagnostics = [], extra = {} }) {
  return buildReceipt({
    registry: REGISTRY_ID,
    ticketId: manifest?.ticketId ?? null,
    commit,
    branch,
    dirty,
    manifest,
    isolation,
    startedAt,
    finishedAt: new Date().toISOString(),
    seconds: Number(((Date.now() - startedMs) / 1000).toFixed(1)),
    exitCode,
    assertions,
    evidence,
    diagnostics,
    extra,
  })
}

/* ── the manifest: read, validate, and say everything wrong with it at once ───────────────────────────────────────── */

const manifestArg = value('manifest')
if (!manifestArg) {
  console.error('usage: --manifest tools/foundry/ops/manifests/<name>.json [--base URL] [--out DIR] [--publish] [--json]')
  process.exit(2)
}
const manifestFile = path.resolve(manifestArg)
let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
} catch (e) {
  console.error(`${manifestArg} does not read as JSON (${firstLine(e)})`)
  process.exit(2)
}
const manifestSha256 = sha256Hex(fs.readFileSync(manifestFile))
const manifestNote = {
  path: path.relative(ROOT, manifestFile),
  sha256: manifestSha256,
  // The receipt takes its ticket from this note, and /api/board/receipts refuses an empty one, so the
  // note carries the manifest's own ticket and id. Without them the merge-gate receipt answered 400
  // with "ticketId must be 1 to 60 characters" on every run (Q03.1, 2026-12-12).
  id: manifest.id ?? null,
  ticketId: manifest.ticketId ?? null,
  journeys: (manifest.journeys ?? []).length,
}

const checked = validateManifest(manifest)
if (!checked.ok) {
  console.error(`the manifest does not validate:\n  - ${checked.problems.join('\n  - ')}`)
  process.exit(2)
}

/* ── the commit is the subject of the receipt, so it must be the commit that is checked out ──────────────────────── */

const brokerCommit = process.env.BARS_BROKER_SOURCE_COMMIT
const checkoutHead = git('rev-parse', 'HEAD')
const head = brokerCommit && /^[a-f0-9]{40}$/.test(brokerCommit) ? brokerCommit : checkoutHead
const branchRaw = git('rev-parse', '--abbrev-ref', 'HEAD')
const branch = branchRaw.startsWith('!') ? null : branchRaw
const dirty = brokerCommit && checkoutHead.startsWith('!') ? null : git('status', '--porcelain', '--untracked-files=no') !== ''

/* ── isolation: the local database rule and the loopback base URL ─────────────────────────────────────────────────── */

const databaseUrl = process.env.DATABASE_URL ?? ''
const databaseLocal = databaseUrl === '' ? null : isLoopback(hostOf(databaseUrl))
const base = (value('base') ?? process.env.BARS_LOCAL_URL ?? readDevUrl() ?? '').replace(/\/$/, '') || null
const baseHost = base ? hostOf(base) : null
const hosted = flag('hosted')
const allowedHosts = [...(operation.hosts?.default ?? []), ...(hosted ? operation.hosts?.hosted ?? [] : [])]

const isolation = {
  database: databaseLocal === null ? 'not set' : databaseLocal ? 'local' : 'remote',
  base,
  hosted,
  chromium: operation.chromium?.args ?? [],
  sourceBinding: brokerCommit ? 'broker-verified-tree' : 'git-checkout',
}

/* ── refusals: every reason at once, and a receipt that says which rule stopped it ────────────────────────────────── */

const refusals = []
if (brokerCommit && (!/^[a-f0-9]{40}$/.test(brokerCommit) || (!checkoutHead.startsWith('!') && checkoutHead !== brokerCommit))) refusals.push('invalid broker source binding')
if (head.startsWith('!')) refusals.push(`this is not a git checkout (${head.slice(1)})`)
else if (head !== manifest.commit) refusals.push(`HEAD is ${head.slice(0, 12)}, the manifest names ${manifest.commit.slice(0, 12)}; check out the commit it verifies, or move the manifest to the new head`)
if (dirty && !flag('allow-dirty')) refusals.push('the tree has uncommitted changes and a receipt names a commit; commit them, or pass --allow-dirty for a deliberate pre-commit run')
if (databaseLocal === false) refusals.push(`DATABASE_URL points at ${hostOf(databaseUrl)}, which is not a local database (scripts/local/dev.sh provides one)`)
if (!base) refusals.push('no base URL: start the app with scripts/local/dev.sh dev so .local-dev/url is written, or pass --base')
else if (!allowedHosts.includes(baseHost ?? '')) refusals.push(`the base URL is ${baseHost}, which is not an allowed host (${allowedHosts.join(', ')})`)
if (baseHost && (manifest.hosts ?? []).includes(baseHost) && !hosted) refusals.push(`the manifest names ${baseHost}, which needs --hosted`)

if (refusals.length) {
  log('refused before a browser opened:')
  for (const refusal of refusals) log(`  - ${refusal}`)
  emit(receiptFor({
    commit: head.startsWith('!') ? manifest.commit : head,
    branch,
    dirty,
    manifest: manifestNote,
    isolation,
    exitCode: 2,
    diagnostics: refusals.map(detail => ({ assertion: null, kind: 'refusal', detail })),
    extra: { id: manifest.id, verdict: 'refused', refusals },
  }), 2)
}

/* ── playwright, from wherever this machine keeps it (the same three places look-check.mjs looks) ─────────────────── */

const require = createRequire(import.meta.url)
let chromium
for (const from of [
  () => require('playwright'),
  () => createRequire('/')('playwright'),
  () => require(path.join(process.env.HOME || '/', 'pw', 'node_modules', 'playwright')),
]) {
  try { ({ chromium } = from()); break } catch {}
}

function capabilityLoss(detail) {
  log(`capability missing: ${detail}`)
  emit(receiptFor({
    commit: head, branch, dirty, manifest: manifestNote, isolation, exitCode: 4,
    diagnostics: [{ assertion: null, kind: 'capability', detail }],
    extra: { id: manifest.id, verdict: 'error' },
  }), 4)
}

if (!chromium) capabilityLoss('Playwright is not installed here; npm i -D playwright && npx playwright install chromium installs it')

try {
  const probe = await fetch(base, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000) })
  log(`base ${base} answers ${probe.status}`)
} catch (e) {
  capabilityLoss(`the base URL ${base} does not answer (${firstLine(e)}); start the app with scripts/local/dev.sh dev`)
}

/* ── the run ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

fs.mkdirSync(shotsDir, { recursive: true })

const assertions = []
const evidence = []
const diagnostics = []
const withinBudget = () => Date.now() < deadline

const shotName = (step, index) => String(step.label ?? step.name ?? `step-${index + 1}`).replace(/[^A-Za-z0-9._-]+/g, '-')

const shotRecord = ({ file, journey, viewport, page }) => {
  const bytes = fs.readFileSync(file)
  return {
    journey: journey.name,
    viewport,
    account: journey.account,
    page: page ?? null,
    shot: path.relative(out, file),
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}

let truncated = false
let browser

try {
  browser = await chromium.launch({ args: operation.chromium?.args ?? [] })
  log(`chromium ${browser.version()} launched with ${(operation.chromium?.args ?? []).join(' ')}`)

  for (const journey of manifest.journeys) {
    if (!withinBudget()) {
      truncated = true
      for (const [index, step] of journey.steps.entries()) {
        assertions.push({
          name: assertionName(journey.name, index, step), journey: journey.name, viewport: journey.viewport,
          kind: step.kind, status: 'skip', ms: 0, detail: 'the budget ran out before this journey',
        })
      }
      diagnostics.push({ assertion: null, kind: 'budget', detail: `the ${budgetSeconds}s budget ran out before ${journey.name}` })
      continue
    }

    const account = manifest.accounts[journey.account]
    let context
    try {
      // Playwright takes the size as `viewport: {width, height}`. Spreading the registry's flat entry put
      // width and height at the top level, where they are ignored: every run drew at the default 1280x720,
      // so every still labelled mobile was a desktop frame (Q03.1, found by measuring the PNGs).
      const v = VIEWPORTS[journey.viewport]
      context = await browser.newContext({
        viewport: { width: v.width, height: v.height },
        deviceScaleFactor: v.deviceScaleFactor,
        isMobile: v.isMobile,
        hasTouch: v.hasTouch,
      })
      const origin = new URL(base)
      await context.addCookies([{
        name: 'bars_player_id',
        value: localSessionCookieValue(account.playerId, base),
        domain: origin.hostname,
        path: '/',
        sameSite: 'Lax',
      }])
    } catch (e) {
      const detail = `no browser context for ${journey.name}: ${firstLine(e)}`
      for (const [index, step] of journey.steps.entries()) {
        assertions.push({
          name: assertionName(journey.name, index, step), journey: journey.name, viewport: journey.viewport,
          kind: step.kind, status: 'skip', ms: 0, detail,
        })
      }
      diagnostics.push({ assertion: null, kind: 'context', detail })
      continue
    }

    const page = await context.newPage()
    const pageErrors = []
    const consoleErrors = []
    page.on('pageerror', e => pageErrors.push(firstLine(e)))
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })

    let lastPath = null
    let pageBroken = false

    for (const [index, step] of journey.steps.entries()) {
      const name = assertionName(journey.name, index, step)
      if (!withinBudget()) {
        assertions.push({ name, journey: journey.name, viewport: journey.viewport, kind: step.kind, status: 'skip', ms: 0, detail: 'the budget ran out before this step' })
        diagnostics.push({ assertion: name, kind: 'budget', detail: `the ${budgetSeconds}s budget ran out before this step` })
        truncated = true
        continue
      }
      if (pageBroken) {
        assertions.push({ name, journey: journey.name, viewport: journey.viewport, kind: step.kind, status: 'skip', ms: 0, detail: 'the page closed before this step' })
        continue
      }

      const timeout = step.timeout ?? (step.kind === 'goto' ? LIMITS.gotoTimeoutMs : LIMITS.fontTimeoutMs)
      const began = Date.now()
      try {
        const detail = await runStep({ page, step, timeout, base, shotsDir, index, errors: { pageErrors, consoleErrors } })
        const ms = Date.now() - began
        assertions.push({ name, journey: journey.name, viewport: journey.viewport, kind: step.kind, status: 'pass', ms, detail })
        log(`  pass  ${name} (${ms}ms)${detail ? `  ${detail}` : ''}`)
        if (step.kind === 'goto') lastPath = step.path
        if (step.kind === 'shot') {
          const file = path.join(shotsDir, `${shotName(step, index)}.png`)
          evidence.push(shotRecord({ file, journey, viewport: journey.viewport, page: lastPath }))
        }
      } catch (e) {
        const ms = Date.now() - began
        const detail = firstLine(e)
        assertions.push({ name, journey: journey.name, viewport: journey.viewport, kind: step.kind, status: 'fail', ms, detail })
        diagnostics.push({ assertion: name, kind: step.kind, detail, selector: step.selector ?? step.path ?? null, timeout })
        log(`  FAIL  ${name} (${ms}ms)  ${detail}`)
        if (/has been closed|Target closed|crashed/i.test(detail)) pageBroken = true
      }
    }

    /* One still per journey, whatever the assertions did, so a failed run still shows what the browser saw. */
    if (journey.evidence !== false && !pageBroken && withinBudget()) {
      try {
        const file = path.join(shotsDir, `${journey.name}.png`)
        await page.screenshot({ path: file, timeout: 15000 })
        evidence.push(shotRecord({ file, journey, viewport: journey.viewport, page: lastPath }))
        log(`  still ${path.relative(out, file)}`)
      } catch (e) {
        diagnostics.push({ assertion: null, kind: 'evidence', detail: `${journey.name}: no still (${firstLine(e)})` })
      }
    }

    await context.close().catch(() => {})
  }
} catch (e) {
  const detail = firstLine(e)
  diagnostics.push({ assertion: null, kind: 'browser', detail })
  log(`the run stopped: ${detail}`)
} finally {
  if (browser) await browser.close().catch(() => {})
}

const code = assertions.some(a => a.status === 'fail') ? 1 : truncated ? 3 : 0
const receipt = receiptFor({
  commit: head,
  branch,
  dirty,
  manifest: { ...manifestNote, inherits: manifest.inherits ?? null },
  isolation,
  exitCode: code,
  assertions,
  evidence,
  diagnostics,
  extra: {
    id: manifest.id,
    title: manifest.title ?? null,
    base,
    budgetSeconds,
    truncated,
    ...(truncated ? { verdict: 'fail' } : {}),
  },
})

if (flag('publish')) {
  try {
    const { publish } = await import('./publish.mjs')
    const result = await publish({ receipt, out, registry: operation, log })
    receipt.published = result.published
  } catch (e) {
    receipt.published = { ok: false, why: firstLine(e) }
    log(`published nothing: ${firstLine(e)}`)
  }
  /* Publishing adds the store's own picture shas, so the receipt is sealed again over the whole of itself. */
  const { outputSha256: _previous, ...rest } = receipt
  Object.assign(receipt, sealReceipt(rest))
}

emit(receipt, code)

/** One step. Every kind is here and nowhere else; a manifest cannot reach past this switch. */
async function runStep({ page, step, timeout, base, shotsDir, index, errors }) {
  switch (step.kind) {
    case 'goto': {
      const url = new URL(step.path, base).toString()
      /* 'domcontentloaded', never 'load': a webfont or an unaccelerated canvas can hold load for minutes. */
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout })
      await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {})
      const status = response?.status() ?? 0
      if (step.expectStatus !== undefined && status !== step.expectStatus) {
        throw new Error(`the page answered ${status || 'no response'}, the manifest expects ${step.expectStatus}`)
      }
      if (status >= 400) throw new Error(`the page answered ${status}`)
      return `${status} ${url}`
    }

    case 'fonts': {
      /* Bounded in the page: a font that never arrives must delay a still by seconds, not by three minutes. */
      const began = Date.now()
      const loaded = await page
        .waitForFunction(() => document.fonts && document.fonts.status === 'loaded', null, { timeout })
        .then(() => true, () => false)
      const faces = await page.evaluate(() => (document.fonts ? document.fonts.size : 0)).catch(() => 0)
      if (!loaded) throw new Error(`document.fonts.status did not reach loaded within ${timeout}ms (${faces} font face(s) known)`)
      return `${faces} font face(s) loaded in ${Date.now() - began}ms`
    }

    case 'webgl': {
      /* Measurement, not criterion (Q03.1): the step always honoured `timeout` in the manifest but never waited. It
         read once, so a canvas that a cold start had not yet made failed at 12 ms, and a canvas with
         preserveDrawingBuffer=false read back transparent whenever the read fell outside the page's own frame. It now
         waits for the canvas, then samples across animation frames until one shows a drawn pixel or the timeout ends.
         The pass condition is unchanged: at least one sampled pixel is not transparent. */
      const deadline = Date.now() + timeout
      let result = { ok: false, why: 'the webgl step did not run' }
      for (;;) {
        result = await page
          .evaluate(async selector => {
            const canvas = selector ? document.querySelector(selector) : document.querySelector('canvas')
            if (!canvas) return { ok: false, retry: true, why: `no canvas${selector ? ` at ${selector}` : ''}` }
            if (canvas.width === 0 || canvas.height === 0) return { ok: false, retry: true, why: `the canvas is ${canvas.width}x${canvas.height}` }
            const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
            if (!gl) return { ok: false, why: 'no WebGL context on the canvas' }
            const debug = gl.getExtension('WEBGL_debug_renderer_info')
            const renderer = String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
            const probe = document.createElement('canvas')
            probe.width = 8
            probe.height = 8
            const ctx2d = probe.getContext('2d', { willReadFrequently: true })
            let painted = 0
            let readError = null
            for (let frame = 0; frame < 24 && painted === 0; frame++) {
              await new Promise(resolve => requestAnimationFrame(() => resolve()))
              try {
                const pixels = new Uint8Array(4 * 64)
                gl.readPixels(0, 0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
                for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) painted++
                if (painted === 0 && ctx2d) {
                  ctx2d.clearRect(0, 0, 8, 8)
                  ctx2d.drawImage(canvas, 0, 0, 8, 8)
                  const data = ctx2d.getImageData(0, 0, 8, 8).data
                  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) painted++
                }
              } catch (e) {
                readError = String(e.message).split('\n')[0]
              }
            }
            if (painted === 0 && readError) return { ok: false, retry: true, why: `the canvas could not be read back (${readError})` }
            if (painted === 0) return { ok: false, retry: true, why: 'every sampled pixel is transparent, so nothing was drawn' }
            return { ok: true, canvas: [canvas.width, canvas.height], renderer: renderer.slice(0, 120), painted }
          }, step.selector ?? null)
          .catch(e => ({ ok: false, retry: true, why: firstLine(e) }))
        if (result.ok || !result.retry || Date.now() >= deadline) break
        await page.waitForTimeout(500)
      }
      if (!result.ok) throw new Error(result.why)
      return `${result.canvas[0]}x${result.canvas[1]} ${result.renderer} (${result.painted}/64 sampled pixels drawn)`
    }

    case 'selector': {
      const state = step.state ?? 'visible'
      await page.locator(step.selector).first().waitFor({ state, timeout })
      return `${step.selector} is ${state}`
    }

    case 'text': {
      /* Measurement (Q03.1): `timeout` is now a wait, not a single read. The condition is unchanged; a page that is
         still booting gets until the timeout to satisfy it, and the last reading is what a failure reports. */
      const deadline = Date.now() + timeout
      let failure = null
      let flat = ''
      for (;;) {
        const text = await page.locator(step.selector).first().innerText({ timeout: Math.max(1000, deadline - Date.now()) })
        flat = text.replace(/\s+/g, ' ').trim()
        failure = null
        if (step.contains !== undefined && !flat.includes(step.contains)) failure = `${step.selector} does not contain "${step.contains}"; it reads "${flat.slice(0, 120)}"`
        else if (step.excludes !== undefined && flat.includes(step.excludes)) failure = `${step.selector} contains "${step.excludes}", which the manifest forbids; it reads "${flat.slice(0, 120)}"`
        else if (step.equals !== undefined && flat !== step.equals) failure = `${step.selector} reads "${flat.slice(0, 120)}", not "${step.equals}"`
        else if (step.matches !== undefined && !new RegExp(step.matches).test(flat)) failure = `${step.selector} reads "${flat.slice(0, 120)}", which does not match ${step.matches}`
        if (!failure || Date.now() >= deadline) break
        await page.waitForTimeout(500)
      }
      if (failure) throw new Error(failure)
      return `${step.selector} reads "${flat.slice(0, 60)}"`
    }

    case 'count': {
      const count = await page.locator(step.selector).count()
      if (step.equals !== undefined && count !== step.equals) throw new Error(`${step.selector} matched ${count}, the manifest expects ${step.equals}`)
      if (step.min !== undefined && count < step.min) throw new Error(`${step.selector} matched ${count}, the manifest wants at least ${step.min}`)
      if (step.max !== undefined && count > step.max) throw new Error(`${step.selector} matched ${count}, the manifest wants at most ${step.max}`)
      return `${step.selector} matched ${count}`
    }

    case 'click': {
      await page.locator(step.selector).first().click({ timeout })
      return `${step.selector} clicked`
    }

    case 'fill': {
      await page.locator(step.selector).first().fill(step.value, { timeout })
      return `${step.selector} filled`
    }

    case 'press': {
      await page.locator(step.selector).first().press(step.key, { timeout })
      return `${step.selector} pressed ${step.key}`
    }

    case 'url': {
      const url = page.url()
      if (!new RegExp(step.matches).test(url)) throw new Error(`the page is at ${url}, which does not match ${step.matches}`)
      return url
    }

    case 'reload': {
      await page.reload({ waitUntil: 'domcontentloaded', timeout })
      await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {})
      return 'reloaded'
    }

    case 'wait': {
      await page.waitForTimeout(step.ms)
      return `waited ${step.ms}ms`
    }

    case 'noPageErrors': {
      const seen = errors.pageErrors.splice(0)
      if (seen.length) throw new Error(`${seen.length} page error(s): ${seen.slice(0, 3).join(' | ')}`)
      return 'none'
    }

    case 'noConsoleErrors': {
      const ignore = (step.ignore ?? []).map(pattern => new RegExp(pattern))
      const seen = errors.consoleErrors.splice(0).filter(text => !ignore.some(rx => rx.test(text)))
      if (seen.length) throw new Error(`${seen.length} console error(s): ${seen.slice(0, 3).join(' | ')}`)
      return 'none'
    }

    case 'noHorizontalScroll': {
      const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth }))
      if (overflow.scroll > overflow.view + 1) throw new Error(`the page is ${overflow.scroll}px wide in a ${overflow.view}px viewport, so it scrolls sideways`)
      return `${overflow.scroll}px in ${overflow.view}px`
    }

    case 'shot': {
      const file = path.join(shotsDir, `${shotName(step, index)}.png`)
      await page.screenshot({ path: file, timeout: 15000 })
      return `still ${path.basename(file)}`
    }

    default:
      throw new Error(`unknown step kind ${step.kind}`)
  }
}
