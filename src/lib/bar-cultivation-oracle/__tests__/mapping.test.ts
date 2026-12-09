import { describe, it, expect } from 'vitest'
import { ORACLE_FACES } from '../faces'
import { checkFace, moveBetween } from '../mapping'
import { SATISFIED_NAME, elementForSatisfiedName } from '../terms'

describe('terminology: Wonder vs Excitement', () => {
  it('stores one element and accepts every spelling', () => {
    expect(elementForSatisfiedName('Wonder')).toBe('metal')
    expect(elementForSatisfiedName('Excitement')).toBe('metal')
    expect(elementForSatisfiedName('Wonder-Excitement')).toBe('metal')
    expect(SATISFIED_NAME.metal).toBe('Wonder-Excitement')
  })
})

describe('provisional d20 mapping check (reads, never canonizes)', () => {
  it('has twenty faces, ids unique, face numbers 1-20', () => {
    expect(ORACLE_FACES).toHaveLength(20)
    expect(new Set(ORACLE_FACES.map((f) => f.id)).size).toBe(20)
    expect(ORACLE_FACES.map((f) => f.face)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })
  it('every step between a face’s three states is one of the fifteen table moves', () => {
    for (const f of ORACLE_FACES) expect(checkFace(f).allStepsAreMoves).toBe(true)
  })
  it('every step is a generative (flow-cycle) move', () => {
    for (const f of ORACLE_FACES) expect(checkFace(f).allGenerative).toBe(true)
  })
  it('finds Reveal Stakes between earth and metal', () => {
    expect(moveBetween('earth', 'metal')?.id).toBe('earth_metal')
  })
  it('reports (does not assert) how often the loop move matches the table stage', () => {
    const agree = ORACLE_FACES.reduce((n, f) => n + checkFace(f).stageAgreements, 0)
    // Recorded in the PR: loop-move labels are the prototype's own; the table stage is a different axis.
    expect(agree).toBeGreaterThanOrEqual(0)
    console.log(`loop-move/table-stage agreements: ${agree} of ${ORACLE_FACES.length * 2} steps`)
  })
})
