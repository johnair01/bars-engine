/**
 * Blockbench bridge demo, tied to GLB exports already in bars-engine.
 *
 *   npx tsx scripts/blockbench/demo.ts                         # inspect existing game GLBs
 *   npx tsx scripts/blockbench/demo.ts --bbmodel a.bbmodel --glb a.glb
 *   npx tsx scripts/blockbench/demo.ts --bbmodel a.bbmodel --glb a.glb --json
 *
 * --strict exits 1 when any finding is present. Errors always exit 1.
 */
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { checkBlockbenchExport, type BlockbenchCheck } from '../../src/lib/blockbench/inspect'

const EXISTING = [
  { label: 'tea-drink rig (female)', path: 'public/between/m/cult/tea-drink-f.glb' },
  { label: 'average-dusk body', path: 'public/between/m/dusk/average-dusk.glb' },
]

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const opt = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined
}

function printCheck(entry: { label: string; path: string }, check: BlockbenchCheck) {
  const g = check.glb
  console.log(`- ${entry.path} (${entry.label})`)
  if (!g) {
    console.log(`  not a readable GLB: ${check.findings.map((f) => f.message).join(' ')}`)
    return
  }
  console.log(`  meshes ${g.meshes}, primitives ${g.primitives} (UV ${g.primitivesWithUv}/${g.primitives}), nodes ${g.nodes.count} (${g.nodes.withTransform} with pivots)`)
  console.log(`  clips (${g.clipNames.length}): ${g.clipNames.join(', ') || 'none'}`)
  const findings = check.findings.map((f) => `${f.severity} ${f.code}: ${f.message}`).join(' | ')
  console.log(`  findings: ${findings || 'none'}`)
}

function main() {
  const root = process.cwd()
  const bbPath = opt('--bbmodel')
  const glbPath = opt('--glb')
  let failed = false

  if (bbPath || glbPath) {
    if (!bbPath || !glbPath) {
      console.error('Give both --bbmodel <file> and --glb <file>.')
      process.exit(2)
    }
    const bbText = readFileSync(resolve(root, bbPath), 'utf8')
    const glb = new Uint8Array(readFileSync(resolve(root, glbPath)))
    const check = checkBlockbenchExport({ bbmodel: bbText, glb })
    if (flag('--json')) {
      console.log(JSON.stringify(check, null, 2))
    } else {
      printCheck({ label: 'pair', path: relative(root, resolve(root, glbPath)) }, check)
      if (check.bbmodel) console.log(`  source: ${check.bbmodel.formatVersion ?? '?'} ${check.bbmodel.modelFormat ?? ''}, cubes ${check.bbmodel.cubes}, groups ${check.bbmodel.groups}, source clips ${check.bbmodel.clipNames.join(', ') || 'none'}`)
      if (check.ok) {
        console.log('\nPair passes the registration checks. The MCP tool call after put_live_files is:')
        console.log(JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'tools/call',
          params: {
            name: 'foundry_file_blockbench_register',
            arguments: {
              id: opt('--id') ?? 'model', label: opt('--id') ?? 'model', kind: 'glb',
              bbmodel_path: `/live/${opt('--game') ?? 'blockbench'}/${opt('--id') ?? 'model'}.bbmodel`,
              glb_path: `/live/${opt('--game') ?? 'blockbench'}/${opt('--id') ?? 'model'}.glb`,
            },
          },
        }, null, 2))
      }
    }
    if (!check.ok) failed = true
    if (flag('--strict') && check.findings.length > 0) failed = true
  } else {
    const reports = EXISTING.map((entry) => {
      const glb = new Uint8Array(readFileSync(resolve(root, entry.path)))
      return { ...entry, check: checkBlockbenchExport({ glb }) }
    })
    if (flag('--json')) {
      console.log(JSON.stringify(reports, null, 2))
    } else {
      console.log('Blockbench bridge demo: checks on existing bars-engine GLB exports\n')
      for (const r of reports) printCheck(r, r.check)
      console.log('\nNo .bbmodel pair was given. Run with --bbmodel <file.bbmodel> --glb <file.glb> to check a pair.')
    }
    if (flag('--strict') && reports.some((r) => r.check.findings.length > 0)) failed = true
  }
  process.exit(failed ? 1 : 0)
}

main()
