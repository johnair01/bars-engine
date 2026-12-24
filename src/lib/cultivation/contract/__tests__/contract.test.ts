import { describe, it, expect } from 'vitest'
import {
  CONTRACT, MOVES, ELEMENTS, applicableMoves, unreachedSatisfactions, practicePrompt, elementOfFeeling,
  apply, replay, publicView, seed, attemptStatusFor,
} from '../index'
import { WORKSHOP_BAR_ID, WORKSHOP_TENDING, WORKSHOP_MOVE, workshopRefinement } from '../fixtures'
import { UNPACKING_QUESTIONS, SATISFACTION_OPTIONS, DISSATISFACTION_OPTIONS, SHADOW_VOICE_OPTIONS } from '../../../quest-grammar/unpacking-constants'
import { STATE } from '../../../lantern/engine'
import moveTable from '../../../quest-grammar/move-table.json'

describe('the contract stays in step with what is live', () => {
  it('asks the six questions with the live labels, in order', () => {
    expect(CONTRACT.questions.map((q) => q.label)).toEqual(UNPACKING_QUESTIONS.map((q) => q.label))
  })
  it('gives every live satisfaction and dissatisfaction word exactly one element', () => {
    for (const w of SATISFACTION_OPTIONS) expect(elementOfFeeling(w, 'satisfied'), w).not.toBeNull()
    for (const w of DISSATISFACTION_OPTIONS) expect(elementOfFeeling(w, 'dissatisfied'), w).not.toBeNull()
    const all = CONTRACT.elements.flatMap((e) => [...e.satisfied.aliases, ...e.dissatisfied.aliases])
    expect(new Set(all).size).toBe(all.length)
  })
  it('puts Bliss on Wood, as the move table and the record do', () => {
    expect(elementOfFeeling('blissful', 'satisfied')).toBe('wood')
    expect(moveTable.channels.find((c) => c.satisfied_name === 'Bliss')?.element).toBe('wood')
  })
  it('names the dissatisfied states with the Lantern engine words', () => {
    for (const e of CONTRACT.elements) expect(STATE[e.element as keyof typeof STATE][0]).toBe(e.dissatisfied.name)
  })
  it('keeps the six reservations of the live forms', () => {
    expect(CONTRACT.reservations.map((r) => r.says).sort()).toEqual([...SHADOW_VOICE_OPTIONS].sort())
  })
  it('reads all fifteen moves from the move table, with its state steps and proposed family costs', () => {
    expect(MOVES).toHaveLength(15)
    expect(MOVES.find((m) => m.id === 'water_wood')).toMatchObject({ family: 'generative', from: 'water', to: 'wood' })
    for (const m of MOVES) {
      for (const [k, v] of Object.entries(m)) if (k !== 'cost') expect(typeof v, m.id + '.' + k).not.toBe('number')
      const family = (moveTable.families as Record<string, { state?: unknown; cost?: number }>)[m.family]
      expect(m.steps, m.id).toEqual(family.state)
      expect(m.cost, m.id).toBe(family.cost)
    }
    const generativeCosts = MOVES.filter((m) => m.family === 'generative').map((m) => m.cost)
    const controlCosts = MOVES.filter((m) => m.family === 'control').map((m) => m.cost)
    expect(Math.min(...controlCosts)).toBeGreaterThan(Math.max(...generativeCosts))
    for (const m of MOVES.filter((m) => m.family === 'control')) {
      expect(m.steps.dissatisfied, m.id).not.toBeNull()
      expect(m.steps.dissatisfied, m.id).not.toBe('dissatisfied')
    }
  })
})

describe('move resolution', () => {
  it('is deterministic for every pair of single feelings', () => {
    for (const c of ELEMENTS) for (const d of ELEMENTS) {
      const a = applicableMoves({ current: [c], desired: [d] })
      expect(applicableMoves({ current: [c], desired: [d] })).toEqual(a)
      expect(a.every((m) => m.from === c && m.to === d)).toBe(true)
    }
  })
  it('offers the Workshop moves in order', () => {
    const ids = applicableMoves({ current: ['metal', 'water', 'fire'], desired: ['fire', 'wood'] }).map((m) => m.id)
    expect(ids).toEqual(['fire_transcend', 'water_fire', 'water_wood', 'metal_wood'])
  })
  it('keeps only learned moves when asked', () => {
    expect(applicableMoves({ current: ['water'], desired: ['wood'], learned: [] })).toEqual([])
  })
  it('names satisfactions no single move reaches', () => {
    expect(unreachedSatisfactions({ current: ['fire'], desired: ['wood', 'earth'] })).toEqual(['wood'])
  })
  it('asks the record\'s own Renew Vitality question', () => {
    expect(practicePrompt('water_wood')).toBe(CONTRACT.practice_prompt.record_example.text)
  })
})

describe('the Workshop golden fixture', () => {
  it('plants, tends all six and reveals the moves', () => {
    const r = replay(WORKSHOP_BAR_ID, WORKSHOP_TENDING)
    expect(r.ok).toBe(true)
    expect(r.session.derived.phase).toBe('tended')
    expect(r.session.derived.answered).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6'])
    expect(r.session.derived.applicable).toContain(WORKSHOP_MOVE)
  })
  it('records the shift, no amount and no mint when the player confirms a shift', () => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement('shift_confirmed')])
    expect(r.ok).toBe(true)
    expect(r.session.derived).toMatchObject({ phase: 'refined', outcome: 'shift_confirmed', measuredChange: null, mintEligible: false })
    expect(attemptStatusFor('shift_confirmed')).toBe('completed')
  })
  it.each(['partial', 'no_shift', 'declined'] as const)('records %s with no amount and no mint', (o) => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement(o)])
    expect(r.ok).toBe(true)
    expect(r.session.derived).toMatchObject({ outcome: o, measuredChange: null, mintEligible: false })
  })
  it('changes nothing when a confirm is retried', () => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement('shift_confirmed')])
    const again = apply(r.session, { id: 'w-confirm', type: 'confirm', outcome: 'shift_confirmed' })
    expect(again.session).toBe(r.session)
    expect(again.session.derived.measuredChange).toBeNull()
  })
  it('never leaks player words through the public view', () => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement('shift_confirmed')])
    const pub = JSON.stringify(publicView(r.session))
    for (const ev of [...WORKSHOP_TENDING, ...workshopRefinement('shift_confirmed')]) {
      if (ev.type === 'tend' && 'text' in ev) expect(pub).not.toContain(ev.text)
      if (ev.type === 'tend' && 'objects' in ev) for (const t of Object.values(ev.objects)) expect(pub).not.toContain(t)
      if (ev.type === 'practice') expect(pub).not.toContain(ev.observation)
    }
  })
})

describe('refusals', () => {
  it('refuses tending before planting and a move that is not offered', () => {
    expect(apply(seed('x'), { id: 'a', type: 'tend', key: 'q1', text: 'hi' }).ok).toBe(false)
    const r = replay(WORKSHOP_BAR_ID, WORKSHOP_TENDING)
    expect(apply(r.session, { id: 'b', type: 'choose_move', moveId: 'earth_metal' }).ok).toBe(false)
  })
  it('refuses a q5 answer for a feeling the player did not choose', () => {
    const r = replay('x', [{ id: 'p', type: 'plant', barId: 'x' }, { id: 'q2', type: 'tend', key: 'q2', elements: ['wood'] }])
    expect(apply(r.session, { id: 'q5', type: 'tend', key: 'q5', objects: { 'dissatisfied:earth': 'x' } }).ok).toBe(false)
  })
  it('lets a player plant with no answers at all', () => {
    expect(replay('x', [{ id: 'p', type: 'plant', barId: 'x' }]).session.derived.phase).toBe('planted')
  })
  it('refuses a confirm before practice', () => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, { id: 'c', type: 'choose_move', moveId: WORKSHOP_MOVE }])
    expect(apply(r.session, { id: 'k', type: 'confirm', outcome: 'shift_confirmed' }).ok).toBe(false)
  })
})

describe('the Council Gateway view', async () => {
  const { getContract, listApplicableMoves, getFixture } = await import('../gateway')
  it('serves the contract with its fifteen moves', () => {
    expect(getContract().version).toBe(CONTRACT.version)
    expect(getContract().moves).toHaveLength(15)
  })
  it('lists the Workshop moves, with control steps and costs, and refuses an unknown element', () => {
    const r = listApplicableMoves({ current: ['metal', 'water', 'fire'], desired: ['fire', 'wood'] }) as { moves: { id: string; family: string; steps: Record<string, string | null>; cost: number }[] }
    expect(r.moves.map((m) => m.id)).toEqual(['fire_transcend', 'water_fire', 'water_wood', 'metal_wood'])
    const control = r.moves.filter((m) => m.family === 'control')
    const generative = r.moves.filter((m) => m.family === 'generative')
    expect(control.length).toBeGreaterThan(0)
    for (const m of control) {
      expect(m.steps.dissatisfied).not.toBe('dissatisfied')
      expect(m.steps.dissatisfied).not.toBeNull()
      for (const g of generative) expect(m.cost).toBeGreaterThan(g.cost)
    }
    expect(listApplicableMoves({ current: ['air'], desired: ['wood'] })).toHaveProperty('error')
  })
  it('answers every control move with a better dissatisfied step and a cost above every generative move', () => {
    type Listed = { moves: { id: string; family: string; steps: Record<string, string | null>; cost: number }[] }
    const generativeCost = Math.max(...MOVES.filter((m) => m.family === 'generative').map((m) => m.cost))
    for (const control of MOVES.filter((m) => m.family === 'control')) {
      const r = listApplicableMoves({ current: [control.from], desired: [control.to] }) as Listed
      const listed = r.moves.find((m) => m.id === control.id)
      expect(listed, control.id).toBeDefined()
      expect(listed!.steps.dissatisfied, control.id).not.toBe('dissatisfied')
      expect(listed!.steps.dissatisfied, control.id).not.toBeNull()
      expect(listed!.cost, control.id).toBeGreaterThan(generativeCost)
    }
  })
  it('serves the fixture with no player words in any outcome', () => {
    const f = getFixture()
    expect(f.outcomes.every((o) => o.ok && o.result.mintEligible === false)).toBe(true)
    expect(JSON.stringify(f.outcomes)).not.toContain('delights me')
  })
})
