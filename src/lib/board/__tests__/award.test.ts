import { describe, expect, it } from 'vitest'
import { agentHolder, agentOfSource, awardTarget, awardVector, buildAward } from '../award'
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
    expect(a.vibeulon).toEqual({ id: `${a.docId}-v1`, vested: false, holder: 'player-wendell' })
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
    expect(r.award.vibeulon).toBeNull()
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
    expect(r.award.vibeulon?.holder).toBe('agent:chatgpt')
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
