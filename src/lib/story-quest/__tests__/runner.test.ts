import { describe, it, expect } from 'vitest'
import questJson from '../live/quest.json'
import village from '../live/village.binding.json'
import commons from '../live/commons.binding.json'
import groveJson from '../grove/quest.json'
import groveVillage from '../grove/village.binding.json'
import groveCommons from '../grove/commons.binding.json'
import { DAY_ONE_MANA, TILL_COST, WATER_COST, RECLEAR_COST, MIN_DAY_MANA, WEEDS_AFTER, MANA_PER_VIBEULON } from '../../between/farm'
import { act, basket, check, clearPlot, compile, HOMESTEAD_PLOTS, initial, vibeulons, plotWhy, newPlayer, pack, standing, start, unpack, view, wake, type Clock, type Quest, type State } from '../runner'

const quest = questJson as unknown as Quest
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
    const picked = play(quest, initial(quest), at('home.give'))
    expect(basket(picked.player)).toHaveLength(1)
    const end = play(quest, picked, s => view(quest, s).end), f = end.player.farm
    expect(f.mana).toBe(DAY_ONE_MANA - 3 * TILL_COST - WATER_COST)
    expect(f.harvests[0]).toMatchObject({ fromBarId: 'bar-first-walk', vibeulon: 1, quests: ['orientation-ch1'] })
    expect(f.harvests[0].notes[0].line).toBe('Carrying the seed')
    expect(end.done).toHaveLength(quest.stops.length)
    expect(end.player.finished).toEqual(['orientation-ch1'])
    expect(f.budget).toEqual({ day: on(0).today, minted: 1 })
  })
  it('the plant is not full before the walk is done', () => {
    const s = play(quest, initial(quest), at('harvest.ripen'))
    expect(s.player.farm.slots[s.plot!].plant!.ripe).toBe(false)
  })
  it('a player who stays away meets the weeds first, then carries on', () => {
    const left = play(quest, initial(quest), at('harvest.ripen')), back = start(quest, pack(left), on(WEEDS_AFTER))
    expect(back.at).toBe('farm.weeds')
    const cleared = act(quest, back, 'rest', on(WEEDS_AFTER))
    expect(cleared.state.at).toBe('harvest.ripen')
    expect(cleared.state.player.farm.mana).toBe(MIN_DAY_MANA - RECLEAR_COST)
    expect(view(quest, play(quest, cleared.state, s => view(quest, s).end, on(WEEDS_AFTER))).end).toBe(true)
  })
  it('weeds that come while the page is open stop the act and clear the same way', () => {
    const r = act(quest, play(quest, initial(quest), at('harvest.ripen')), 'seed', on(5))
    expect(r.state.at).toBe('farm.weeds')
    expect(r.effects).toEqual([{ weeds: true }])
  })
  it('weeds before the first watering clear and lead on', () => {
    const s = start(quest, pack(play(quest, initial(quest), at('farm.water'))), on(4))
    expect(s.at).toBe('farm.weeds')
    play(quest, s, x => view(quest, x).end, on(4))
  })
  it('says why when the farm refuses, and changes nothing', () => {
    const p = newPlayer(); p.farm.mana = 0
    const s = play(quest, initial(quest, p), at('farm.till')), r = act(quest, s, undefined, on(0))
    expect(r.why).toBe('Tilling needs more mana than you have')
    expect(r.state.at).toBe('farm.till'); expect(r.effects).toEqual([])
  })
  it('can be walked again by the same player on the same soil', () => {
    const once = play(quest, initial(quest), s => view(quest, s).end)
    const twice = play(quest, initial(quest, once.player), s => view(quest, s).end)
    expect(twice.player.farm.harvests).toHaveLength(2)
    expect(twice.player.farm.mana).toBe(once.player.farm.mana - WATER_COST)
    expect(wake(quest, twice, on(1)).player.farm.mana).toBe(2 * MANA_PER_VIBEULON)
  })
  it('rebuilds the world from a save at every step', () => {
    let s = initial(quest)
    while (!view(quest, s).end) { expect(start(quest, pack(s), on(0)).at).toBe(s.at); standing(quest, s); s = act(quest, s, view(quest, s).choices[0]?.id, on(0)).state }
    expect(standing(quest, s)).toContainEqual({ give: true })
  })
})

describe('one player across quests, and the turns of a polarity', () => {
  it('hides and refuses a choice that is not earned', () => {
    const s = initial(grove)
    expect(view(grove, s).choices.map(c => c.id)).toEqual(['clear'])
    expect(act(grove, s, 'both', on(0)).state).toBe(s)
  })
  it('a harvest carried from the first walk opens it', () => {
    const save = pack(play(quest, initial(quest), at('home.give')))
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
  it('ignores a damaged save', () => { expect(start(quest, 'zzz', on(0)).at).toBe(quest.start) })
})

describe('the grove and the workshop', () => {
  const written = groveJson as unknown as Quest, g = compile(written)
  /** Every run of the story: each distinct state once. */
  const every = () => {
    const seen = new Set<string>(), saved = new Set<string>(), ends: State[] = [], stack = [initial(g)]
    while (stack.length) {
      const s = stack.pop()!, key = JSON.stringify({ ...s, vars: Object.entries(s.vars).sort() }) // the order questions were asked in does not matter
      if (seen.has(key)) continue
      seen.add(key)
      const v = view(g, s, 'the keeper')
      expect([v.line || '', v.cue, v.act || '', ...v.recap.flat()].join(' ')).not.toMatch(/undefined|null|\{\w*\}/)
      if (!saved.has(s.at)) { saved.add(s.at); expect(unpack(g, pack(s))).toEqual(JSON.parse(JSON.stringify(s))) }
      if (v.end) { ends.push(s); continue }
      if (view(g, s).line && !view(g, s).act) expect(v.choices.length).toBeGreaterThan(0)
      for (const id of v.choices.length ? v.choices.map(c => c.id) : [undefined]) { const r = act(g, s, id, on(0)); expect(r.why).toBeUndefined(); expect(r.state).not.toBe(s); stack.push(r.state) }
    }
    return ends
  }
  const run = (s: State, picks: Record<string, string>, until: (s: State) => boolean, t = on(0)) => { for (let i = 0; i < 60 && !until(s); i++) { const r = act(g, s, picks[s.at] ?? view(g, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); s = r.state } expect(until(s)).toBe(true); return s }
  const walk = (s: State, picks: Record<string, string>, t = on(0)) => { for (let i = 0; i < 60 && !view(g, s).end; i++) { const r = act(g, s, picks[s.at] ?? view(g, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); s = r.state } expect(view(g, s).end).toBe(true); return s }

  it('is whole in both worlds', () => { expect(check(g, groveVillage)).toEqual([]); expect(check(g, groveCommons)).toEqual([]) })
  it('ends every run with both people glad and one harvest given', () => {
    const ends = every()
    expect(ends.length).toBeGreaterThan(10)
    for (const s of ends) {
      expect(s.vars.grove).toBe('whole')
      expect(s.player.farm.harvests).toHaveLength(1)
      expect(s.player.farm.harvests[0]).toMatchObject({ vibeulon: 1, quests: ['grove-workshop'] })
      expect(vibeulons(s.player)).toBe(s.vars.way === 'up' ? 2 : 1)
      expect(s.player.farm.budget!.minted).toBe(vibeulons(s.player))
      const dirs = s.player.turns.map(t => t.dir)
      expect(dirs).toEqual(s.vars.way === 'up' ? ['up'] : ['down', 'recover'])
    }
    expect(new Set(ends.map(s => s.vars.way))).toEqual(new Set(['up', 'down']))
  })
  it('offers the choice both accept only to a player who asked both people', () => {
    const rushed = run(initial(g), { tea: 'leave', joiner: 'leave' }, at('choose'))
    expect(view(g, rushed).choices.map(c => c.id)).toEqual(['openUp', 'cleanUp', 'cut', 'close'])
    const asked = act(g, rushed, 'cleanUp', on(0)).state
    expect(view(g, asked).choices.map(c => c.id)).toEqual(['openUp', 'cut', 'close'])
    expect(act(g, asked, 'fit', on(0)).state).toBe(asked)
    const heard = run(initial(g), {}, at('choose.cleanUp'))
    expect(view(g, heard).choices.map(c => c.id)).toEqual(['growUp', 'cut', 'close'])
    expect(view(g, act(g, heard, 'growUp', on(0)).state).choices.map(c => c.id)).toEqual(['fit', 'cut', 'close'])
  })
  it('gives the player the seed of the side they left out', () => {
    expect(walk(initial(g), { hail: 'keep' }).player.farm.harvests[0].fromBarId).toBe('bar-build-one-small-bench')
    expect(walk(initial(g), { hail: 'build' }).player.farm.harvests[0].fromBarId).toBe('bar-tend-one-old-tree')
    expect(walk(initial(g), { choose: 'cut' }).player.farm.harvests[0].fromBarId).toBe('bar-tend-one-old-tree')
    expect(walk(initial(g), { choose: 'close' }).player.farm.harvests[0].fromBarId).toBe('bar-build-one-small-bench')
  })
  it('carries the player and the farm over from the first walk', () => {
    const first = play(quest, initial(quest), s => view(quest, s).end)
    const s = walk(start(g, pack(first), on(0)), {})
    expect(s.player.finished).toEqual(['orientation-ch1', 'grove-workshop'])
    expect(s.player.farm.harvests).toHaveLength(2)
    expect(s.player.farm.mana).toBe(first.player.farm.mana - WATER_COST)
  })
  it('works days later, with weeds on the way', () => {
    const left = play(g, initial(g), at('harvest.ripen')), back = start(g, pack(left), on(9))
    expect(back.at).toBe('farm.weeds')
    walk(back, {}, on(9))
    const first = play(quest, initial(quest), s => view(quest, s).end)
    walk(start(g, pack(first), on(6)), {}, on(6))
  })
  it('meets each person in the order of the five moves', () => {
    let s = act(g, initial(g), 'keep', on(0)).state
    const open = () => view(g, s).choices.map(c => c.id)
    expect(open()).toEqual(['openUp', 'cleanUp', 'leave'])
    s = act(g, s, 'cleanUp', on(0)).state; expect(open()).toEqual(['openUp', 'growUp', 'leave'])
    s = act(g, s, 'growUp', on(0)).state; expect(open()).toEqual(['openUp', 'look', 'leave'])
    s = act(g, s, 'openUp', on(0)).state; expect(open()).toEqual(['look', 'leave'])
    s = act(g, s, 'look', on(0)).state; expect(s.vars['tea.showUp']).toBe('yes')
    expect(act(g, s, 'on', on(0)).state.at).toBe('joiner')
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
    expect(broken(q => { q.scenes![1].leave!.to = 'choose'; q.scenes![1].showUp[0].to = 'choose' })).toContain('choose is a third talk in a row')
    expect(broken(q => { q.scenes!.shift(); q.nodes.forEach(n => n.choices?.forEach(c => { if (c.to === 'tea') c.to = 'joiner' })) })).toContain('the keep pole has no scene with its person')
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
