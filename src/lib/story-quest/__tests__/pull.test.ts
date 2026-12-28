import { describe, expect, it } from 'vitest'
import table from '../../quest-grammar/move-table.json'
import { copyHits } from '../../live/copy-gate'
import { checkPull, pullLines, routes, type Channel, type Pull } from '../pull'
import { VOICES } from '../voices'

const channels = table.channels.map(c => c.id as Channel)
const broken = (f: (p: Pull) => void, id = 'tea') => { const v = structuredClone(VOICES[id]); f(v.pull); return checkPull(v).join(' | ') }

describe('what a villager is trying to do to you', () => {
  it('holds for all six, with the states Wendell confirmed', () => {
    for (const v of Object.values(VOICES)) expect(checkPull(v)).toEqual([])
    expect(Object.fromEntries(Object.values(VOICES).map(v => [v.id, v.pull.favors.name]))).toEqual({ gate: 'Poignance', road: 'Excitement', tea: 'Bliss', joiner: 'Triumph', seed: 'Wonder', lamp: 'Peace' })
  })
  it('reaches every satisfied state from every channel in two turns', () => { for (const a of channels) for (const b of channels) expect(routes(a, b).length, `${a} to ${b}`).toBeGreaterThan(0) })
  it('refuses a villager with no favored state, and a line that makes no move', () => {
    expect(checkPull({ ...VOICES.tea, pull: undefined })).toEqual(['The Tea Keeper favors no satisfied state'])
    expect(broken(p => { p.favors.name = 'Triumph' })).toContain('not the satisfied state of joy')
    expect(broken(p => { p.plays[0].turns[0].move = 'cheer_up' })).toContain('makes no move in the table')
    expect(broken(p => { delete (p.plays[0].turns[0] as { move?: string }).move })).toContain('makes no move in the table')
    expect(broken(p => { p.plays[0].turns[1].move = 'water_wood' })).toContain('cannot start from fear')
    expect(broken(p => { p.plays[0].turns[1].move = 'metal_transcend' })).toContain('and not in Bliss')
    expect(broken(p => { p.plays.pop() })).toContain('needs one answer to a player who holds neutrality')
  })
  it('refuses catchphrases, naming the feeling, and making somebody pay for a no', () => {
    expect(broken(p => { for (const x of p.plays) x.turns[0].line += ' Darling.' })).toContain('leans on seasoning')
    expect(broken(p => { p.plays[1].turns[0].line = 'You feel lonely, that is all it is.' })).toContain('tells the player what they feel')
    expect(broken(p => { p.around!.declined = 'Suit yourself, sweetheart.' })).toContain('pay for turning them down')
  })
  it('gives leave only for a shape heard in a passed line, and only so often', () => {
    expect(broken(p => { p.speech = [] })).toContain('no leave to use "trailing and"')
    expect(broken(p => { p.speech[0].proof = 'I made this up, and it is mine.' })).toContain('a line Wendell never passed')
    expect(broken(p => { for (const x of p.plays) x.turns[1].line += ' Eat, and then talk.' })).toContain('leans on shapes the checker refuses')
    for (const v of Object.values(VOICES)) for (const l of [...v.passed, ...pullLines(v.pull).map(x => x[1])]) expect(copyHits('g/x.js', JSON.stringify(l)), l).toEqual([])
    expect(copyHits('g/x.js', '"You sit down, and then she pours the tea."')).toHaveLength(1)
  })
})
