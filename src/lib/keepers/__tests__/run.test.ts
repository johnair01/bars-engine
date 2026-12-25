import { describe, expect, it } from 'vitest'
import snapshot from '../commons.snapshot.json'
import { balance, FAULTS, HABITS, holesIn, RULES, runKeepers, type Commons } from '../run'

const commons = snapshot as Commons
const base = { commons, seed: 7, days: 30, rule: 'live', habit: 'mixed' } as const

describe('keepers farm with no screen', () => {
  it('one keeper takes a Commons step, plants it at home and tends it to a harvest', () => {
    const r = runKeepers({ ...base, keepers: ['npc-gate'], habit: 'steady' })
    expect(r.broke).toEqual([])
    expect(r.log[0]).toMatch(/npc-gate: took "What is this place\?" from the Commons, walked 11\.6 m to the home door, planted it/)
    expect(r.log).toContain('day 8 npc-gate: picked bar-steven-welcome-0')
  })

  it('replays from its seed, and another seed differs', () => {
    const o = { ...base, rule: 'both' } as const
    expect(runKeepers(o)).toEqual(runKeepers(o))
    expect(runKeepers({ ...o, seed: 8 }).keepers).not.toEqual(runKeepers(o).keepers)
  })

  it('opens a quest only when the one before it is done', () => {
    const { log } = runKeepers({ ...base, habit: 'practising' })
    const at = (s: string) => log.findIndex((l) => l.includes(s))
    expect(at('picked bar-steven-welcome-1')).toBeGreaterThan(-1)
    expect(at('took "What grows here?"')).toBeGreaterThan(at('picked bar-steven-welcome-1'))
  })

  it.each(FAULTS)('catches a planted fault: %s', (fault) => {
    expect(runKeepers({ ...base, fault }).broke.length).toBeGreaterThan(0)
  })

  it('holds under every rule and habit across seeds', () => {
    // balance throws on the first broken run.
    expect(balance(commons, 2, 20)).toHaveLength(RULES.length * HABITS.length)
  }, 30_000)

  it('blocks new ground for a keeper on 5 mana a day who waters first, since tilling costs 5', () => {
    const steady = (tillCost: number) => runKeepers({ ...base, rule: 'both', habit: 'steady', keepers: ['npc-road'], numbers: { tillCost } }).keepers[0]
    expect(steady(5).finished).toBeLessThan(steady(2).finished / 2)
  })
})

describe('what a lapse does to mana', () => {
  const mana = (rule: 'lifetime' | 'recent' | 'both') => {
    const days = runKeepers({ ...base, rule, habit: 'lapsing', keepers: ['npc-road'] }).keepers[0].manaByDay
    return { mid: days[14], last: days[29] }
  }
  it('stays under A, falls to the floor under B, and falls part way under C', () => {
    const [a, b, c] = [mana('lifetime'), mana('recent'), mana('both')]
    expect(a.last).toBeGreaterThanOrEqual(a.mid)
    expect(b.last).toBe(5)
    expect(c.last).toBeLessThan(c.mid)
    expect(c.last).toBeGreaterThan(5)
  })
})

describe('holes', () => {
  it('go away when the Commons gains the piece', () => {
    expect(holesIn(commons).some((h) => h.startsWith('The home door'))).toBe(true)
    const fixed = { ...commons, homeDoor: { ...commons.homeDoor, door: { to: 'home' } } }
    expect(holesIn(fixed).some((h) => h.startsWith('The home door'))).toBe(false)
  })
})
