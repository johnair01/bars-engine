import { describe, it, expect } from 'vitest'
import questJson from '../live/quest.json'
import village from '../live/village.binding.json'
import commons from '../live/commons.binding.json'
import groveJson from '../grove/quest.json'
import groveVillage from '../grove/village.binding.json'
import groveCommons from '../grove/commons.binding.json'
import { DAY_ONE_MANA, TILL_COST, WATER_COST, RECLEAR_COST, MIN_DAY_MANA, WEEDS_AFTER, MANA_PER_VIBEULON } from '../../between/farm'
import { act, basket, check, initial, newPlayer, pack, standing, start, unpack, view, wake, type Clock, type Quest, type State } from '../runner'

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
  schema: 'playable-quest-0.2', id: 'grove-fixture', version: '0.2.0', title: 'Fixture', start: 'ask', places: ['grove'], content: {},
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
    expect(s.player.farm.slots[s.beds[1]].plant!.ripe).toBe(false)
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
  const g = groveJson as unknown as Quest
  /** Every run of the story: each distinct state once. */
  const every = () => {
    const seen = new Set<string>(), ends: State[] = [], stack = [initial(g)]
    while (stack.length) {
      const s = stack.pop()!, key = JSON.stringify(s)
      if (seen.has(key)) continue
      seen.add(key)
      const v = view(g, s, 'the keeper')
      expect([v.line || '', v.cue, v.act || '', ...v.recap.flat()].join(' ')).not.toMatch(/undefined|null|\{\w*\}/)
      expect(JSON.stringify(unpack(g, pack(s)))).toBe(key)
      if (v.end) { ends.push(s); continue }
      if (view(g, s).line && !view(g, s).act) expect(v.choices.length).toBeGreaterThan(0)
      for (const id of v.choices.length ? v.choices.map(c => c.id) : [undefined]) { const r = act(g, s, id, on(0)); expect(r.why).toBeUndefined(); expect(r.state).not.toBe(s); stack.push(r.state) }
    }
    return ends
  }
  const walk = (s: State, picks: Record<string, string>, t = on(0)) => { for (let i = 0; i < 60 && !view(g, s).end; i++) { const r = act(g, s, picks[s.at] ?? view(g, s).choices[0]?.id, t); expect(r.why).toBeUndefined(); s = r.state } expect(view(g, s).end).toBe(true); return s }

  it('is whole in both worlds', () => { expect(check(g, groveVillage)).toEqual([]); expect(check(g, groveCommons)).toEqual([]) })
  it('ends every run with both people glad and one harvest given', () => {
    const ends = every()
    expect(ends.length).toBeGreaterThan(10)
    for (const s of ends) {
      expect(s.vars.grove).toBe('whole')
      expect(s.player.farm.harvests).toHaveLength(1)
      expect(s.player.farm.harvests[0]).toMatchObject({ vibeulon: 1, quests: ['grove-workshop'] })
      const dirs = s.player.turns.map(t => t.dir)
      expect(dirs).toEqual(s.vars.way === 'up' ? ['up'] : ['down', 'recover'])
    }
    expect(new Set(ends.map(s => s.vars.way))).toEqual(new Set(['up', 'down']))
  })
  it('offers the choice both accept only to a player who asked both people', () => {
    const half = play(g, act(g, act(g, initial(g), 'keep', on(0)).state, 'go', on(0)).state, at('choose.look'))
    expect(view(g, half).choices.map(c => c.id)).toEqual(['cut', 'close'])
    expect(act(g, half, 'fit', on(0)).state).toBe(half)
    expect(view(g, play(g, initial(g), at('choose.look'))).choices[0].id).toBe('fit')
  })
  it('gives the player the seed of the side they left out', () => {
    expect(walk(initial(g), { 'grove.lean': 'keep' }).player.farm.harvests[0].fromBarId).toBe('bar-build-one-small-bench')
    expect(walk(initial(g), { 'grove.lean': 'build' }).player.farm.harvests[0].fromBarId).toBe('bar-tend-one-old-tree')
    expect(walk(initial(g), { 'choose.look': 'cut' }).player.farm.harvests[0].fromBarId).toBe('bar-tend-one-old-tree')
    expect(walk(initial(g), { 'choose.look': 'close' }).player.farm.harvests[0].fromBarId).toBe('bar-build-one-small-bench')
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
  it('refuses a map with a part missing, and turns with no map', () => {
    const q = structuredClone(g); q.polarity!.poles[0].warnings = []
    expect(check(q)).toContain('the keep pole has no warnings')
    delete q.polarity
    expect(check(q)).toContain('a choice turns a polarity and the quest holds no polarity map')
  })
})
