import { describe, expect, it } from 'vitest'
import { bottlenecks, projectDepends, recordOpen, type DependsSource } from '../bottlenecks'
import type { OpenState } from '../edges'

// The graph as the store held it on 2026-12-22: two campaigns' milestones and the 14 blocks edges around them.
const LB = 'record:living-binding-capacity-campaign-001', WA = 'record:walkable-infinite-arcade-campaign-001'
const lb = (n: number) => `record:living-binding-capacity-m${n}-001`, wa = (n: number) => `record:walkable-infinite-arcade-m${n}-001`
const src = (node: string, campaign: string, number: number, depends: number[], links: unknown[] = []): DependsSource =>
  ({ node, campaigns: [campaign], doc: { status: 'candidate', body: JSON.stringify({ number, depends }), links } })
const dep = (to: string) => ({ to, kind: 'depends' })
const LIVE: DependsSource[] = [
  src(lb(1), LB, 1, [], [dep(lb(3))]), src(lb(2), LB, 2, [], [dep(lb(3))]), src(lb(3), LB, 3, [1, 2], [dep(lb(4))]),
  src(lb(4), LB, 4, [3], [dep(lb(5))]), src(lb(5), LB, 5, [4]),
  src(wa(1), WA, 1, []), src(wa(2), WA, 2, [1]), src(wa(3), WA, 3, [1, 2]), src(wa(4), WA, 4, [3]), src(wa(5), WA, 5, [2, 4]),
]
const OFFER = 'record:living-binding-blocker-quest-offer-admission-001', CUSTODY = 'record:living-garden-persistent-character-custody-wake-001'
const HAND = 'record:walkable-infinite-arcade-agent-hand-resolution-001', SHOWUP = 'record:walkable-infinite-arcade-hand-resolution-showup-001'
const SEAM = 'record:play-seam-001'
const STORED = [
  ...[lb(3), lb(4), wa(3), wa(4), wa(5)].map(to => ({ from: OFFER, to })), ...[lb(3), wa(3)].map(to => ({ from: CUSTODY, to })),
  { from: SEAM, to: lb(3) }, ...[HAND, SHOWUP].flatMap(from => [lb(3), wa(3), wa(4)].map(to => ({ from, to }))),
]
const allOpen = () => true as OpenState
const e = (from: string, to: string) => ({ from, to })

describe('projectDepends', () => {
  it('turns milestone numbers into blocks edges inside the campaign, keeping where each came from', () => {
    const { edges } = projectDepends(LIVE)
    expect(edges).toHaveLength(4 + 6)
    expect(edges).toContainEqual({ from: lb(1), to: lb(3), source: 'body.depends' })
    expect(edges).toContainEqual({ from: wa(2), to: wa(5), source: 'body.depends' })
    expect(edges.some(x => x.from === lb(1) && x.to === wa(3))).toBe(false)
  })
  it('reports the four stored depends links that run against the bodies, and follows the bodies', () => {
    const { edges, issues } = projectDepends(LIVE)
    expect(issues.map(i => [i.node, i.ref, i.reason])).toEqual([[lb(1), lb(3)], [lb(2), lb(3)], [lb(3), lb(4)], [lb(4), lb(5)]].map(p => [...p, 'contradicts_body']))
    expect(edges.some(x => x.from === lb(3) && x.to === lb(1))).toBe(false)
  })
  it('accepts a link that agrees with the body, and reports one no body declares', () => {
    const r = projectDepends([src('record:a-1', LB, 1, []), src('record:a-2', LB, 2, [1], [dep('a-1'), dep('a-9')])])
    expect(r.issues.map(i => [i.ref, i.reason])).toEqual([['record:a-9', 'undeclared_link']])
  })
  it('reports a number nobody carries, a number two carry and a value that is no number, and makes no edge', () => {
    const r = projectDepends([src('record:a-1', LB, 1, []), src('record:b-1', LB, 1, []), src('record:a-3', LB, 3, [1, 7, 'two' as never])])
    expect(r.edges).toEqual([])
    expect(r.issues.map(i => i.reason).sort()).toEqual(['ambiguous', 'unresolved', 'unresolved'])
  })
  it('reads dependsOn ids, an object body, and passes over prose bodies', () => {
    const r = projectDepends([{ node: 'record:x-1', campaigns: [], doc: { body: { dependsOn: ['map-001', 'the map, later'] } } },
      { node: 'record:y-1', campaigns: [], doc: { body: '# depends: [1]' } }])
    expect(r.edges).toEqual([{ from: 'record:map-001', to: 'record:x-1', source: 'body.dependsOn' }])
    expect(r.issues).toHaveLength(1)
  })
})

describe('recordOpen', () => {
  it('closes only on a word that plainly means finished, and answers unknown for the rest', () => {
    expect(['done', 'Qualified'].map(recordOpen)).toEqual([false, false])
    expect(['candidate', 'observed-partial', 'failed'].map(recordOpen)).toEqual([true, true, true])
    expect(['active', 'superseded', 'verified-blocker', '', undefined].map(recordOpen)).toEqual([null, null, null, null, null])
  })
})

describe('bottlenecks', () => {
  const live = [...STORED, ...projectDepends(LIVE).edges]
  it('ranks the live graph: only one node that can start now makes anything ready by itself', () => {
    const r = bottlenecks(live, allOpen)
    expect(r.cycles).toEqual([])
    expect(r.bottlenecks[0]).toMatchObject({ node: wa(1), readies: [wa(2)], direct: 2, reach: 4, ready: true })
    expect(r.bottlenecks.filter(b => b.readies.length).map(b => [b.node, b.ready])).toEqual([[wa(1), true], [lb(4), false]])
    expect(r.bottlenecks.find(b => b.node === OFFER)).toMatchObject({ direct: 5, reach: 6, readies: [], stillWaiting: 6, ready: true })
  })
  it('counts a node reached by two roads once', () => {
    const r = bottlenecks([e('a', 'b'), e('a', 'c'), e('b', 'd'), e('c', 'd'), e('a', 'b')], allOpen)
    expect(r.bottlenecks[0]).toMatchObject({ node: 'a', direct: 2, reach: 3, readies: ['b', 'c'], stillWaiting: 1 })
  })
  it('drops finished work from both ends, and lets an unknown gate block', () => {
    const state: Record<string, OpenState> = { a: false, b: null, c: true, d: false }
    const r = bottlenecks([e('a', 'c'), e('b', 'c'), e('c', 'd')], n => state[n])
    expect(r.bottlenecks).toHaveLength(1)
    expect(r.bottlenecks[0]).toMatchObject({ node: 'b', open: null, readies: ['c'] })
    expect(r.unknownGates).toEqual(['b'])
  })
  it('names a cycle, never counts a node as waiting on itself, and ends', () => {
    const r = bottlenecks([e('a', 'b'), e('b', 'c'), e('c', 'a'), e('c', 'd'), e('a', 'a')], allOpen)
    expect(r.cycles).toEqual([['a', 'b', 'c']])
    expect(r.bottlenecks.every(b => b.inCycle && !b.ready && b.reach === 3)).toBe(true)
  })
  it('answers the same report whatever order the edges came in, and survives a long chain', () => {
    expect(bottlenecks([...live].reverse(), allOpen)).toEqual(bottlenecks(live, allOpen))
    const chain = Array.from({ length: 3000 }, (_, i) => e(`n${String(i).padStart(5, '0')}`, `n${String(i + 1).padStart(5, '0')}`))
    expect(bottlenecks(chain, allOpen).bottlenecks[0]).toMatchObject({ node: 'n00000', reach: 3000 })
  })
})
