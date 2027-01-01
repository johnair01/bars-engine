#!/usr/bin/env node
// The type-check with its memory on show: runs `tsc --noEmit --extendedDiagnostics`, prints tsc's own "Memory used",
// and fails when tsc fails or when memory is over the budget. `npm run check` runs it in place of a bare `tsc --noEmit`.
//
// Why: main's Frontend check died at Node's default heap from Ship Batch 15 on (council ticket cmyca6vez03x634gpgtunv8sf),
// and nothing had shown the type-check growing toward it. Council ticket cmyda8tjo060s34gpu01d9bgh.
//
//   node scripts/tsc-budget.mjs                      budget from TSC_MEMORY_BUDGET_MB, else 3584 MB
import { spawnSync } from 'node:child_process'

const budgetMb = Number(process.env.TSC_MEMORY_BUDGET_MB || 3584)
const run = spawnSync('npx', ['tsc', '--noEmit', '--extendedDiagnostics'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
const out = `${run.stdout ?? ''}${run.stderr ?? ''}`

// Type errors first, as a bare `tsc --noEmit` would print them; the diagnostics table after, in one line.
const lines = out.split('\n')
const table = lines.filter((l) => /^[A-Z][A-Za-z ]+:\s+\S/.test(l) && !/error TS\d+/.test(l))
process.stdout.write(lines.filter((l) => !table.includes(l)).join('\n'))

const memory = /Memory used:\s+(\d+)K/.exec(out)
const files = /Files:\s+(\d+)/.exec(out)
const mb = memory ? Math.round(Number(memory[1]) / 1024) : null
console.log(`\ntsc memory: ${mb === null ? 'not reported' : `${mb} MB`} of a ${budgetMb} MB budget${files ? `, ${files[1]} files` : ''}`)

if (run.status !== 0) process.exit(run.status ?? 1)
if (mb === null) { console.error('tsc printed no "Memory used" line; the budget cannot be checked'); process.exit(1) }
if (mb > budgetMb) {
  console.error(`tsc used ${mb} MB, over its ${budgetMb} MB budget. Find what grew (tsc --explainFiles) before raising it.`)
  process.exit(1)
}
