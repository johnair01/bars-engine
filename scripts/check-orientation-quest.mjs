/* Checks the portable orientation quest (live/orientation-quest-001, ticket cmy33mmyz0s0k9o99nuqds2dq).

   The quest is data: quest.json holds the story graph, runner.js holds the rules, and one <world>.binding.json per
   world says who and where. This check plays every possible run of the story with the real runner, in no browser:
   every node is reachable, every run ends, no line prints an empty blank, a saved run opens again, and each world
   has a place for every stop. It does not prove how a world looks or that a stop can be walked to.

   Run:    node scripts/check-orientation-quest.mjs [--dir <folder with the files>] [--world village --world commons]
   Proof:  node scripts/check-orientation-quest.mjs --selftest   (breaks the graph on purpose; passes only if caught)
   Exit codes: 0 passed, 1 failed, 2 skipped (the live store did not answer). */
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const opt = name => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []))
const dir = opt('--dir')[0]
const worlds = opt('--world').length ? opt('--world') : ['village', 'commons']
const BASE = process.env.ORIENTATION_QUEST_URL || 'https://bars-engine.vercel.app/live/orientation-quest-001/'

async function read(file) {
  if (dir) return fs.readFileSync(path.join(dir, file), 'utf8')
  let res
  try { res = await fetch(BASE + file, { signal: AbortSignal.timeout(20000) }) } catch (e) { return skip(e.message) }
  if (!res.ok) return skip(`${file} answered ${res.status}`)
  return res.text()
}
function skip(why) { console.log(`SKIP check-orientation-quest: ${why}`); process.exit(2) }

const [runnerSrc, questSrc, ...bindSrc] = await Promise.all(['runner.js', 'quest.json', ...worlds.map(w => `${w}.binding.json`)].map(read))
const R = await import('data:text/javascript;base64,' + Buffer.from(runnerSrc).toString('base64'))
const quest = JSON.parse(questSrc)
const bindings = bindSrc.map(s => JSON.parse(s))

function problems(written) {
  const bad = bindings.flatMap((b, i) => R.check(written, b).map(p => `${worlds[i]}: ${p}`))
  if (bad.length) return bad
  const q = R.compile ? R.compile(written) : written // scenes become steps
  const now = R.clock ? R.clock() : undefined, saved = new Set()
  // A run is told apart only by answers a later step still reads. Without this, four talks multiply into millions of the same run.
  const reads = n => {
    const stop = q.stops.find(s => s.id === n.stop), whens = [...(n.lineIf || []), ...(n.toIf || []), ...(stop.cueIf || []), ...(n.choices || []).flatMap(c => (c.when ? [{ when: c.when.vars || {} }, { when: c.when.unless || {} }] : []))]
    // Words only print an answer, so there it matters whether it was given and not which one it was.
    const words = [n.act, n.line, stop.cue, ...(n.lineIf || []).map(x => x.line), ...(n.recap || []).map(r => r[1])].join(' ')
    return [...whens.flatMap(w => Object.keys(w.when)), ...[...words.matchAll(/\{(\w+)\}/g)].map(m => '?' + m[1]), 'seed', 'way', 'given', 'grove', 'trail']
  }
  const later = new Map(q.nodes.map(n => [n.id, new Set(reads(n))]))
  for (let grew = true; grew;) { grew = false; for (const n of q.nodes) if (R.edges) for (const t of R.edges(q, n)) for (const k of later.get(t) || []) if (!later.get(n.id).has(k)) { later.get(n.id).add(k); grew = true } }
  const live = s => Object.entries(s.vars).flatMap(([k, v]) => (!R.edges || later.get(s.at).has(k) ? [[k, v]] : later.get(s.at).has('?' + k) ? [[k, 'given']] : [])).sort() // the order questions were asked in does not matter
  // Every way a player could arrive: each other story this one remembers, in each way it could have gone.
  const past = Object.entries(q.remembers || {}).reduce((all, [k]) => all.flatMap(v => [v, ...R.WAS.map(w => ({ ...v, [R.wasKey(k)]: w }))]), [{}])
  const heard = new Set() // the lines each run hears, so an answer nobody can ever get is a fault
  const seen = new Set(), stack = past.map(vars => ({ ...R.initial(q), vars }))
  let ends = 0
  while (stack.length) {
    const s = stack.pop(), key = JSON.stringify({ ...s, vars: live(s) }, (k, v) => (k === 'notes' || k === 'at' && v !== s.at ? 0 : v))
    if (seen.has(key)) continue
    seen.add(key)
    const v = R.view(q, s, 'the keeper')
    if (/undefined|null|\{\w*\}/.test([v.line || '', v.cue, v.act || '', ...v.recap.flat()].join(' '))) bad.push(`${v.id} prints a blank`)
    const was = `${s.at}|${s.done.length}` // a save is opened once for each step, since packing every state takes minutes
    if (!saved.has(was) && saved.add(was) && JSON.stringify(R.unpack(q, R.pack(s))) !== JSON.stringify(s)) bad.push(`${v.id} does not open again from its save`)
    heard.add(`${v.id}#${v.said}`)
    if (v.end) { ends++; if (!q.polarity && s.done.length !== q.stops.length) bad.push(`a run ends with ${s.done.length} of ${q.stops.length} stops done`); continue }
    for (const id of v.choices.length ? v.choices.map(c => c.id) : [undefined]) {
      const next = R.act(q, s, id, now).state
      if (next === s) bad.push(`${v.id} ignores ${id}`)
      else stack.push(next)
    }
  }
  const met = new Set([...saved].map(k => k.split('|')[0])) // a polarity story has more than one road, so together the runs must reach every step (weeds need days away; runner.test.ts plays them)
  if (q.polarity) for (const n of q.nodes) if (n.farm !== 'reclear' && !met.has(n.id)) bad.push(`no run reaches ${n.id}`)
  if (q.schema === R.DYNAMIC) for (const n of q.nodes) (n.lineIf || []).forEach((x, i) => { if (!heard.has(`${n.id}#${i}`)) bad.push(`${n.id} holds an answer no player can get: "${x.line}"`) })
  if (!ends) bad.push('no run ends')
  problems.count = { states: seen.size, ends }
  return [...new Set(bad)]
}

if (args.includes('--selftest')) {
  const broken = structuredClone(quest)
  broken.nodes.find(n => !n.end && n.choices?.length).choices[0].to = 'nowhere'
  const caught = problems(broken)
  console.log(caught.length ? `PASS selftest: caught "${caught[0]}"` : 'FAIL selftest: a broken graph passed')
  process.exit(caught.length ? 0 : 1)
}
const bad = problems(quest)
if (bad.length) { console.error('FAIL check-orientation-quest:\n  ' + bad.join('\n  ')); process.exit(1) }
console.log(`PASS check-orientation-quest: ${quest.id} ${quest.version}, ${quest.stops.length} stops, ${problems.count.states} states, ${problems.count.ends} endings, worlds ${worlds.join(', ')}`)
