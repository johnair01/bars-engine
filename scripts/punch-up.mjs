/* Punch up a resident's lines: their voice, the lines Wendell passed, and every line this story gives them, side by side.

   Run:   node scripts/punch-up.mjs <live|grove|trail> <gate|road|tea|joiner|seed|lamp> [--blind]
   Each line shows what the player did to hear it. A line with a fault is marked.
   --blind prints all six voices' passed lines mixed with this story's, with no names, and the key on the last line.
   Give the lines and the six dictions to a reader who has not seen them, and keep the key back.
   How to use it: .claude/skills/punch-up/SKILL.md. Exit code 1 when a line has a fault. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { bundle, root } from './build-story-quest.mjs'

const [story, who] = process.argv.slice(2), blind = process.argv.includes('--blind')
const R = await import('data:text/javascript;base64,' + Buffer.from(await bundle({ notes: true })).toString('base64'))
const v = R.VOICES[who]
if (!v || !['live', 'grove', 'trail'].includes(story)) { console.error('Name a story (live, grove, trail) and a voice (' + Object.keys(R.VOICES).join(', ') + ')'); process.exit(2) }
const q = R.compile(JSON.parse(readFileSync(path.join(root, 'src/lib/story-quest', story, 'quest.json'), 'utf8')))
for (const p of [...(q.polarity?.poles || []), ...(q.people || [])]) if (!R.VOICES[p.voice]) p.voice = p.id in R.VOICES ? p.id : p.resident // an older story names its people and not their voices
const said = R.linesOf(q, who)
if (blind) {
  const pool = [...Object.values(R.VOICES).flatMap(x => x.passed.slice(0, 3).map(l => [x.id, l])), ...said.map(s => [who, s.line])]
  const order = pool.map((x, i) => [((i + 1) * 7919) % 1009, x]).sort((a, b) => a[0] - b[0]).map(x => x[1])
  for (const x of Object.values(R.VOICES)) console.log(`${x.id}: ${x.personality}. ${x.diction}`)
  console.log(''); order.forEach(([, l], i) => console.log(`${i + 1}. ${l}`))
  console.log('\nKEY ' + order.map(([k], i) => `${i + 1}:${k}`).join(' '))
  process.exit(0)
}
console.log(`${v.name}. ${v.personality}.\n  Talks: ${v.diction}\n  Wants: ${v.wants}\n  Keeps back: ${v.keepsBack}\n  Tries to bring out in the player: ${v.pull.favors.name}\n  Notices: ${v.pull.notices}\n  Thinks of people: ${v.pull.people}\n  Funny: ${v.pull.funny.how} (${v.pull.funny.knows ? 'knows it' : 'has no idea'})\n  Dodges: ${v.pull.dodges}\n\nLines Wendell passed (Adventure 007):`)
for (const l of v.passed) console.log('  ' + l)
if (v.pull.plays.length) {
  console.log(`\nHow they work on the player:\n  ${v.pull.around.opens}`)
  for (const p of v.pull.plays) console.log(`  You (${p.holds}): ${p.says}\n    [${p.turns[0].move}] ${p.turns[0].line}\n  You: ${p.answers}\n    [${p.turns[1].move}] ${p.turns[1].line}`)
  console.log(`  If you turn them down: ${v.pull.around.declined}\n  If you say it landed: ${v.pull.around.landed}\n  If you say it missed: ${v.pull.around.missed}`)
}
console.log(`\nHow they ask, lean and work (${v.life.asks.manner}):`)
for (const [k, l] of [...Object.entries(v.life.asks).filter(([k]) => !['manner', 'times'].includes(k)), ...Object.entries(v.life.answers), ['over', v.life.leans.over.line], ['whole', v.life.leans.whole.line], ['good day', v.life.work.good.line], ['poor day', v.life.work.poor.line]]) console.log(`  ${k}: ${l}`)
console.log(`\nLines in ${q.title} ${q.version}:`)
let bad = 0
for (const s of said) {
  const faults = R.lineFaults(v, s.line); bad += faults.length
  console.log(`  ${s.node}${s.when ? ' when ' + Object.entries(s.when).map(x => x.join('=')).join(', ') : ''}\n    ${s.line}`)
  for (const f of faults) console.log('    FAULT ' + f)
}
console.log(`\n${said.length} lines, ${said.filter(s => s.when).length} of them answers to something the player did, ${bad} faults.`)
process.exit(bad ? 1 : 0)
