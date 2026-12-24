/**
 * Run the core loop headless and write one JSON record per run.
 *   npx tsx scripts/core-loop-sim.ts [--n 1000] [--days 30] [--out /tmp/core-loop-runs]
 * Writes <out>/runs.jsonl (one seeded character per line) and <out>/summary.json (the flags and the rates).
 * runs.jsonl carries `won` and `reached_stage`, the fields the vendored headless-game-balance summarize_runs.py reads.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildConfig, configTable } from '../src/lib/economy/core-loop/config'
import { detect, monteCarlo, search, type RunRecord, type TendPolicy, type ForestPolicy } from '../src/lib/economy/core-loop/sim'

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback }
const n = Number(arg('n', '1000')), days = Number(arg('days', '30')), out = arg('out', '/tmp/core-loop-runs')
mkdirSync(out, { recursive: true })

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]
const lines: string[] = []
const rates: Record<string, unknown>[] = []
const policies: [TendPolicy, ForestPolicy][] = [['no-move@1', 'stay-home@1'], ['private@1', 'controller@1'], ['honest@1', 'controller@1'], ['honest@1', 'bare-hand@1'], ['inflator@1', 'controller@1']]

for (const profile of ['demo', 'ruled']) {
  const cfg = buildConfig(profile)
  for (const capacity of [1, 2, 3, 4]) for (const [tend, forest] of policies) {
    const runs: RunRecord[] = monteCarlo(cfg, { capacity, tend, forest, shiftRate: 0.6 }, n, days)
    for (const r of runs) lines.push(JSON.stringify(r))
    const allCalm = runs.filter((r) => r.dayAllCalm != null).map((r) => r.dayAllCalm as number)
    rates.push({
      profile, policy: `${tend}+${forest}`, capacity, n, days, shiftRate: 0.6,
      mintedPerDay: +(mean(runs.map((r) => r.minted)) / days).toFixed(2),
      heldAtEnd: { p10: pct(runs.map((r) => r.vestedEnd), 0.1), median: pct(runs.map((r) => r.vestedEnd), 0.5), p90: pct(runs.map((r) => r.vestedEnd), 0.9) },
      wonShare: +(runs.filter((r) => r.won).length / n).toFixed(3),
      dayAllCalmMedian: allCalm.length ? pct(allCalm, 0.5) : null,
      lossesMean: +mean(runs.map((r) => r.losses)).toFixed(2),
    })
  }
}

const summary = {
  made: 'scripts/core-loop-sim.ts', n, days, seeds: `1..${n}, paired across profiles and policies`,
  caveat: 'Seeded characters, not people. A flag says the rules allow it at these numbers; nothing here says the loop satisfies anyone, and no run mints a real vibeulon.',
  flags: Object.fromEntries(['demo', 'ruled'].map((p) => [p, detect(buildConfig(p), { n: Math.min(n, 500), days })])),
  search: {
    'forest.monsterHealth': search('ruled', 'forest.monsterHealth', [10, 14, 18, 22, 23, 26, 30], { n: 100, days }).map((r) => ({ value: r.value, flagged: r.findings.filter((f) => f.flagged).map((f) => f.id) })),
    'weapon.accessPrice': search('ruled', 'weapon.accessPrice', [1, 3, 6, 12, 24, 48], { n: 100, days }).map((r) => ({ value: r.value, flagged: r.findings.filter((f) => f.flagged).map((f) => f.id) })),
  },
  rates,
  config: { demo: configTable(buildConfig('demo')), ruled: configTable(buildConfig('ruled')) },
}
writeFileSync(out + '/runs.jsonl', lines.join('\n') + '\n')
writeFileSync(out + '/summary.json', JSON.stringify(summary, null, 2))
console.log(`${lines.length} runs written to ${out}/runs.jsonl`)
for (const p of ['demo', 'ruled']) for (const f of summary.flags[p]) console.log(`${p.padEnd(5)} ${f.flagged ? 'FLAG' : 'ok  '} ${f.id}: ${f.says} (n=${f.n}, ${f.policy})`)
