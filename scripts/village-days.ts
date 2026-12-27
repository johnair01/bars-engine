/**
 * Watch the villagers farm, ask and answer, in plain words.
 *   npx tsx scripts/village-days.ts [--seed 1] [--days 30] [--player no|give|carry|silent] [--count 200]
 * --count plays that many villages under each kind of player and prints how the asks ended.
 */
import { VOICES } from '../src/lib/story-quest/voices'
import { checkLife } from '../src/lib/story-quest/life'
import { runVillage, type Answers } from '../src/lib/keepers/village'

const opt = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const KINDS: Record<string, Answers> = { silent: () => undefined, no: () => 'no', give: () => 'give', carry: () => 'carry' }
const bad = Object.values(VOICES).flatMap(v => checkLife(v, VOICES))
if (bad.length) { console.error('FAIL villagers:\n  ' + bad.join('\n  ')); process.exit(1) }
const mid = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const days = Number(opt('days', '30')), name = (id: string) => VOICES[id]?.name ?? (id === 'player' ? 'You' : id)
if (process.argv.includes('--count')) {
  for (const [k, a] of Object.entries(KINDS)) {
    const vs = Array.from({ length: Number(opt('count', '200')) }, (_, i) => runVillage(i + 1, days, a)), broke = vs.find(v => v.broke.length)
    if (broke) { console.error(`FAIL seed ${broke.seed}: ${broke.broke[0]}`); process.exit(1) }
    const bids = vs.flatMap(v => v.bids), n = (f: (b: (typeof bids)[number]) => boolean) => `${((100 * bids.filter(f).length) / bids.length).toFixed(0)}%`
    console.log(`${k.padEnd(7)} asks ${bids.length}  neighbour helped ${n(b => b.outcome === 'given' && b.by !== 'player')}  player helped ${n(b => b.by === 'player')}  alone ${n(b => b.outcome === 'alone')}  still open ${n(b => b.outcome === 'open')}  heard a no ${n(b => !!b.refusals.length)}  all six finished by day ${mid(vs.map(v => Math.max(...v.people.map(p => p.finished || days + 1))))}  days with nothing new to say ${((100 * vs.flatMap(v => v.said).filter(s => !s.line && !/^(finished|managed)/.test(s.why)).length) / vs.flatMap(v => v.said).length).toFixed(0)}%`)
  }
} else {
  const v = runVillage(Number(opt('seed', '1')), days, KINDS[opt('player', 'silent')])
  for (const s of v.said) console.log(`day ${String(s.day).padStart(2)}  ${name(s.who)}${s.to === 'anyone' ? '' : ' to ' + name(s.to)}: ${s.line || '...'}  (${s.why})`)
  if (v.broke.length) { console.error(v.broke.join('\n')); process.exit(1) }
}
