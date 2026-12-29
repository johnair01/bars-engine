import { describe, expect, it } from 'vitest'
import { agentHolder, agentOfSource, awardTarget, awardVector, buildAward, feelingOf, priorSettlement, type AwardInput } from '../award'
import { chargeOf, isBar, vibeulonsOf } from '../charge'
import { recordErrors } from '../records'

const AT = '2026-12-16T20:00:00.000Z'
const ME = { kind: 'player' as const, id: 'player-wendell' }

describe('award_vibeulon: one felt shift on one piece of work', () => {
  it('mints when dissatisfaction drops by more than 2, held by the player who felt it', () => {
    const r = buildAward({ target: 'record:aesthetic-bar-ontology-001', dissatisfaction: [7, 3], channel: 'fear', reporter: ME, at: AT, note: 'The ontology finally read clean.' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const a = r.award
    expect(a.mints).toBe(true)
    expect(a.charge.vector).toBe('fear:dissatisfied->fear:satisfied')
    expect(a.vibeulons).toEqual([{ id: `${a.docId}-v1`, vested: false, holder: 'player-wendell' }])
    expect(a.holder).toBe('person:player-wendell')
    expect(recordErrors(a.data)).toEqual([])
    expect(isBar(a.data)).toBe(true)
    expect(chargeOf(a.data)?.source).toBe('reported')
    expect(vibeulonsOf(a.data)).toEqual([{ id: `${a.docId}-v1`, vested: false, holder: 'player-wendell' }])
    expect(a.edges).toContainEqual({ from: `record:${a.docId}`, to: 'record:aesthetic-bar-ontology-001', kind: 'cites' })
    expect(a.edges).toContainEqual({ from: `vibeulon:${a.docId}-v1`, to: `record:${a.docId}`, kind: 'minted_by' })
    expect(a.edges).toContainEqual({ from: `vibeulon:${a.docId}-v1`, to: 'person:player-wendell', kind: 'held_by' })
    expect(a.data.body).toContain('The ontology finally read clean.')
  })

  it('a drop of exactly 2 does not mint, and still lands as a BAR with its charge', () => {
    const r = buildAward({ target: 'ticket:cmx1', dissatisfaction: [5, 3], channel: 'anger', reporter: ME, at: AT })
    expect(r.ok && r.award.mints).toBe(false)
    if (!r.ok) return
    expect(r.award.vibeulons).toEqual([])
    expect(isBar(r.award.data)).toBe(true)
    expect(r.award.why).toMatch(/not more than 2/)
    expect(r.award.edges.some(e => e.kind === 'held_by')).toBe(false)
    expect(r.award.edges).toContainEqual({ from: `record:${r.award.docId}`, to: 'ticket:cmx1', kind: 'cites' })
  })

  it('any rise in satisfaction mints', () => {
    const r = buildAward({ target: 'aesthetic-bar-ontology-001', satisfaction: [4, 5], from: 'sadness', to: 'joy', reporter: ME, at: AT })
    expect(r.ok && r.award.mints).toBe(true)
    if (r.ok) expect(r.award.charge.vector).toBe('sadness:neutral->joy:satisfied')
  })

  it('a rise in dissatisfaction never mints', () => {
    const r = buildAward({ target: 'record:x-1', dissatisfaction: [2, 8], channel: 'fear', reporter: ME, at: AT })
    expect(r.ok && r.award.mints).toBe(false)
    if (r.ok) expect(r.award.charge.vector).toBe('fear:dissatisfied->fear:neutral')
  })

  it('the same report on the same work on the same day is the same award', () => {
    const a = buildAward({ target: 'record:x-1', dissatisfaction: [7, 3], channel: 'fear', reporter: ME, at: AT })
    const b = buildAward({ target: 'record:x-1', dissatisfaction: [7, 3], channel: 'fear', reporter: ME, at: '2026-12-16T23:59:00.000Z' })
    const c = buildAward({ target: 'record:x-1', dissatisfaction: [7, 3], channel: 'fear', reporter: ME, at: '2026-12-17T00:01:00.000Z' })
    expect(a.ok && b.ok && a.award.docId === b.award.docId).toBe(true)
    expect(a.ok && c.ok && a.award.docId !== c.award.docId).toBe(true)
  })

  it('says what is missing instead of guessing', () => {
    const r = buildAward({ target: 'goal:career', reporter: ME, at: AT })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors.join(' ')).toMatch(/target/)
    expect(r.errors.join(' ')).toMatch(/dissatisfaction or satisfaction/)
    expect(r.errors.join(' ')).toMatch(/vector/)
    const bad = buildAward({ target: 'record:x-1', dissatisfaction: [7], channel: 'fear', reporter: ME, at: AT })
    expect(!bad.ok && bad.errors.join(' ')).toMatch(/\[before, after\]/)
  })

  it('an agent cannot report a felt shift', () => {
    const r = buildAward({ target: 'record:x-1', dissatisfaction: [7, 3], channel: 'fear', reporter: { kind: 'agent', id: 'thread' }, at: AT })
    expect(r.ok).toBe(false)
  })

  it('reads typed and bare targets', () => {
    expect(awardTarget('x-1')).toBe('record:x-1')
    expect(awardTarget('ticket:cmx1')).toBe('ticket:cmx1')
    expect(awardTarget('goal:x')).toBeNull()
    expect(awardTarget('two words')).toBeNull()
    expect(awardVector({ vector: 'Joy:satisfied->joy:satisfied' }, null, null)).toBe('joy:satisfied->joy:satisfied')
  })

  it('the agent that did the work holds the vibeulon your shift mints (Wendell, 2026-12-16)', () => {
    const r = buildAward({ target: 'ticket:cmx1', dissatisfaction: [8, 2], channel: 'fear', reporter: ME, at: AT, agent: 'ChatGPT' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.award.charge.reporter).toEqual(ME)
    expect(r.award.vibeulons[0].holder).toBe('agent:chatgpt')
    expect(r.award.holder).toBe('person:agent:chatgpt')
    expect(r.award.edges).toContainEqual({ from: `vibeulon:${r.award.docId}-v1`, to: 'person:agent:chatgpt', kind: 'held_by' })
    expect(r.award.data.body).toContain('chatgpt, holds the vibeulon')
  })

  it('reads the agent from a save stamp', () => {
    expect(agentOfSource('mcp:council-token by ux-worker~abc123')).toBe('ux-worker')
    expect(agentOfSource('mcp:oauth:p1@chatgpt.com')).toBe('chatgpt')
    expect(agentOfSource('mcp:oauth:p1@claude.ai')).toBe('claude')
    expect(agentOfSource('mcp:council-token')).toBe('council-agent')
    expect(agentOfSource('session')).toBe('claude')
    expect(agentOfSource('board')).toBeNull()
    expect(agentOfSource(null)).toBeNull()
    expect(agentHolder('  Claude Team ')).toBe('agent:claude-team')
  })
})

/** Wendell, 2026-12-21: "The charge given IS the collapsing of the before and after". */
describe('a charge given as one number settles once for its event and feeling', () => {
  const EVENT = 'record:some-ruling-001'
  const make = (over: Partial<AwardInput> = {}) => {
    const r = buildAward({ target: EVENT, event: EVENT, emotion: 'triumph', delta: 3, reporter: ME, at: AT, ...over })
    if (!r.ok) throw new Error(r.errors.join('; '))
    return r.award
  }
  const errorsOf = (over: Partial<AwardInput>) => {
    const r = buildAward({ target: EVENT, reporter: ME, at: AT, ...over })
    return r.ok ? '' : r.errors.join(' ')
  }
  const stored = (a: { docId: string; data: Record<string, unknown> }) => ({ docId: a.docId, data: a.data })

  it('settles +3 Triumph and +3 Poignance as said, and invents no before or after', () => {
    const t = make(), p = make({ emotion: 'Poignance' })
    expect(t.charge.shift).toEqual({ delta: { satisfaction: 3 } })
    expect(t.charge).toMatchObject({ emotion: 'Triumph', event: EVENT, vector: 'anger:neutral->anger:satisfied' })
    expect(p.charge).toMatchObject({ emotion: 'Poignance', vector: 'sadness:neutral->sadness:satisfied' })
    expect(t.charge.basis).toMatch(/No before or after/)
    expect(t.data.body).toContain('+3 Triumph')
    expect([t.mints, p.mints]).toEqual([true, true])
    expect(t.vibeulons.map(v => v.id)).toEqual([1, 2, 3].map(n => `${t.docId}-v${n}`))
    expect(t.vibeulons.every(v => !v.vested)).toBe(true)
    expect(vibeulonsOf(t.data)).toHaveLength(3)
    expect(t.edges.filter(e => e.kind === 'minted_by')).toHaveLength(3)
    expect(t.docId).not.toBe(p.docId)
    expect(recordErrors(t.data)).toEqual([])
  })

  it('is the same settlement as the paired readings that make the same change, on any day', () => {
    const d = make()
    for (const pair of [[0, 3], [4, 7], [-1, 2]]) {
      const q = make({ delta: undefined, satisfaction: pair, at: '2026-12-20T00:00:00.000Z' })
      expect(q.docId).toBe(d.docId)
      expect(q.vibeulons).toEqual(d.vibeulons)
      expect(priorSettlement(q, [stored(d)])).toMatchObject({ state: 'settled', docId: d.docId })
    }
  })

  it('refuses readings that disagree with the stated change', () => {
    expect(errorsOf({ event: EVENT, emotion: 'triumph', delta: 3, satisfaction: [4, 6] })).toMatch(/ask the person which one stands/)
  })

  it('calls a second, different amount for the same event and feeling a conflict', () => {
    expect(priorSettlement(make({ delta: 2 }), [stored(make())])).toMatchObject({ state: 'conflict' })
    expect(priorSettlement(make({ emotion: 'Bliss' }), [stored(make())])).toEqual({ state: 'none' })
  })

  it('sees a charge that settled before awards named their event, and a vibeulon the event record already lists', () => {
    const old = buildAward({ target: EVENT, satisfaction: [4, 7], channel: 'anger', reporter: ME, at: '2026-12-10T00:00:00.000Z' })
    if (!old.ok) throw new Error('old award')
    expect(priorSettlement(make(), [stored(old.award)])).toMatchObject({ state: 'settled', docId: old.award.docId })
    const listed = { docId: 'some-ruling-001', data: { provenance: { vibeulons: [{ id: 'v1', emotion: 'Triumph' }] } } }
    expect(priorSettlement(make(), [listed])).toMatchObject({ state: 'settled', docId: 'some-ruling-001' })
    expect(priorSettlement(make({ emotion: 'Poignance' }), [listed])).toEqual({ state: 'none' })
  })

  it('names what a bare number is missing, and does not guess', () => {
    expect(errorsOf({ delta: 3, event: EVENT })).toMatch(/names its emotion/)
    expect(errorsOf({ delta: 3, emotion: 'triumph' })).toMatch(/names its event/)
    expect(errorsOf({ delta: '3', emotion: 'triumph', event: EVENT })).toMatch(/one number/)
    expect(errorsOf({ delta: 3, emotion: 'smug', event: EVENT })).toMatch(/ten feelings/)
  })

  it('keeps the minting rule for either sign and refuses an agent', () => {
    expect(make({ emotion: 'despair', delta: -3 }).mints).toBe(true)
    expect(make({ emotion: 'despair', delta: -2 }).mints).toBe(false)
    expect(make({ emotion: 'despair', delta: 3 }).mints).toBe(false)
    expect(make({ delta: -3 }).mints).toBe(false)
    expect(errorsOf({ event: EVENT, emotion: 'triumph', delta: 3, reporter: { kind: 'agent', id: 'thread' } })).toMatch(/no soma/)
  })

  it('gives one vibeulon for each whole point gained (Wendell, 2026-12-22)', () => {
    const n = (over: Partial<AwardInput>) => make(over).vibeulons.length
    expect([1, 2, 3, 5].map(delta => n({ delta }))).toEqual([1, 2, 3, 5])
    expect(n({ delta: 2.5 })).toBe(2)
    expect(n({ delta: 0.5 })).toBe(1)
    expect(n({ delta: 0 })).toBe(0)
    expect(n({ emotion: 'despair', delta: -5 })).toBe(1)
    expect(n({ delta: undefined, satisfaction: [4, 7], dissatisfaction: [9, 1] })).toBe(3)
    expect(errorsOf({ event: EVENT, emotion: 'triumph', delta: 3000 })).toMatch(/check the number/)
  })

  it('reads the ten feelings', () => {
    expect(feelingOf('Poignance')).toMatchObject({ channel: 'sadness', side: 'satisfaction' })
    expect(feelingOf('Despair')).toMatchObject({ channel: 'sadness', side: 'dissatisfaction' })
    expect(feelingOf('')).toBeNull()
  })
})
