import { describe, expect, it } from 'vitest'
import { resolveNext, type SnapEdge, type Snapshot } from '../resolver'
import { POLICY_V1 } from '../resolver-policy'

const AS_OF = '2026-12-01T12:00:00.000Z'
const blocks = (from: string, to: string, source = 'session', at = '2026-11-30T00:00:00.000Z'): SnapEdge => ({ from, to, kind: 'blocks', source, at })
const snap = (p: Partial<Snapshot>): Snapshot => ({ asOf: AS_OF, nodes: [], edges: [], tickets: [], ...p })

// First Hearth: ownership and approved-hall rulings exist; a ticket exists; the canonical callsheet is missing.
const hearth: Snapshot = snap({
  nodes: [
    { id: 'goal:first-hearth', state: 'open' },
    { id: 'row:fh-hall-look-3', state: 'done' },
    { id: 'row:fh-own-look-1', state: 'done' },
    { id: 'ticket:t-hearth', state: 'open' },
    { id: 'record:first-hearth-callsheet', state: 'open' },
  ],
  edges: [
    blocks('row:fh-hall-look-3', 'ticket:t-hearth'), blocks('row:fh-own-look-1', 'ticket:t-hearth'),
    blocks('record:first-hearth-callsheet', 'ticket:t-hearth'), blocks('ticket:t-hearth', 'goal:first-hearth'),
  ],
  tickets: [{ id: 't-hearth', state: 'ready', lane: 'claude', node: 'ticket:t-hearth' }],
})

describe('the resolver, First Hearth', () => {
  it('names the missing callsheet as the next move and reuses the existing ticket', () => {
    const r = resolveNext(hearth, { node: 'goal:first-hearth' })
    expect(r.blocker).toBeNull()
    expect(r.actions.map(a => [a.node, a.move])).toEqual([['record:first-hearth-callsheet', 'write-record']])
    expect(r.actions.every(a => a.move !== 'post-ticket')).toBe(true)
  })
  it('claims the existing ticket once the callsheet is written, never a second ticket', () => {
    const done = { ...hearth, nodes: hearth.nodes.map(n => (n.id === 'record:first-hearth-callsheet' ? { ...n, state: 'done' as const } : n)) }
    const r = resolveNext(done, { node: 'goal:first-hearth' })
    expect(r.actions).toHaveLength(1)
    expect(r.actions[0]).toMatchObject({ node: 'ticket:t-hearth', move: 'claim-ticket', ticket: 't-hearth' })
  })
  it('gives two fresh clients the same answer from one snapshot, byte for byte', () => {
    const a = JSON.stringify(resolveNext(structuredClone(hearth), { node: 'goal:first-hearth' }))
    const b = JSON.stringify(resolveNext(structuredClone({ ...hearth, edges: [...hearth.edges].reverse(), nodes: [...hearth.nodes].reverse() }), { node: 'goal:first-hearth' }))
    expect(a).toBe(b)
  })
  it('does not change its input', () => {
    const before = JSON.stringify(hearth)
    resolveNext(hearth, { node: 'goal:first-hearth' })
    expect(JSON.stringify(hearth)).toBe(before)
  })
})

describe('the eight cases', () => {
  it('a new node: unknown, with a blocker that names it', () => {
    const r = resolveNext(snap({}), { node: 'ghost-1' })
    expect(r.blocker?.reason).toBe('unknown-node')
    expect(r.actions).toEqual([])
  })
  it('a missing dependency: an edge from an unknown node is returned unknown, not dropped, not a block', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }], edges: [blocks('row:missing', 'row:a')] }), { node: 'row:a' })
    expect(r.unknown).toEqual([{ from: 'row:missing', to: 'row:a', kind: 'blocks', why: 'unknown-node' }])
    expect(r.actions.map(a => a.node)).toEqual(['row:a'])
  })
  it('a conflicting ruling stops the walk and names both rulings', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }],
      rulings: [{ id: 'r1', subject: 'hall', value: 'A' }, { id: 'r2', subject: 'hall', value: 'B' }, { id: 'r0', subject: 'hall', value: 'C', superseded: true }] }), { node: 'row:a' })
    expect(r.blocker).toMatchObject({ reason: 'conflicting-rulings' })
    expect(r.conflicts).toEqual([{ subject: 'hall', rulings: ['r1', 'r2'] }])
  })
  it('a stale edge is reported and not followed', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }, { id: 'row:old', state: 'open' }],
      edges: [blocks('row:old', 'row:a', 'session', '2026-01-01T00:00:00.000Z')] }), { node: 'row:a' })
    expect(r.stale).toHaveLength(1)
    expect(r.actions.map(a => a.node)).toEqual(['row:a'])
  })
  it('a cycle is a blocker with its members, and the walk ends', () => {
    const r = resolveNext(snap({ nodes: ['row:a', 'row:b', 'row:c'].map(id => ({ id, state: 'open' as const })),
      edges: [blocks('row:b', 'row:a'), blocks('row:c', 'row:b'), blocks('row:a', 'row:c')] }), { node: 'row:a' })
    expect(r.blocker).toEqual({ reason: 'cycle', detail: ['row:a', 'row:b', 'row:c'] })
  })
  it('two concurrent requests on one snapshot agree', () => {
    const s = snap({ nodes: [{ id: 'row:a', state: 'open' }, { id: 'row:b', state: 'open' }, { id: 'row:c', state: 'open' }],
      edges: [blocks('row:b', 'row:a'), blocks('row:c', 'row:a')] })
    const [x, y] = [resolveNext(s, { node: 'row:a' }), resolveNext(s, { node: 'row:a' })]
    expect(x).toEqual(y)
    expect(x.actions.map(a => [a.node, a.concurrent])).toEqual([['row:b', true], ['row:c', true]])
  })
  it('a human-approval gate keeps its boundary and a manual lane', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:ask', state: 'open' }] }), { node: 'row:ask' })
    expect(r.actions[0]).toMatchObject({ move: 'await-answer', boundary: 'human-approval', lane: 'manual' })
  })
  it('a manual lane: a release gate on a pull request is never automatic', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'pr:o/r#1', state: 'open' }] }), { node: 'pr:o/r#1' })
    expect(r.actions[0]).toMatchObject({ boundary: 'release-gate', lane: 'manual' })
  })
})

describe('unknown is not false', () => {
  it('an edge with no source is unknown, kept in the answer, and does not block', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }, { id: 'row:b', state: 'open' }], edges: [blocks('row:b', 'row:a', '')] }), { node: 'row:a' })
    expect(r.unknown[0]).toMatchObject({ why: 'no-evidence' })
    expect(r.actions.map(a => a.node)).toEqual(['row:a'])
  })
  it('an edge from an untrusted source is unauthorized, not followed', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }, { id: 'row:b', state: 'open' }], edges: [blocks('row:b', 'row:a', 'stranger')] }), { node: 'row:a' })
    expect(r.unknown[0]).toMatchObject({ why: 'unauthorized-source' })
  })
  it('a dependency with unknown state still gives an action to learn it, not a silent pass', () => {
    const r = resolveNext(snap({ nodes: [{ id: 'row:a', state: 'open' }, { id: 'record:x', state: 'unknown' }], edges: [blocks('record:x', 'row:a')] }), { node: 'row:a' })
    expect(r.actions.map(a => a.node)).toEqual(['record:x'])
    expect(r.actions[0].evidence.claimValidated).toBe(false)
  })
})

describe('bounds and order', () => {
  it('stops at the depth bound and says so', () => {
    const ids = ['row:0', 'row:1', 'row:2', 'row:3', 'row:4', 'row:5', 'row:6', 'row:7', 'row:8']
    const s = snap({ nodes: ids.map(id => ({ id, state: 'open' as const })), edges: ids.slice(1).map((id, i) => blocks(id, ids[i])) })
    const r = resolveNext(s, { node: 'row:0' })
    expect(r.truncated).toBe(true)
    expect(r.visited).toBe(POLICY_V1.maxDepth + 1)
  })
  it('lists dependencies before dependents, then by node id', () => {
    const s = snap({ nodes: ['row:a', 'row:b', 'row:c', 'row:d'].map(id => ({ id, state: 'open' as const })),
      edges: [blocks('row:b', 'row:a'), blocks('row:d', 'row:b'), blocks('row:c', 'row:a')] })
    expect(resolveNext(s, { node: 'row:a' }).actions.map(a => a.node)).toEqual(['row:d', 'row:c'])
  })
  it('gives every action the fields the spec names, with a stable idempotency key', () => {
    const a = resolveNext(snap({ nodes: [{ id: 'record:x', state: 'open' }] }), { node: 'record:x' }).actions[0]
    expect(Object.keys(a).sort()).toEqual(['boundary', 'concurrent', 'depth', 'evidence', 'expected', 'idempotencyKey', 'lane', 'move', 'node', 'owner', 'prerequisites', 'reason', 'sources', 'ticket', 'validator'])
    expect(a.idempotencyKey).toBe('resolve:resolver-policy-1:record:x:write-record')
  })
  it('names a blocker when the node is already done', () => {
    expect(resolveNext(snap({ nodes: [{ id: 'row:a', state: 'done' }] }), { node: 'row:a' }).blocker?.reason).toBe('already-done')
  })
})
