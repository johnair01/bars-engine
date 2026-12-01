import { describe, expect, it } from 'vitest'
import { edgesOfRow, edgesOfTicket, frontier, nodeId, prNode, type Edge } from '../edges'

describe('graph nodes', () => {
  it('types a bare id as a row and keeps a typed one', () => {
    expect(nodeId('fnl-look-2')).toBe('row:fnl-look-2')
    expect(nodeId('goal:career-q1')).toBe('goal:career-q1')
    expect(nodeId('career-q1', 'goal')).toBe('goal:career-q1')
  })
  it('reads a pull request from a link or a short form', () => {
    expect(prNode('https://github.com/johnair01/bars-engine/pull/1106')).toBe('pr:johnair01/bars-engine#1106')
    expect(prNode('wendell-britt/six-faces-council#12')).toBe('pr:wendell-britt/six-faces-council#12')
    expect(prNode('soon')).toBeNull()
  })
})

describe('edges a row names', () => {
  it('reads parent, blocks, supersedes, goal, pr, pass and links', () => {
    const es = edgesOfRow('a-look-2', {
      parent: 'a-q-1', blocks: ['b-look-1', 'goal:x'], supersedes: ['a-look-1'], goal: 'career-q1',
      pr: 'https://github.com/johnair01/bars-engine/pull/9', pass: 'mcp-graph-1', links: [{ to: 'c', kind: 'cites' }, { to: 'd', kind: 'nope' }],
    })
    expect(es).toEqual([
      { from: 'row:a-look-2', to: 'row:a-q-1', kind: 'parent' },
      { from: 'row:a-look-2', to: 'row:b-look-1', kind: 'blocks' },
      { from: 'row:a-look-2', to: 'goal:x', kind: 'blocks' },
      { from: 'row:a-look-2', to: 'row:a-look-1', kind: 'supersedes' },
      { from: 'row:a-look-2', to: 'goal:career-q1', kind: 'serves' },
      { from: 'row:a-look-2', to: 'pr:johnair01/bars-engine#9', kind: 'built_by' },
      { from: 'row:a-look-2', to: 'record:mcp-graph-1', kind: 'posted_in' },
      { from: 'row:a-look-2', to: 'row:c', kind: 'cites' },
    ])
  })
  it('drops self-links and duplicates', () => {
    expect(edgesOfRow('a', { blocks: 'a, b, b' })).toEqual([{ from: 'row:a', to: 'row:b', kind: 'blocks' }])
  })
})

describe('edges a ticket implies', () => {
  it('answers its rows, serves its goal, is built by its pull request', () => {
    expect(edgesOfTicket('t1', { rows: ['q-1', 'harbour:3'], draft: { url: 'https://github.com/a/b/pull/4' } }, 'career-q1')).toEqual([
      { from: 'ticket:t1', to: 'row:q-1', kind: 'answers' },
      { from: 'ticket:t1', to: 'goal:career-q1', kind: 'serves' },
      { from: 'ticket:t1', to: 'pr:a/b#4', kind: 'built_by' },
    ])
  })
})

describe('frontier', () => {
  const b = (from: string, to: string): Edge => ({ from, to, kind: 'blocks' })
  it('ranks the open node that unblocks the most first, and leaves out what is done', () => {
    // look-1 and look-2 serve the goal; q-1 blocks both; q-0 blocks q-1; done-1 blocks look-2 but is answered.
    const open = (n: string) => n !== 'row:done-1'
    const f = frontier(['row:look-1', 'row:look-2'], [b('row:q-1', 'row:look-1'), b('row:q-1', 'row:look-2'), b('row:q-0', 'row:q-1'), b('row:done-1', 'row:look-2')], open)
    expect(f.map(i => [i.node, i.unblocks, i.serves])).toEqual([
      ['row:q-0', 3, false], ['row:q-1', 2, false], ['row:look-1', 0, true], ['row:look-2', 0, true],
    ])
  })
  it('stops at the depth it is given', () => {
    const f = frontier(['row:a'], [b('row:b', 'row:a'), b('row:c', 'row:b')], () => true, 1)
    expect(f.map(i => i.node)).toEqual(['row:b', 'row:a'])
  })
})
