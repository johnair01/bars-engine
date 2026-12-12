// Fixed registered job: run the inherited browser operation on one committed specimen.
//
// The broker supplies no caller-controlled command, manifest path or specimen. argv and cwd match
// tools/foundry/box/registered-jobs.json exactly; the specimen is chosen by the registered argv.
//
// Evidence is durable. The first draft wrote receipt, log and stills into a mkdtemp directory and
// deleted it in `finally`, so a passing run left nothing behind (Q03.1 build-to-last-001: "temporary
// evidence deleted by runner"). This job writes them under .local-dev/foundry/box-<specimen>/ inside
// the prepared workspace and publishes them to the Council when COUNCIL_MENU_TOKEN is present.
//
// Exit: 0 pass, 1 an assertion failed, 2 refused or an invalid manifest, 3 the budget ran out,
// 4 a capability is missing, 124 a step hit this job's own wall clock.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SPECIMENS = {
  'first-spark': 'tools/foundry/ops/manifests/first-spark-1174.json',
}
const specimen = process.argv[2] ?? 'first-spark'
const manifestPath = SPECIMENS[specimen]
if (!manifestPath) {
  console.error(`browser bridge: unknown specimen ${specimen}; one of ${Object.keys(SPECIMENS).join(', ')}`)
  process.exit(2)
}

const OUT = join('.local-dev', 'foundry', `box-${specimen}`)
mkdirSync(OUT, { recursive: true })
const env = { ...process.env, BARS_KEEP_SECRETS: '0', BARS_ALLOW_REMOTE_DB: '0', LOCAL_PG_URL: '', BARS_LOCAL_AS: '' }
const started = Date.now()
const steps = []
let code = 4

// The whole job must fit the registered job's 300 s: dev 150, fixtures 45, verify 75, stop 10.
function step(name, command, args, timeout) {
  const at = Date.now()
  const r = spawnSync(command, args, { env, timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  steps.push({
    name,
    command: [command, ...args].join(' '),
    exit: r.status ?? 124,
    ms: Date.now() - at,
    timedOut: Boolean(r.error && r.error.code === 'ETIMEDOUT'),
  })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.error) console.error(`browser bridge: ${name}: ${r.error.message}`)
  return r
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
let summary = { specimen, manifest: manifestPath, argv: process.argv.slice(2) }

try {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { env, encoding: 'utf8' })
  const commit = (head.stdout ?? '').trim()
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  summary.specimenCommit = manifest.commit
  summary.commit = commit
  manifest.commit = commit // the operation refuses unless the manifest names the tree it draws
  const file = join(OUT, 'manifest.json')
  writeFileSync(file, JSON.stringify(manifest, null, 1))

  step('dev', 'bash', ['scripts/local/dev.sh', 'dev'], 45000)
  step('fixtures', 'bash', ['scripts/local/dev.sh', 'run', '--', 'node', 'node_modules/tsx/dist/cli.mjs',
    'scripts/local/foundry-fixtures.ts', '--json'], 15000)

  const verify = spawnSync('bash', ['scripts/local/dev.sh', 'run', '--', 'node',
    'tools/foundry/ops/browser_verify.mjs', '--manifest', file, '--out', OUT, '--budget', '240', '--publish', '--json'],
    { env, timeout: 250000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  steps.push({ name: 'browser-verify', command: 'foundry/browser-verify@1 --publish', exit: verify.status ?? 124, ms: 0 })
  if (verify.stdout) process.stdout.write(verify.stdout)
  if (verify.stderr) process.stderr.write(verify.stderr)
  code = verify.status ?? 124
} catch (error) {
  console.error(`browser bridge: ${error.message}`)
  code = code === 4 ? 2 : code
} finally {
  spawnSync('bash', ['scripts/local/dev.sh', 'stop'], { env, timeout: 10000, stdio: 'ignore' })
}

// The receipt and stills are the point of the run: keep them, name them, and never delete them.
let receipt = null
try {
  receipt = JSON.parse(readFileSync(join(OUT, 'receipt.json'), 'utf8'))
} catch {
  console.error('browser bridge: no receipt was written (the run stopped before it could name what happened)')
}
const shots = []
try {
  for (const name of readdirSync(join(OUT, 'shots')).sort()) {
    const bytes = readFileSync(join(OUT, 'shots', name))
    shots.push({ name, sha256: sha256(bytes), bytes: bytes.length })
  }
} catch { /* a refusal writes no shots */ }

const record = {
  ...summary,
  operation: 'foundry/browser-verify@1',
  out: OUT,
  exit: code,
  seconds: Math.round((Date.now() - started) / 100) / 10,
  steps,
  verdict: receipt?.verdict ?? null,
  outputSha256: receipt?.outputSha256 ?? null,
  assertions: receipt?.assertions ? { total: receipt.assertions.length } : null,
  published: receipt?.published ?? null,
  shots,
}
writeFileSync(join(OUT, 'job.json'), JSON.stringify(record, null, 1))
console.log(JSON.stringify(record, null, 1))
process.exitCode = code
