import { describe, expect, it } from 'vitest'
import type { OpenState } from '@/lib/board/edges'
import { handoffOf, heroBlockFollowup, scopesOverlap, type HeroSnapshot, type HeroTicket } from '../hero-block'

const AT = '2026-12-22T00:00:00.000Z', REPO = 'johnair01/bars-engine'
const tk = (id: string, files: string[] | null, over: Partial<HeroTicket> = {}): HeroTicket =>
  ({ id, title: `Ticket ${id}`, state: 'ready', lane: 'claude', lanes: ['claude'], contract: files ? { repo: REPO, files } : {}, ...over })
const cross = { from: 'claude', to: 'freebuff', at: AT, fromState: 'ready' }
const handed = tk('t', ['src/lib/work/a.ts'], { lane: 'freebuff', lanes: ['freebuff', 'claude'] })
const snap = (tickets: HeroTicket[], edges: [string, string][], over: Partial<HeroSnapshot> = {}): HeroSnapshot => {
  const all = new Map([handed, ...tickets].map(t => [`ticket:${t.id}`, t]))
  return { ticket: handed, edges: edges.map(([from, to]) => ({ from, to })), tickets: all,
    open: (n): OpenState => { const t = all.get(n); return t ? t.state !== 'done' : null }, ...over }
}
const reasons = (b: ReturnType<typeof heroBlockFollowup>) => b!.unresolved.map(u => u.reason)

describe('Hero Block', () => {
  it('offers support that the handed ticket waits on and that stays clear of its files, without claiming acceptance', () => {
    const b = heroBlockFollowup(cross, snap([tk('dep', ['src/lib/board/b.ts'])], [['ticket:dep', 'ticket:t']]))
    expect(b).toMatchObject({ practice: 'hero-block-practice-001', parentTicketId: 't', handoffId: `ticket:t@${AT}`, handoff: 'cross_lane',
      originLane: 'claude', recipientLane: 'freebuff', handoffState: 'offered', optional: true, choices: ['contribute-support', 'make-deliberate-space'] })
    expect(b!.support.map(s => s.ticketId)).toEqual(['dep'])
  })
  it('keeps unrelated work apart: it is a graph action, never support', () => {
    const b = heroBlockFollowup(cross, snap([tk('other', ['docs/x.md']), tk('later', ['docs/y.md'])], [['ticket:other', 'ticket:later']]))
    expect(b!.support).toEqual([])
    expect(b!.choices).toEqual(['make-deliberate-space'])
    expect(b!.separateAction).toMatchObject({ kind: 'graph-frontier', ticketId: 'other', readies: ['ticket:later'], reach: 1 })
    expect(reasons(b)).toEqual(['no_dependency_edges'])
  })
  it('offers after a release into the same lane, and not after a repeat steer, a hold or a finished ticket', () => {
    const s = snap([], [])
    const same = { ...cross, from: 'freebuff', fromState: 'held' }
    expect(heroBlockFollowup(same, s)).toMatchObject({ handoff: 'same_lane_release', recipientLane: 'freebuff' })
    expect(heroBlockFollowup({ ...same, fromState: 'ready' }, s)).toBeNull()
    expect(heroBlockFollowup({ from: 'freebuff', to: 'freebuff', at: AT }, s)).toBeNull()
    expect(heroBlockFollowup(null, s)).toBeNull()
    for (const state of ['held', 'done', 'failed']) expect(heroBlockFollowup(cross, { ...s, ticket: { ...handed, state } })).toBeNull()
    expect(heroBlockFollowup(cross, { ...s, ticket: { ...handed, lane: 'zo' } })).toBeNull()
  })
  it('says why each blocker is not offered', () => {
    const cases: [HeroTicket | null, string | null][] = [
      [tk('dep', ['src/lib/work/a.ts']), 'scope_overlap'], [tk('dep', null), 'support_scope_unknown'],
      [tk('dep', ['x.ts'], { lanes: ['zo'] }), 'not_in_origin_lanes'], [tk('dep', ['x.ts'], { state: 'held' }), 'blocker_held'],
      [tk('dep', ['x.ts'], { state: 'claimed' }), null], [null, 'blocker_has_no_ticket'],
    ]
    for (const [t, why] of cases) {
      const b = heroBlockFollowup(cross, snap(t ? [t] : [], [['ticket:dep', 'ticket:t']]))
      expect(b!.support).toEqual([])
      expect(reasons(b)).toEqual([...(why ? [why] : []), 'no_legal_frontier_ticket'])
    }
  })
  it('offers nothing beside a ticket whose own scope is unknown', () => {
    const b = heroBlockFollowup(cross, snap([tk('dep', ['x.ts'])], [['ticket:dep', 'ticket:t']], { ticket: { ...handed, contract: {} } }))
    expect(b!.support).toEqual([])
    expect(reasons(b)).toContain('recipient_scope_unknown')
  })
  it('drops finished blockers, and offers only a blocker that can start now', () => {
    const b = heroBlockFollowup(cross, snap([tk('done', ['z.ts'], { state: 'done' }), tk('dep', ['x.ts']), tk('first', ['y.ts'])],
      [['ticket:done', 'ticket:t'], ['ticket:dep', 'ticket:t'], ['ticket:first', 'ticket:dep']]))
    expect(b!.support.map(s => s.ticketId)).toEqual(['first'])
  })
  it('answers the same offer for the same handoff and graph, and a new one when either changes', () => {
    const mk = (state: string, h = cross) => heroBlockFollowup(h, snap([tk('b', ['b.ts'], { state }), tk('a', ['a.ts'])], [['ticket:b', 'ticket:t'], ['ticket:a', 'ticket:t']]))!
    expect(mk('ready')).toEqual(mk('ready'))
    expect(mk('done').digest).not.toBe(mk('ready').digest)
    expect(mk('ready', { ...cross, at: '2026-12-23T00:00:00.000Z' }).digest).not.toBe(mk('ready').digest)
  })
  it('marks a claimed handoff as claimed', () => {
    expect(heroBlockFollowup(cross, snap([], [], { ticket: { ...handed, state: 'claimed' } }))!.handoffState).toBe('claimed')
  })
})

describe('scopesOverlap', () => {
  const c = (...files: string[]) => ({ repo: REPO, files })
  it('compares paths, folders and globs, and answers null when a scope is not named', () => {
    expect(scopesOverlap(c('src/a.ts'), c('./src/a.ts'))).toBe(true)
    expect(scopesOverlap(c('src/lib/**'), c('src/lib/work/x.ts'))).toBe(true)
    expect(scopesOverlap(c('src/lib/work'), c('src/lib/work/x.ts'))).toBe(true)
    expect(scopesOverlap(c('src/lib/work'), c('src/lib/workers/x.ts'))).toBe(false)
    expect(scopesOverlap(c('**'), c('docs/x.md'))).toBe(true)
    expect(scopesOverlap(c('x'), { repo: 'a/b', files: ['x'] })).toBe(false)
    expect(scopesOverlap(c('x'), { repo: REPO })).toBeNull()
  })
})

describe('handoffOf', () => {
  it('reads the handoff a ticket keeps, and nothing from a hold or a ticket never steered', () => {
    expect(handoffOf({ steered: { ...cross, by: 'mcp' } })).toEqual(cross)
    expect(handoffOf({ steered: { ...cross, to: 'hold' } })).toBeNull()
    expect(handoffOf({})).toBeNull()
  })
})
