/**
 * One test replays the Workshop fixture through the Garden and Lantern adapters and asserts both surfaces see the same
 * applicable moves and the same outcome (shared-bar-cultivation T008).
 */
import { describe, expect, it } from 'vitest'
import { replay, applicableMoves, publicView, elementOfFeeling } from '../index'
import { WORKSHOP_BAR_ID, WORKSHOP_TENDING, workshopRefinement } from '../fixtures'
import { plantTriadFromSession, elementsFromStored } from '../../../garden/cultivation-adapter'
import { elementsFromRead, lanternSentence } from '../../../lantern/cultivation-adapter'
import { unpackRead, FEEL_NOW, FEEL_WANT } from '../../../lantern/unpack-read'
import { EA_SEP } from '../../../garden/plant'

const run = (outcome: 'shift_confirmed' | 'no_shift') => {
  const step = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement(outcome)])
  if (!step.ok) throw new Error(step.refusal)
  return step.session
}
const ids = (ms: { id: string }[]) => ms.map((m) => m.id).sort()

describe('Garden adapter', () => {
  it('turns the Workshop session into planting input with the contract\'s element names', () => {
    const t = plantTriadFromSession(run('shift_confirmed'))
    expect(t).toEqual({
      experienceIntent: 'A workshop where people make something they are proud of.',
      dissatisfaction: ['Anxiety', 'Despair', 'Frustration'],
      satisfaction: ['Triumph', 'Bliss'],
    })
  })
  it('gives nothing before there is an intent and both feeling picks', () => {
    const s = replay(WORKSHOP_BAR_ID, WORKSHOP_TENDING.slice(0, 3))
    expect(s.ok && plantTriadFromSession(s.session)).toBeNull()
  })
})

describe('Lantern hands read from the contract', () => {
  it('puts "blissful" under Wood with Bliss, not Water (audit drift 1)', () => {
    expect(FEEL_WANT.wood).toContain('blissful')
    expect(FEEL_WANT.water).toEqual(['poignant'])
    expect(elementOfFeeling('blissful', 'satisfied')).toBe('wood')
    expect(unpackRead('I want to feel blissful').feel_want).toEqual(['blissful'])
  })
  it('keeps every feeling word on the element the contract names', () => {
    for (const [c, ws] of Object.entries(FEEL_NOW)) for (const w of ws) expect(elementOfFeeling(w, 'dissatisfied')).toBe(c)
    for (const [c, ws] of Object.entries(FEEL_WANT)) for (const w of ws) expect(elementOfFeeling(w, 'satisfied')).toBe(c)
  })
})

describe('the same cultivation on both surfaces', () => {
  const session = run('shift_confirmed')

  it('Garden and Lantern each find the moves the contract found, and the session\'s outcome stands', () => {
    // Garden: write the triad as a planted BAR stores it, read it back as elements.
    const triad = plantTriadFromSession(session)!
    const stored = {
      dissatisfaction: triad.dissatisfaction.join(EA_SEP),
      satisfaction: triad.satisfaction.join(EA_SEP),
    }
    const garden = {
      current: elementsFromStored(stored.dissatisfaction, 'dissatisfied'),
      desired: elementsFromStored(stored.satisfaction, 'satisfied'),
    }
    // Lantern: say the feelings in its words, let the table hear them.
    const lantern = elementsFromRead(unpackRead(lanternSentence(session)))

    const contract = session.derived.applicable
    expect(contract.length).toBeGreaterThan(0)
    expect(ids(applicableMoves(garden))).toEqual([...contract].sort())
    expect(ids(applicableMoves(lantern))).toEqual([...contract].sort())

    // The outcome is the player's own answer, the same wherever it is read.
    const view = publicView(session)
    expect(view.outcome).toBe('shift_confirmed')
    expect(view.chosenMove).toBe('water_wood')
    expect(view.energyApplied).toBeGreaterThan(0)
  })

  it('no-shift applies no energy and is still a finished cultivation', () => {
    const v = publicView(run('no_shift'))
    expect(v.outcome).toBe('no_shift')
    expect(v.energyApplied).toBe(0)
    expect(v.phase).toBe('refined')
  })
})
