import { describe, expect, it } from 'vitest'
import { qualifyRequirementClaims } from '../requirement-source'

describe('requirement source qualification', () => {
  const source = {
    moveNeeds: ['shows', 'reached (planted, watered, ripened, picked)'],
    ticketDone: 'Qualify art direction and specification; verify actual mobile tap counts.',
  }

  it('keeps move, ticket and work requirements in their own scope', () => {
    expect(qualifyRequirementClaims(source, [
      { scope: 'move', text: 'shows' },
      { scope: 'ticket', text: 'actual mobile tap counts' },
      { scope: 'work', text: 'A check result or an https link' },
    ])).toMatchObject([
      { supported: true, source: 'next_move.needs' },
      { supported: true, source: 'ticket.contract.done' },
      { supported: true, source: 'work_finish.evidence' },
    ])
  })

  it('does not promote an agent phrase or a different scope into a gate', () => {
    expect(qualifyRequirementClaims(source, [
      { scope: 'move', text: 'witnessed result' },
      { scope: 'move', text: 'practiceWitness' },
      { scope: 'move', text: 'actual mobile tap counts' },
      { scope: 'ticket', text: 'shows' },
      { scope: 'work', text: 'evidence.check' },
    ])).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'witnessed result', supported: false, source: null }),
      expect.objectContaining({ text: 'practiceWitness', supported: false, source: null }),
    ]))
    expect(qualifyRequirementClaims(source, [
      { scope: 'move', text: 'actual mobile tap counts' },
      { scope: 'ticket', text: 'shows' },
      { scope: 'work', text: 'evidence.check' },
    ]).every(x => !x.supported)).toBe(true)
  })

  it('requires exact source wording and does not infer semantics from a quote', () => {
    expect(qualifyRequirementClaims(source, [
      { scope: 'ticket', text: 'mobile proof' },
      { scope: 'ticket', text: 'art' },
      { scope: 'move', text: 'reached' },
    ]).every(x => !x.supported)).toBe(true)
  })
})
