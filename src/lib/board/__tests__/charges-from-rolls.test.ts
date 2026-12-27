import { describe, expect, it } from 'vitest'
import { STATE } from '@/lib/lantern/engine'
import { CHANNEL_OF_WORD, chargesFromRolls, chargesMatchRolls, type RolledFace } from '../charges-from-rolls'
import faces from './fixtures/moves/oracle-faces-001.json'

// oracle-faces-001.json is a copy of src/lib/self-allyship/oracle/faces-001.json from PR #1323 (draft).
// When #1323 merges, import the faces from there and delete the copy.
const FACES = faces as unknown as (RolledFace & { id: string })[]

const face = (...g: [string, string, string]) => ({ grammar: g }) as unknown as RolledFace

describe('chargesFromRolls (board row ou-roll-to-vectors-1, two rolls)', () => {
  it('gives q2 Poignance and q4 Frustration for the packet example (case 19)', () => {
    const r = chargesFromRolls(face('Peace', 'Wonder', 'Poignance'), face('Triumph', 'Peace', 'Wonder'))
    expect(r.q2.feeling).toBe('Poignance')
    expect(r.q4.feeling).toBe('Frustration')
    expect(r.q4.channel).toBe('fire')
  })

  it('reads the face set: 20 faces, every grammar word has a channel', () => {
    expect(FACES).toHaveLength(20)
    for (const f of FACES) for (const w of f.grammar) expect(CHANNEL_OF_WORD[w]).toBeDefined()
  })

  it('every face as the present roll gives its source channel\'s dissatisfied state (case 20)', () => {
    for (const f of FACES) {
      const { q4 } = chargesFromRolls(FACES[0], f)
      expect(q4.feeling).toBe(STATE[CHANNEL_OF_WORD[f.grammar[0]]][0])
    }
  })

  it('every face as the desired roll gives its destination (case 20)', () => {
    for (const f of FACES) {
      const { q2 } = chargesFromRolls(f, FACES[0])
      expect(q2.feeling).toBe(f.grammar[2])
    }
  })

  it('keeps the die\'s word Wonder and records the contract name beside it', () => {
    const { q2 } = chargesFromRolls(face('Peace', 'Bliss', 'Wonder'), face('Peace', 'Bliss', 'Wonder'))
    expect(q2.feeling).toBe('Wonder')
    expect(q2.contractName).toBe('Excitement')
    expect(chargesFromRolls(face('Peace', 'Bliss', 'Peace'), face('Peace', 'Bliss', 'Peace')).q2.contractName).toBeUndefined()
  })

  it('the two rolls are independent: the present roll\'s destination and the desired roll\'s source are not read', () => {
    const a = chargesFromRolls(face('Bliss', 'Bliss', 'Triumph'), face('Wonder', 'Peace', 'Peace'))
    const b = chargesFromRolls(face('Peace', 'Peace', 'Triumph'), face('Wonder', 'Bliss', 'Bliss'))
    expect(a).toEqual(b)
    expect(a.q2.feeling).toBe('Triumph')
    expect(a.q4.feeling).toBe('Anxiety')
  })

  it('refuses a claimed q2 or q4 that does not match the rolls (case 21)', () => {
    const d = face('Peace', 'Wonder', 'Poignance')
    const p = face('Triumph', 'Peace', 'Wonder')
    expect(chargesMatchRolls({ q2: 'Poignance', q4: 'Frustration' }, d, p)).toBe(true)
    expect(chargesMatchRolls({ q2: 'poignance', q4: 'frustration' }, d, p)).toBe(true)
    expect(chargesMatchRolls({ q2: 'Wonder', q4: 'Frustration' }, d, p)).toBe(false)
    expect(chargesMatchRolls({ q2: 'Poignance', q4: 'Triumph' }, d, p)).toBe(false)
  })

  it('throws on a word the die does not write, never guesses', () => {
    expect(() => chargesFromRolls(face('Peace', 'Peace', 'Joy'), face('Peace', 'Peace', 'Peace'))).toThrow()
  })
})
