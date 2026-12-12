// Fixed registered job: exercise the existing browser operation on a committed specimen.
// The broker supplies no caller-controlled command or manifest path.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'bars-browser-'))
const env = { ...process.env, BARS_KEEP_SECRETS: '0', BARS_ALLOW_REMOTE_DB: '0', LOCAL_PG_URL: '', BARS_LOCAL_AS: '' }
let code = 4
function run(command, args, timeout, capture = false) {
  const result = spawnSync(command, args, { env, timeout, encoding: 'utf8', stdio: capture ? ['ignore','pipe','inherit'] : 'inherit' })
  if (result.error || result.status !== 0) throw new Error(command + ' failed: ' + (result.error?.message ?? result.status))
  return result.stdout?.trim()
}
try {
  const head = run('git', ['rev-parse','HEAD'], 5000, true)
  const manifest = JSON.parse(readFileSync('tools/foundry/ops/manifests/first-spark-1174.json','utf8'))
  manifest.commit = head
  const file = join(dir,'manifest.json')
  writeFileSync(file, JSON.stringify(manifest))
  run('bash',['scripts/local/dev.sh','dev'],120000)
  run('bash',['scripts/local/dev.sh','run','--','node','node_modules/tsx/dist/cli.mjs','scripts/local/foundry-fixtures.ts','--json'],30000)
  const result = spawnSync('bash',['scripts/local/dev.sh','run','--','node','tools/foundry/ops/browser_verify.mjs','--manifest',file,'--out',dir,'--budget','75','--json'],{env,timeout:90000,stdio:'inherit'})
  code = result.status ?? 4
  try { console.log(readFileSync(join(dir,'receipt.json'),'utf8')) } catch { console.error('No browser receipt produced'); code = 4 }
} catch (error) {
  console.error('Browser bridge:', error.message)
} finally {
  spawnSync('bash',['scripts/local/dev.sh','stop'],{env,timeout:10000,stdio:'inherit'})
  rmSync(dir,{recursive:true,force:true})
}
process.exitCode = code
