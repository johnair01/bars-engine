import { describe, expect, it } from 'vitest'
import snapshot from '../commons.snapshot.json'
import { readTicket, type Call } from '../board-read'
import { movesFrom, replayTicket, type RealTicket } from '../replay'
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

describe('a keeper replays a real ticket', () => {
  // The moves of ticket cmy25d9ug0qz19o99tf8aoq9o as the board logged them, all inside twelve minutes.
  const day = '2026-12-25'
  const m = (move: string, at: string, frame = 'root') => ({ move, frame, at: `${at}:00.000Z` }) as RealTicket['moves'][number]
  const real: RealTicket = {
    id: 'cmy25d9ug0qz19o99tf8aoq9o', title: 'Every NPC has its own farm', state: 'done', doneAt: `${day}T23:40:04.417Z`,
    moves: [m('wakeUp', `${day}T23:27`), m('openUp', `${day}T23:28`), m('growUp', `${day}T23:30`), m('showUp', `${day}T23:39`)],
  }
  const open = { ...real, state: 'ready', doneAt: null }

  it('ends picked when the ticket is done, and says which watering the farm refused', () => {
    const r = replayTicket(real, day)
    expect(r).toMatchObject({ ending: 'picked', matches: true, broke: [] })
    expect(r.refused).toEqual([{ day, what: 'Grow Up on ticket:cmy25d9ug0qz19o99tf8aoq9o', why: 'Watered today' }])
  })
  it('stays ripe on the plant when it was shown and not closed', () => {
    expect(replayTicket(open, day)).toMatchObject({ ending: 'ripe', matches: true })
  })
  it('stays growing before Show Up, and weeds cover it when nobody comes back', () => {
    const early = { ...open, moves: open.moves.slice(0, 2) }
    expect(replayTicket(early, day)).toMatchObject({ ending: 'growing', matches: true })
    expect(replayTicket(early, '2026-12-28')).toMatchObject({ ending: 'weeded', matches: true })
    const back = replayTicket({ ...early, moves: [...early.moves, m('showUp', '2026-12-29T10:00')] }, '2026-12-29')
    expect(back).toMatchObject({ ending: 'ripe', broke: [] })
  })
  it('breaks when a ticket closed with no Show Up, or has nothing to plant', () => {
    expect(replayTicket({ ...real, moves: real.moves.slice(0, 1) }, day).broke[0]).toMatch(/closed with no Show Up/)
    expect(replayTicket({ ...real, moves: [] }, day)).toMatchObject({ ending: 'never planted', matches: false })
  })
  it('gives a child frame its own BAR and leaves the ticket BAR alone', () => {
    const r = replayTicket({ ...open, moves: [...open.moves, m('wakeUp', `${day}T23:50`, 'bar:child'), m('showUp', `${day}T23:55`, 'bar:child')] }, day)
    expect(r.ending).toBe('ripe')
    expect(r.log).toContain(`${day} picked bar:child`)
  })

  const record = (ticket: string, move: string, at?: string) => ({ provenance: { rules: 'npg-15/1', source: 'log_move', ticket, move, at, record: { move } } })
  it('reads only this ticket\'s moves, in time order', () => {
    const got = movesFrom('t1', { b: record('t1', 'openUp', '2026-12-25T02:00:00Z'), a: record('t1', 'wakeUp', '2026-12-25T01:00:00Z'), c: record('t2', 'showUp', '2026-12-25T03:00:00Z') })
    expect(got.map((x) => x.move)).toEqual(['wakeUp', 'openUp'])
    expect(() => movesFrom('t1', { a: record('t1', 'wakeUp') })).toThrow(/no readable time/)
  })
  it('refuses to replay when moves may be missing', async () => {
    const board = (hits: number, docs: Record<string, unknown>): Call => async (tool) =>
      tool === 'read_ticket' ? { ticket: { title: 'T', state: 'ready' } }
        : tool === 'find_records' ? { results: Array.from({ length: hits }, (_, i) => ({ docId: `move-t1-${i}` })) } : { docs }
    await expect(readTicket('t1', board(100, {}))).rejects.toThrow(/or more/)
    await expect(readTicket('t1', board(1, {}))).rejects.toThrow(/did not answer/)
    expect((await readTicket('t1', board(1, { 'move-t1-0': record('t1', 'wakeUp', '2026-12-25T01:00:00Z') }))).moves).toHaveLength(1)
  })
})
