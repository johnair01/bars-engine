/**
 * Commons keepers take work, walk home, plant it and tend it, with no screen.
 *
 *   npx tsx scripts/keeper-farm-run.ts --seed 7 --keeper npc-seed     one keeper, day by day, and what broke
 *   npx tsx scripts/keeper-farm-run.ts --seed 7                       all six keepers
 *   npx tsx scripts/keeper-farm-run.ts --balance --seeds 40           mana and vibeulons for every rule and habit
 *   --days <n> (30)  --rule live|lifetime|recent|both (live)  --habit steady|practising|lapsing|mixed (mixed)
 *   --fault lost-seed|wrong-farm   plants a fault; the run must catch it and exit 1
 *   --commons <file>   a Commons snapshot (default src/lib/keepers/commons.snapshot.json)
 *
 * Exits 1 when a run breaks a rule. It claims no ticket, writes no store and mints nothing.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { balance, FAULTS, HABITS, RULES, runKeepers, type Commons, type Fault, type Habit, type Rule } from '@/lib/keepers/run'

const { values: a } = parseArgs({ options: {
  seed: { type: 'string', default: '1' }, seeds: { type: 'string', default: '40' }, days: { type: 'string', default: '30' },
  keeper: { type: 'string' }, rule: { type: 'string', default: 'live' }, habit: { type: 'string', default: 'mixed' },
  fault: { type: 'string' }, balance: { type: 'boolean', default: false },
  commons: { type: 'string', default: path.join('src', 'lib', 'keepers', 'commons.snapshot.json') },
} })
function oneOf<T extends string>(name: string, v: string, all: readonly T[]): T {
  if (all.includes(v as T)) return v as T
  console.error(`--${name} takes ${all.join(', ')}`)
  process.exit(1)
}
function whole(name: string, v: string): number {
  const x = Number(v)
  if (Number.isInteger(x) && x > 0) return x
  console.error(`--${name} takes a whole number above 0`)
  process.exit(1)
}
const commons = JSON.parse(readFileSync(a.commons, 'utf8')) as Commons
const days = whole('days', a.days)

if (a.balance) {
  console.table(balance(commons, whole('seeds', a.seeds), days))
} else {
  const r = runKeepers({
    commons, days, seed: whole('seed', a.seed), rule: oneOf<Rule>('rule', a.rule, RULES),
    habit: oneOf<Habit | 'mixed'>('habit', a.habit, [...HABITS, 'mixed']),
    keepers: a.keeper ? [a.keeper] : undefined, fault: a.fault ? oneOf<Fault>('fault', a.fault, FAULTS) : undefined,
  })
  r.log.forEach((l) => console.log(l))
  console.table(r.keepers.map(({ manaByDay, ...k }) => ({ ...k, manaLast: manaByDay.at(-1) })))
  console.log(`Quests finished: ${r.questsDone.join(', ') || 'none'}`)
  console.log(`Missing in the live game:\n${r.holes.map((h) => `  - ${h}`).join('\n')}`)
  console.log(r.broke.length ? `BROKE:\n${r.broke.map((b) => `  - ${b}`).join('\n')}` : 'Broke: nothing')
  if (r.broke.length) process.exit(1)
}
