import { describe, expect, it, vi } from 'vitest'
import { writeEdgesBatch } from '../edges-write'
import { edgesOfRecord, edgesOfRow, edgesOfTicket, frontier, liveBuiltBy, mentionsIn, nodeId, prNode, type Edge } from '../edges'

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

describe('BAR provenance links (Wendell 2026-12-12: "What a bar gets created how its provenance tracked")', () => {
  it('reads prose mentions of live games, records and tickets', () => {
    expect(mentionsIn('see /live/rain-bell-foundry-001/plant.js and records/rain-bell-first-ripe-quest-001, ticket:cmx1')).toEqual([
      'live:rain-bell-foundry-001', 'record:rain-bell-first-ripe-quest-001', 'ticket:cmx1',
    ])
    expect(mentionsIn('nothing here, rain-bell-first-ripe-quest-001 bare')).toEqual([])
  })
  it('links a BAR record to its quest and the records its provenance names', () => {
    const es = edgesOfRecord('rain-bell-first-ripe-quest-001-show', {
      parent: 'rain-bell-first-ripe-quest-001', campaign: 'living-sects-campaign-001',
      provenance: { source: 'rain-bell-first-ripe-quest-001-wake', unpacking: 'rain-bell-first-ripe-quest-001-open',
        deckBlob: '17a4f33f6fae21d210d43f38936d3c81b57feab3', asset: 'uaf:obj@a0a4' },
      body: 'Published to https://bars-engine.vercel.app/live/rain-bell-foundry-001/index.html',
    })
    expect(es).toEqual([
      { from: 'record:rain-bell-first-ripe-quest-001-show', to: 'record:rain-bell-first-ripe-quest-001', kind: 'parent' },
      { from: 'record:rain-bell-first-ripe-quest-001-show', to: 'record:rain-bell-first-ripe-quest-001-wake', kind: 'cites' },
      { from: 'record:rain-bell-first-ripe-quest-001-show', to: 'record:rain-bell-first-ripe-quest-001-open', kind: 'cites' },
      { from: 'record:rain-bell-first-ripe-quest-001-show', to: 'record:living-sects-campaign-001', kind: 'serves' },
      { from: 'record:rain-bell-first-ripe-quest-001-show', to: 'live:rain-bell-foundry-001', kind: 'cites' },
    ])
  })
  it('links a look row to the live game and record its prose names', () => {
    const es = edgesOfRow('hwc002-dressed-homestead-rainbell-look-1', {
      record: 'homestead-weeds-crops-001-receipt',
      research: 'the candidate ripe recipe at /live/rain-bell-foundry-001/plant.js',
      play: 'https://bars-engine.vercel.app/live/village-homestead-002/index.html?fresh=1',
    })
    expect(es).toEqual([
      { from: 'row:hwc002-dressed-homestead-rainbell-look-1', to: 'record:homestead-weeds-crops-001-receipt', kind: 'cites' },
      { from: 'row:hwc002-dressed-homestead-rainbell-look-1', to: 'live:village-homestead-002', kind: 'cites' },
      { from: 'row:hwc002-dressed-homestead-rainbell-look-1', to: 'live:rain-bell-foundry-001', kind: 'cites' },
    ])
  })
  it('makes a finished ticket the builder of the live games its result names, shown in its look', () => {
    const es = edgesOfTicket('cmxkk6bmr', { look: 'hwc-look-1' }, undefined,
      { result: 'Rain bell live in /live/village-homestead-002/ (crop-rainbell.js); follow-up ticket:cmxkpytew' })
    expect(es).toEqual([
      { from: 'ticket:cmxkk6bmr', to: 'row:hwc-look-1', kind: 'shown_in' },
      { from: 'live:village-homestead-002', to: 'ticket:cmxkk6bmr', kind: 'built_by' },
      { from: 'ticket:cmxkk6bmr', to: 'ticket:cmxkpytew', kind: 'cites' },
    ])
  })
  it('reads the record behind a live put only from `<lane>:<record id>`', () => {
    expect(liveBuiltBy('rain-bell-foundry-001/plant.js', 'chatgpt:rain-bell-first-ripe-quest-001'))
      .toEqual({ from: 'live:rain-bell-foundry-001', to: 'record:rain-bell-first-ripe-quest-001', kind: 'built_by' })
    expect(liveBuiltBy('x/a.js', 'Calm the village thread')).toBeNull()
    expect(liveBuiltBy('x/a.js', undefined)).toBeNull()
  })
})

describe('ids a row names', () => {
  it('never splits a sentence in blocks into made-up row nodes', () => {
    const es = edgesOfRow('r1', { blocks: 'fnl-look-2, waits on the look then the build', parent: 'p-1' })
    expect(es.filter(e => e.kind === 'blocks').map(e => e.to)).toEqual(['row:fnl-look-2'])
    expect(es).toContainEqual({ from: 'row:r1', to: 'row:p-1', kind: 'parent' })
  })
})


describe('writeEdgesBatch', () => {
  it('writes edges in one createMany plus one revive, dropping duplicates', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 })
    const updateMany = vi.fn().mockResolvedValue({ count: 0 })
    const db = { boardEdge: { createMany, updateMany } } as never
    const n = await writeEdgesBatch(db, [
      { from: 'ticket:a', to: 'row:x', kind: 'answers' },
      { from: 'ticket:a', to: 'row:x', kind: 'answers' },
      { from: 'ticket:b', to: 'row:y', kind: 'answers' },
    ], 'backfill')
    expect(n).toBe(2)
    expect(createMany).toHaveBeenCalledTimes(1)
    expect(createMany.mock.calls[0][0].skipDuplicates).toBe(true)
    expect(createMany.mock.calls[0][0].data).toHaveLength(2)
    expect(updateMany).toHaveBeenCalledTimes(1)
  })
  it('does nothing for no edges', async () => {
    const createMany = vi.fn(); const updateMany = vi.fn()
    expect(await writeEdgesBatch({ boardEdge: { createMany, updateMany } } as never, [], 's')).toBe(0)
    expect(createMany).not.toHaveBeenCalled()
  })
})
