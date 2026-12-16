// Fixed registered job: run the inherited browser operation on one committed specimen.
//
// The broker supplies no caller-controlled command, manifest path or specimen. argv and cwd match
// tools/foundry/box/registered-jobs.json exactly; the specimen is chosen by the registered argv.
//
// Evidence is durable. The first draft wrote receipt, log and stills into a mkdtemp directory and
// deleted it in `finally`, so a passing run left nothing behind (Q03.1 build-to-last-001: "temporary
// evidence deleted by runner"). This job writes them under .local-dev/foundry/box-<specimen>/ inside
// the prepared workspace; publication is a separate trusted operation.
//
// Exit: 0 pass, 1 an assertion failed, 2 refused or an invalid manifest, 3 the budget ran out,
// 4 a capability is missing, 124 a step hit this job's own wall clock.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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

const started = Date.now()
const root = join('.local-dev', 'foundry', `box-${specimen}`)
mkdirSync(root, { recursive: true })
const OUT = mkdtempSync(join(root, 'attempt-'))
const env = { ...process.env, BARS_KEEP_SECRETS: '0', BARS_ALLOW_REMOTE_DB: '0', LOCAL_PG_URL: '', BARS_LOCAL_AS: '' }
const steps = []
let code = 4

// Leave 20 seconds for cleanup and receipt custody inside the broker's 300-second limit.
const deadline = started + 280000
const remaining = () => Math.max(0, deadline - Date.now())
function step(name, command, args, timeout) {
  const at = Date.now()
  const available = Math.min(timeout, remaining())
  if (available <= 0) throw Error('execution budget exhausted before '+name)
  const r = spawnSync(command, args, { env, timeout: available, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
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
  if (r.status !== 0) { code = r.status ?? 124; throw Error(name+' failed: '+code) }
  return r
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
let summary = { specimen, manifest: manifestPath, argv: process.argv.slice(2) }

try {
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { env, encoding: 'utf8', timeout: Math.min(5000, remaining()) })
  const brokerCommit = env.BARS_BROKER_SOURCE_COMMIT
  const commit = brokerCommit ?? (head.stdout ?? '').trim()
  if (!/^[a-f0-9]{40}$/.test(commit) || (!brokerCommit && head.status !== 0)) throw Error('cannot bind exact source revision')
  if (brokerCommit && head.status === 0 && head.stdout.trim() !== brokerCommit) throw Error('broker and checkout disagree')
  summary.sourceBinding = brokerCommit ? 'broker-verified-tree' : 'git-checkout'
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  summary.specimenCommit = manifest.commit
  summary.commit = commit
  manifest.commit = commit // the operation refuses unless the manifest names the tree it draws
  const file = join(OUT, 'manifest.json')
  writeFileSync(file, JSON.stringify(manifest, null, 1))

  step('dev', 'bash', ['scripts/local/dev.sh', 'dev'], 45000)
  step('fixtures', 'bash', ['scripts/local/dev.sh', 'run', '--', 'node', 'node_modules/tsx/dist/cli.mjs',
    'scripts/local/foundry-fixtures.ts', '--json'], 15000)

  const budget = Math.floor((remaining() - 5000) / 1000)
  if (budget < 1) { code = 3; throw Error('no browser budget remains') }
  // Network-isolated worker: custody is local; trusted publisher runs outside the worker.
  summary.publication = 'pending-external-publisher'
  step('browser-verify', 'bash', ['scripts/local/dev.sh', 'run', '--', 'node',
    'tools/foundry/ops/browser_verify.mjs', '--manifest', file, '--out', OUT, '--budget', String(Math.min(210,budget)), '--json'], Math.min(215000, remaining()))
  code = 0
} catch (error) {
  console.error(`browser bridge: ${error.message}`)
  code = code === 4 ? 2 : code
} finally {
  const cleanup = spawnSync('bash', ['scripts/local/dev.sh', 'stop'], { env, timeout: 10000, stdio: 'ignore' })
  steps.push({name:'cleanup',exit:cleanup.status ?? 124})
  if (cleanup.status !== 0 && code === 0) code = 4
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

if (code === 0 && (!receipt || receipt.verdict !== 'pass')) code = 4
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
// The broker captures a bounded stdout tail. Emit a compact, explicitly scoped custody record last.
const compact = { operation: record.operation, commit: record.commit ?? null, exit: record.exit,
  verdict: record.verdict, outputSha256: record.outputSha256, assertions: record.assertions,
  publication: record.publication ?? null, shotCount: shots.length,
  jobSha256: sha256(readFileSync(join(OUT, 'job.json'))) }
console.log('BARS_BROWSER_RESULT '+JSON.stringify(compact))
process.exitCode = code
