import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import questJson from '../live/quest.json'
import village from '../live/village.binding.json'
import commons from '../live/commons.binding.json'
import groveJson from '../grove/quest.json'
import groveVillage from '../grove/village.binding.json'
import groveCommons from '../grove/commons.binding.json'
import trailJson from '../trail/quest.json'
import trailVillage from '../trail/village.binding.json'
import trailCommons from '../trail/commons.binding.json'
import { DAY_ONE_MANA, TILL_COST, WATER_COST, RECLEAR_COST, MIN_DAY_MANA, WEEDS_AFTER, MANA_PER_VIBEULON } from '../../between/farm'
import { DEEDS } from '../deeds'
import { act, basket, check, clearPlot, compile, FARM_ACTS, hasHabit, HOMESTEAD_PLOTS, lineFaults, VOICES, VERBS, initial, vibeulons, plotWhy, newPlayer, pack, standing, start, unpack, view, wake, type Clock, type Quest, type State } from '../runner'

const quest = questJson as unknown as Quest
const q1 = compile(quest)
const on = (n: number): Clock => { const d = new Date(Date.UTC(2026, 11, 26 + n)).toISOString(); return { now: d, today: d.slice(0, 10) } }
/** Plays the first offered choice until `stop` says so. */
function play(q: Quest, s: State, until: (s: State) => boolean, t = on(0)) {
  for (let i = 0; i < 80 && !until(s); i++) { const r = act(q, s, view(q, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); expect(r.state).not.toBe(s); s = r.state }
  expect(until(s)).toBe(true)
  return s
}
const at = (id: string) => (s: State) => s.at === id

/** The Grove workshop rivalry in miniature. Placeholder lines: it tests the rules and is not the story. */
const grove: Quest = {
  schema: 'playable-quest-0.3', id: 'grove-fixture', version: '0.2.0', title: 'Fixture', start: 'ask', places: ['grove'], content: {},
  stops: [{ id: 'grove', name: 'Grove', cue: 'Go' }],
  nodes: [
    { id: 'ask', stop: 'grove', line: 'x', choices: [
      { id: 'clear', label: 'Clear', to: 'cost', turn: 'down' },
      { id: 'both', label: 'Both', to: 'end', turn: 'up', when: { harvest: true } }] },
    { id: 'cost', stop: 'grove', line: 'x', choices: [{ id: 'repair', label: 'Repair', to: 'ask', turn: 'recover' }, { id: 'leave', label: 'Leave', to: 'end' }] },
    { id: 'end', stop: 'grove', end: true, line: 'x' }],
}

describe('the first walk, home with a harvest', () => {
  it('has no broken step in either world', () => { expect(check(quest, village)).toEqual([]); expect(check(quest, commons)).toEqual([]) })
  it('goes from an empty farm to a given harvest in one day, by the farm rules', () => {
    const picked = play(q1, initial(q1), at('home.give'))
    expect(basket(picked.player)).toHaveLength(1)
    const end = play(q1, picked, s => view(q1, s).end), f = end.player.farm
    expect(f.mana).toBe(DAY_ONE_MANA - TILL_COST - WATER_COST)
    expect(f.harvests[0]).toMatchObject({ fromBarId: 'bar-first-walk', vibeulon: 1, quests: ['orientation-ch1'] })
    expect(f.harvests[0].notes[0].line).toBe('Carrying the seed')
    expect(end.done).toHaveLength(quest.stops.length)
    expect(end.player.finished).toEqual(['orientation-ch1'])
    expect(f.budget).toEqual({ day: on(0).today, minted: 1 })
  })
  it('the plant is not full before the walk is done', () => {
    const s = play(q1, initial(q1), at('harvest.ripen'))
    expect(s.player.farm.slots[s.plot!].plant!.ripe).toBe(false)
  })
  it('a player who stays away meets the weeds first, then carries on', () => {
    const left = play(q1, initial(q1), at('harvest.ripen')), back = start(q1, pack(left), on(WEEDS_AFTER))
    expect(back.at).toBe('farm.weeds')
    const cleared = act(q1, back, 'rest', on(WEEDS_AFTER))
    expect(cleared.state.at).toBe('harvest.ripen')
    expect(cleared.state.player.farm.mana).toBe(MIN_DAY_MANA - RECLEAR_COST)
    expect(view(q1, play(q1, cleared.state, s => view(q1, s).end, on(WEEDS_AFTER))).end).toBe(true)
  })
  it('weeds that come while the page is open stop the act and clear the same way', () => {
    const r = act(q1, play(q1, initial(q1), at('harvest.ripen')), 'seed', on(5))
    expect(r.state.at).toBe('farm.weeds')
    expect(r.effects).toEqual([{ weeds: true }])
  })
  it('weeds before the first watering clear and lead on', () => {
    const s = start(q1, pack(play(q1, initial(q1), at('farm.water'))), on(4))
    expect(s.at).toBe('farm.weeds')
    play(q1, s, x => view(q1, x).end, on(4))
  })
  it('says why when the farm refuses, and changes nothing', () => {
    const p = newPlayer(); p.farm.mana = 0
    const s = play(q1, initial(q1, p), at('farm.till')), r = act(q1, s, undefined, on(0))
    expect(r.why).toBe('Tilling needs more mana than you have')
    expect(r.state.at).toBe('farm.till'); expect(r.effects).toEqual([])
  })
  it('can be walked again by the same player on the same soil', () => {
    const once = play(q1, initial(q1), s => view(q1, s).end)
    const twice = play(q1, initial(q1, once.player), s => view(q1, s).end)
    expect(twice.player.farm.harvests).toHaveLength(2)
    expect(twice.player.farm.mana).toBe(once.player.farm.mana - WATER_COST)
    expect(wake(q1, twice, on(1)).player.farm.mana).toBe(2 * MANA_PER_VIBEULON)
  })
  const way = (picks: Record<string, string>, until = (s: State) => view(q1, s).end) => { let s = initial(q1); for (let i = 0; i < 60 && !until(s); i++) { const r = act(q1, s, picks[s.at] ?? view(q1, s).choices[0]?.id, on(0)); expect(r.why).toBeUndefined(); s = r.state } expect(until(s)).toBe(true); return s }
  it('can be walked by a player who says no to everybody', () => {
    const s = way({ seed: 'leave', road: 'leave', gate: 'leave', lamp: 'leave', 'home.thanks': 'nothing' })
    expect([s.vars.sacks, s.vars.rang, s.player.farm.harvests.length]).toEqual(['none', undefined, 1])
    expect(view(q1, s).line).toContain('You went out to look round')
    expect(standing(q1, s).some(e => e.drop || e.carry)).toBe(false) // no sack was carried, so none stands on the court
    expect(view(q1, way({ seed: 'leave', road: 'leave', gate: 'leave', lamp: 'leave' }, at('harvest.ripen'))).choices.map(c => c.id)).toEqual(['people', 'wall'])
  })
  it('lets a player pass on only what they asked about', () => {
    const news = (picks: Record<string, string>) => view(q1, way(picks, at('home.thanks'))).choices.map(c => c.id)
    expect(news({ seed: 'help', road: 'plant', gate: 'errand', lamp: 'promise' })).toEqual(['nothing'])
    expect(news({ seed: 'help', road: 'cleanUp', gate: 'cleanUp', lamp: 'cleanUp', 'lamp.cleanUp': 'growUp' })).toEqual(['husks', 'road', 'gate', 'nothing'])
  })
  it('meets every resident it names, and speaks for nobody outside a scene', () => {
    const broken = (f: (q: Quest) => void) => { const q = structuredClone(quest); f(q); return check(q).join('; ') }
    expect(broken(q => { q.scenes!.find(s => s.id === 'gate')!.person = 'lamp' })).toContain('the gate person has no scene')
    expect(broken(q => { q.scenes![0].wakeUp.plays = 'seed.dreams' })).toContain('which the map does not hold')
    expect(broken(q => { delete q.nodes.find(n => n.id === 'home.road')!.answers })).toContain('home.road speaks for a person outside a scene')
    expect(broken(q => { q.scenes![1].wakeUp.lineIf![0].line = 'x'.repeat(151) })).toContain('a scene line holds 150')
  })
  it('remembers the look round the farm in every later story', () => {
    const s = initial(q1, { ...newPlayer(), toured: true })
    expect(start(grove, pack(s), on(0)).player.toured).toBe(true)
  })
  it('rebuilds the world from a save at every step', () => {
    let s = initial(q1)
    while (!view(q1, s).end) { expect(start(q1, pack(s), on(0)).at).toBe(s.at); standing(q1, s); s = act(q1, s, view(q1, s).choices[0]?.id, on(0)).state }
    expect(standing(q1, s)).toContainEqual({ give: 'field' })
  })
})

describe('one player across quests, and the turns of a polarity', () => {
  it('hides and refuses a choice that is not earned', () => {
    const s = initial(grove)
    expect(view(grove, s).choices.map(c => c.id)).toEqual(['clear'])
    expect(act(grove, s, 'both', on(0)).state).toBe(s)
  })
  it('a harvest carried from the first walk opens it', () => {
    const save = pack(play(q1, initial(q1), at('home.give')))
    expect(unpack(grove, save)).toBeNull()
    const s = start(grove, save, on(0))
    expect(view(grove, s).choices.map(c => c.id)).toEqual(['clear', 'both'])
    const end = act(grove, s, 'both', on(0)).state
    expect(end.player.turns).toEqual([{ quest: 'grove-fixture', node: 'ask', choice: 'both', dir: 'up' }])
  })
  it('keeps a downward turn and the recovery in order', () => {
    let s = act(grove, initial(grove), 'clear', on(0)).state
    s = act(grove, s, 'repair', on(0)).state
    expect(s.player.turns.map(t => t.dir)).toEqual(['down', 'recover'])
  })
  it('catches a story that can leave a player with no choice', () => {
    const q = structuredClone(grove); q.nodes[0].choices!.shift(); q.nodes = q.nodes.filter(n => n.id !== 'cost')
    expect(check(q)).toContain('ask can leave a player with no choice')
  })
  it('ignores a damaged save', () => { expect(start(q1, 'zzz', on(0)).at).toBe(q1.start) })
})

describe('the grove and the workshop', () => {
  const written = groveJson as unknown as Quest, g = compile(written)
  /** Every run of the story: each distinct state once. */
  const every = () => {
    const seen = new Set<string>(), saved = new Set<string>(), ends: State[] = [], stack = [initial(g)]
    while (stack.length) {
      const s = stack.pop()!, key = JSON.stringify({ ...s, vars: Object.entries(s.vars).filter(([k]) => k !== 'learned').sort() }, (k, v) => (k === 'notes' ? 0 : v)) // no step reads the order questions were asked in, or the words said over the plant
      if (seen.has(key)) continue
      seen.add(key)
      const v = view(g, s, 'the keeper'), words = [v.line || '', v.cue, v.act || '', ...v.recap.flat()].join(' ')
      if (/undefined|null|\{\w*\}/.test(words)) expect(words).toBe('words with no blank in them')
      if (!saved.has(s.at)) { saved.add(s.at); expect(unpack(g, pack(s))).toEqual(JSON.parse(JSON.stringify(s))) }
      if (v.end) { ends.push(s); continue }
      if (v.line && !v.act && !v.choices.length) expect(s.at).toBe('a step with a choice')
      for (const id of v.choices.length ? v.choices.map(c => c.id) : [undefined]) { const r = act(g, s, id, on(0)); if (r.why || r.state === s) expect([s.at, id, r.why]).toEqual(['a step that moves on']); stack.push(r.state) }
    }
    return ends
  }
  const run = (s: State, picks: Record<string, string>, until: (s: State) => boolean, t = on(0)) => { for (let i = 0; i < 60 && !until(s); i++) { const r = act(g, s, picks[s.at] ?? view(g, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); s = r.state } expect(until(s)).toBe(true); return s }
  const walk = (s: State, picks: Record<string, string>, t = on(0)) => { for (let i = 0; i < 60 && !view(g, s).end; i++) { const r = act(g, s, picks[s.at] ?? view(g, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); s = r.state } expect(view(g, s).end).toBe(true); return s }

  it('is whole in both worlds', () => { expect(check(g, groveVillage)).toEqual([]); expect(check(g, groveCommons)).toEqual([]) })
  it('ends every run with the harvest used, and says who was left out', () => {
    const ends = every()
    expect(ends.length).toBeGreaterThan(10)
    for (const s of ends) {
      const went = s.player.turns.map(t => t.dir).join(), h = s.player.farm.harvests
      expect(h.every(x => x.quests[0] === 'grove-workshop')).toBe(true) // nothing picked is left unused
      expect([s.at, went, h.length, vibeulons(s.player), s.vars.grove]).toEqual(
        s.at === 'end.left' ? ['end.left', 'down', 1, 1, 'grey'] : went === 'up' ? ['end', 'up', 1, 2, 'whole'] : ['end', 'down,recover', 2, 2, 'whole'])
      expect(s.player.farm.budget!.minted).toBe(vibeulons(s.player))
    }
    expect(new Set(ends.map(s => `${s.at} ${s.vars.way} ${s.vars.left || ''} ${s.vars.came}`)).size).toBe(15) // five outcomes for each thing you came for
  })
  it('offers the share only to a player who heard both people', () => {
    const rushed = run(initial(g), { tea: 'leave', joiner: 'leave' }, at('choose'))
    expect(view(g, rushed).choices.map(c => c.id)).toEqual(['openUp', 'cleanUp', 'tea', 'joiner'])
    const asked = act(g, rushed, 'cleanUp', on(0)).state
    expect(view(g, asked).choices.map(c => c.id)).toEqual(['openUp', 'tea', 'joiner'])
    expect(act(g, asked, 'share', on(0)).state).toBe(asked)
    const heard = run(initial(g), {}, at('choose.cleanUp'))
    expect(view(g, act(g, heard, 'growUp', on(0)).state).choices.map(c => c.id)).toEqual(['share', 'tea', 'joiner'])
  })
  it('gives the seed of the person you leaned toward, and it stands for hearing the other one', () => {
    expect(walk(initial(g), { hail: 'quiet' }).player.farm.harvests[0].fromBarId).toBe('bar-hear-the-joiner-out')
    expect(walk(initial(g), { hail: 'make' }).player.farm.harvests[0].fromBarId).toBe('bar-hear-the-tea-keeper-out')
    for (const hail of ['quiet', 'make']) { // the plant ripens only after the other person has been met
      const s = run(initial(g), { hail }, at('harvest.ripen'))
      expect([s.vars['tea.showUp'], s.vars['joiner.showUp']]).toEqual(['yes', 'yes'])
    }
  })
  it('remembers a player who would not say what they came for', () => {
    expect(view(g, walk(initial(g), { hail: 'no' })).line).toContain('Your cup is still empty')
    expect(view(g, walk(initial(g), { hail: 'quiet' })).line).toContain('pours your cup first')
  })
  it('goes back to the person left out with a second harvest', () => {
    for (const [first, left] of [['tea', 'joiner'], ['joiner', 'tea']]) {
      const s = walk(initial(g), { choose: first })
      expect(s.vars.left).toBe(left); expect(s.vars.given).toBe(left)
      expect(s.player.farm.harvests.map(h => h.fromBarId)[1]).toBe('bar-go-back-and-ask')
    }
  })
  it('carries the player and the farm over from the first walk', () => {
    const first = play(q1, initial(q1), s => view(q1, s).end)
    const s = walk(start(g, pack(first), on(0)), {})
    expect(s.player.finished).toEqual(['orientation-ch1', 'grove-workshop'])
    expect(s.player.farm.harvests).toHaveLength(2)
    expect(s.player.farm.mana).toBe(first.player.farm.mana - WATER_COST)
  })
  it('works days later, with weeds on the way', () => {
    const left = play(g, initial(g), at('harvest.ripen')), back = start(g, pack(left), on(9))
    expect(back.at).toBe('farm.weeds')
    walk(back, {}, on(9))
    const first = play(q1, initial(q1), s => view(q1, s).end)
    walk(start(g, pack(first), on(6)), {}, on(6))
  })
  it('meets each person in the order of the five moves', () => {
    let s = act(g, initial(g), 'quiet', on(0)).state
    const open = () => view(g, s).choices.map(c => c.id)
    expect(open()).toEqual(['openUp', 'cleanUp', 'leave'])
    s = act(g, s, 'cleanUp', on(0)).state; expect(open()).toEqual(['openUp', 'growUp', 'leave'])
    s = act(g, s, 'growUp', on(0)).state; expect(open()).toEqual(['openUp', 'help', 'leave'])
    s = act(g, s, 'openUp', on(0)).state; expect(open()).toEqual(['help', 'leave'])
    s = act(g, s, 'help', on(0)).state; expect(s.vars['tea.showUp']).toBe('yes')
    expect(open()).toEqual(['take'])
  })
  it('pays the upward way once', () => {
    const once = walk(initial(g), {})
    expect(vibeulons(once.player)).toBe(2)
    const again = walk(initial(g, once.player), {})
    expect(again.vars.way).toBe('up'); expect(vibeulons(again.player)).toBe(3)
  })
  it('refuses a scene that breaks the contract', () => {
    const broken = (f: (q: Quest) => void) => { const q = structuredClone(written); f(q); return check(q).join('; ') }
    expect(broken(q => { q.scenes![0].openUp.plays = 'keep.dreams.0' })).toContain('which the map does not hold')
    expect(broken(q => { q.scenes![0].wakeUp.line = 'x'.repeat(151) })).toContain('a scene line holds 150')
    expect(broken(q => { q.scenes![1].shift.to = q.scenes![1].shift.from })).toContain('joiner changes nothing')
    expect(broken(q => { q.stops.find(s => s.id === 'choose')!.with = ['tea'] })).toContain('the joiner is not at the choose scene')
    expect(broken(q => { delete q.nodes.find(n => n.id === 'tea.thanks')!.answers })).toContain('speaks for a person outside a scene')
    expect(broken(q => { q.nodes.find(n => n.id === 'joiner.part')!.choices!.forEach(c => { c.to = 'choose' }); q.nodes.find(n => n.id === 'tea.part')!.choices!.forEach(c => { c.to = 'joiner' }) })).toContain('choose is a third talk in a row')
    expect(broken(q => { q.scenes!.shift(); q.nodes.forEach(n => n.choices?.forEach(c => { if (c.to === 'tea') c.to = 'joiner' })) })).toContain('the keep pole has no scene with its person')
  })
  it('refuses a step no player can do', () => {
    const broken = (f: (q: Quest) => void) => { const q = structuredClone(written); f(q); return check(q).join('; ') }
    const step = (q: Quest, act: string, rest = {}) => { const n = q.nodes.find(n => n.id === 'farm.water')!, to = n.to!; delete n.toIf; n.to = 'x'; q.nodes.push({ id: 'x', stop: 'choose', act, to, do: [{ kneel: true }], ...rest }) }
    for (const fake of ['Measure between the roots', 'Water the oldest tree', 'Build one small bench']) expect(broken(q => step(q, fake))).toContain(`x says "${fake}", and no player can do that`) // the first Grove had these
    expect(broken(q => step(q, 'Water the seed'))).toContain('nothing in the game does it')
    expect(broken(q => step(q, 'Exchange one resin'))).toContain('which a quest cannot run yet')
    expect(broken(q => step(q, 'Look at the grove', { do: [{ grove: 'tree' }] }))).toContain('changes the world and the player did nothing')
    expect(broken(q => { q.scenes![2].showUp[0].ask = 'Mark the trees for cutting' })).toContain('no player can do that')
    expect(broken(q => { delete q.scenes![2].showUp[0].farm })).toContain('opens the upward way with words alone')
    expect(broken(q => { q.scenes![2].showUp.forEach(o => { delete o.farm }); q.nodes.forEach(n => { if (n.farm === 'give') delete n.farm }) })).toContain('a harvest is picked and never used')
  })
  it('names where every deed lives, and lists every farm act', () => {
    expect(FARM_ACTS.filter(a => !DEEDS.some(d => d.quest === a))).toEqual([])
    expect(DEEDS.filter(d => d.quest && !VERBS.includes(d.quest) && !(FARM_ACTS as readonly string[]).includes(d.quest))).toEqual([])
    for (const d of DEEDS) if (d.source.startsWith('src/')) expect(existsSync(d.source.split(' ')[0]), d.source).toBe(true)
  })
  it('works any plot of the homestead, and only where the seed is', () => {
    const last = HOMESTEAD_PLOTS - 1, to = (s: State, bed: number) => { const r = act(g, s, view(g, s).choices[0]?.id, on(0), bed); expect(r.why).toBeUndefined(); return r.state }
    let s = run(initial(g), {}, at('farm.till'))
    s = clearPlot(s, last); expect(s.player.cleared).toEqual([last])
    expect(plotWhy(g, s, HOMESTEAD_PLOTS, on(0))).toBe('That slot is off the field')
    s = to(s, last); expect(s.at).toBe('farm.plant')
    expect(plotWhy(g, s, 3, on(0))).toBe('Dig this plot first')
    s = to(s, last); expect(s.plot).toBe(last)
    expect(plotWhy(g, s, 3, on(0))).toBe('Your seed is in another plot')
    expect(to(s, last).player.farm.slots[last].plant!.tendedDays).toBe(1)
  })
  it('refuses a map with a part missing, and turns with no map', () => {
    const q = structuredClone(g); q.polarity!.poles[0].warnings = []
    expect(check(q)).toContain('the keep pole has no warnings')
    delete q.polarity
    expect(check(q)).toContain('this quest turns a polarity without holding its map')
  })
})

describe('the trail and the gate', () => {
  const written = trailJson as unknown as Quest, t = compile(written)
  const run = (picks: Record<string, string>) => { let s = initial(t); for (let i = 0; i < 80 && !view(t, s).end; i++) { const r = act(t, s, picks[s.at] ?? view(t, s).choices[0]?.id, on(0)); expect(r.why).toBeUndefined(); s = r.state } expect(view(t, s).end).toBe(true); return s }
  const last = (picks: Record<string, string>) => { const s = run({ 'gate.cleanUp': 'growUp', 'road.cleanUp': 'growUp', gate: 'cleanUp', road: 'cleanUp', ...picks }); return s }
  it('stands on people both worlds hold', () => {
    expect(check(written, trailVillage as never)).toEqual([])
    expect(check(written, trailCommons as never)).toEqual([])
  })
  it('opens the shared way only to a player who heard both people out', () => {
    let s = initial(t); const seen: string[][] = []
    for (let i = 0; i < 80 && s.at !== 'choose'; i++) s = act(t, s, view(t, s).choices.some(c => c.id === 'leave') ? 'leave' : view(t, s).choices[0]?.id, on(0)).state
    seen.push(view(t, s).choices.map(c => c.label)); expect(seen[0].join()).not.toContain('Share the pods')
  })
  it('leaves the trail the way the player left it', () => {
    const ends = new Set<string>()
    for (const pick of view(t, (() => { let s = initial(t); for (let i = 0; i < 80 && s.at !== 'choose'; i++) s = act(t, s, view(t, s).choices[0]?.id, on(0)).state; return s })()).choices.filter(c => /^Give/.test(c.label))) {
      const s = last({ choose: pick.id }); ends.add(String(standing(t, s).find(e => e.trail)?.trail))
    }
    expect([...ends].sort()).toEqual(['dark', 'shut'])
  })
  const turn = (s: ReturnType<typeof run>) => s.player.turns.map(x => x.dir).join()
  it('lets a player walk round the bar from the first talk, and the mirror is mended without a side taken', () => {
    const s = run({ hail: 'round' })
    expect([s.vars.mirror, s.vars.heard, turn(s), s.player.farm.harvests.length]).toEqual(['mended', 'nobody', 'around', 0])
    expect(view(t, s).recap.map(r => r[1])).toContain('Nobody. You went round')
    expect(standing(t, s)).toEqual(expect.arrayContaining([{ trail: 'belled' }, { repair: true }]))
  })
  it('makes the player who went round answer for it, and remembers the answer', () => {
    const sorry = view(t, run({ hail: 'round', 'after.round': 'sorry' })).line, again = view(t, run({ hail: 'round', 'after.round': 'again' })).line
    expect(sorry).toContain('Ring it'); expect(again).toContain('limps')
  })
  it('mends the mirror whichever side wins, and a side only changes the work and who stands there', () => {
    const gathers = (picks: Record<string, string>) => { let s = initial(t), n = 0; for (let i = 0; i < 90 && !view(t, s).end; i++) { if (/^Gather/.test(view(t, s).act || '')) n++; s = act(t, s, picks[s.at] ?? view(t, s).choices[0]?.id, on(0)).state } expect(s.vars.mirror).toBe('mended'); return n }
    const heard = { 'gate.cleanUp': 'growUp', 'road.cleanUp': 'growUp', gate: 'cleanUp', road: 'cleanUp', 'gate.growUp': 'help', 'road.growUp': 'help', choose: 'cleanUp', 'choose.cleanUp': 'growUp', 'choose.growUp': 'share' }
    expect([gathers({ hail: 'round' }), gathers({ ...heard, choose: 'gate' }), gathers({ ...heard, choose: 'road' }), gathers(heard)]).toEqual([4, 3, 3, 2])
  })
  it('refuses a story where taking a side is the only way on, or where it can end early', () => {
    const shut = structuredClone(written); for (const n of shut.nodes) n.choices = n.choices?.filter(c => c.turn !== 'around')
    shut.nodes = shut.nodes.filter(n => !['hedge.round', 'mirror.voice.round', 'after.round'].includes(n.id)); shut.nodes.find(n => n.id === 'mirror.repair')!.toIf = []
    expect(check(shut)).toContain('a player who takes no side cannot reach mirror.repair')
    const early = structuredClone(written); early.nodes.find(n => n.id === 'hedge.round')!.to = 'end'
    expect(check(early)).toContain('a player can finish at end without mirror.repair')
  })
  it('puts what was gathered back on the player when a save opens half way', () => {
    let s = initial(t); for (let i = 0; i < 20 && s.at !== 'crystal.one'; i++) s = act(t, s, s.at === 'hail' ? 'round' : view(t, s).choices[0]?.id, on(0)).state
    s = act(t, s, undefined, on(0)).state
    expect(standing(t, s).filter(e => e.gather).map(e => e.gather)).toEqual(['resin', 'resin', 'crystal'])
  })
  it('answers the player: how they came, what they asked first, and how they left', () => {
    const hear = (s: State, ...ids: string[]) => { for (const id of ['go', ...ids]) s = act(t, s, id, on(0)).state; return view(t, s).line }
    const p = newPlayer(), known = { ...p, finished: ['orientation-ch1'] }
    expect(hear(initial(t, known))).toContain('You again'); expect(hear(initial(t, p))).toContain('New face')
    expect(hear(initial(t), 'quiet', 'cleanUp')).not.toBe(hear(initial(t), 'quiet', 'openUp', 'cleanUp'))
    expect(hear(initial(t), 'quiet', 'leave')).not.toBe(hear(initial(t), 'quiet', 'cleanUp', 'growUp', 'help'))
  })
  it('refuses a person with no voice, a line in the wrong voice, and a meeting that ignores the player', () => {
    const broken = (f: (q: Quest) => void) => { const q = structuredClone(written); f(q); return check(q).join('\n') }
    const gate = (q: Quest) => q.scenes!.find(s => s.id === 'gate')!
    expect(broken(q => { delete q.polarity!.poles[0].voice })).toContain('watch has no voice')
    expect(broken(q => { gate(q).openUp.line = 'Perhaps we could sit, darling.' })).toContain('never says "darling"')
    expect(broken(q => { gate(q).openUp.line = 'Shutting that gate on a full count is the best minute of my day.' })).toContain('stops at 12')
    expect(broken(q => { delete gate(q).wakeUp.lineIf })).toContain('gate greets every player the same way')
    expect(broken(q => { for (const b of ['openUp', 'cleanUp', 'growUp'] as const) delete gate(q)[b].lineIf })).toContain('whatever was asked first')
    expect(broken(q => { delete q.nodes.find(n => n.id === 'gate.part')!.lineIf })).toContain('parts the same way')
    expect(broken(q => { q.remembers!.grove = 'grove-workshop' })).toContain('remembers grove and nobody speaks of it')
  })
  it('passes every line Wendell passed, in the voice it belongs to', () => {
    expect(Object.keys(VOICES)).toHaveLength(6)
    for (const v of Object.values(VOICES)) {
      expect(v.passed.flatMap(l => lineFaults(v, l)), v.id).toEqual([])
      expect(v.passed.filter(l => hasHabit(v, l)).length / v.passed.length, v.id).toBeGreaterThanOrEqual(0.8)
    }
  })
  it('carries what happened in another story into this one', () => {
    const p = newPlayer(), turned = (dir: 'up' | 'recover' | 'around') => ({ ...p, turns: [{ quest: 'orientation-ch1', node: 'x', choice: 'y', dir }] })
    expect([p, turned('up'), turned('recover'), turned('around')].map(x => initial(t, x).vars['was.walk'])).toEqual([undefined, 'up', 'mended', 'around'])
  })
})
