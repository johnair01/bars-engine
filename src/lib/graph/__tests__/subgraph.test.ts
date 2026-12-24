import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportGraph, isPrivateDoc, modelId, subgraph } from '../subgraph'
import { fakeReader } from './board-campaign-003'

// The golden export that tests/graph/test_subgraph_export.py validates through the Pydantic models of slice 1/4.
const GOLDEN = join(process.cwd(), 'tests/graph/fixtures/subgraph-campaign-003-depth2.json')
const ROOT = 'record:art-of-abundant-living-raise-awareness-campaign-003'

describe('typed graph 2/4: subgraph within N hops', () => {
  it('depth 2 from the campaign 003 record is the golden export the Pydantic models validate', async () => {
    const got = await subgraph(ROOT, 2, fakeReader())
    const text = JSON.stringify(got, null, 2) + '\n'
    if (process.env.UPDATE_GOLDEN) writeFileSync(GOLDEN, text)
    expect(text).toBe(readFileSync(GOLDEN, 'utf8'))
  })

  it('walks both directions to the depth asked, and no further', async () => {
    const ids = async (d: number) => (await subgraph(ROOT, d, fakeReader())).graph.nodes.map((n) => n.id)
    expect(await ids(0)).toEqual(['council:record:art-of-abundant-living-raise-awareness-campaign-003'])
    expect(await ids(1)).toContain('council:record:art-of-abundant-living-day-002-playable-invitation-001')
    expect(await ids(1)).not.toContain('council:record:private-seed-bar-001')
    expect(await ids(2)).toContain('council:record:private-seed-bar-001')
    expect(await ids(2)).not.toContain('council:row:far-away-look-1')
    expect(await ids(3)).toContain('council:row:far-away-look-1')
  })

  it('a private node leaves only as a structural receipt', async () => {
    const g = await subgraph(ROOT, 2, fakeReader())
    const p = g.graph.nodes.find((n) => n.id === 'council:record:private-seed-bar-001')!
    expect(p).toEqual({ kind: 'record', id: 'council:record:private-seed-bar-001', title: '', attrs: { redacted: true, receipt: `sha256:${'a'.repeat(64)}` } })
    expect(JSON.stringify(g)).not.toContain('My private seed')
    expect(g.redacted).toBe(1)
    expect(isPrivateDoc({ visibility: 'private' })).toBe(true)
    expect(isPrivateDoc({ provenance: { privacy_tier: 'structural_only' } })).toBe(true)
    expect(isPrivateDoc({ visibility: 'public' })).toBe(false)
  })

  it('lists what the models cannot hold instead of bending it', async () => {
    const g = await subgraph(ROOT, 3, fakeReader())
    const reasons = g.omitted.map((o) => `${o.item} :: ${o.reason}`).join('\n')
    expect(reasons).toMatch(/person:agent:claude :: node kind person/)
    expect(reasons).toMatch(/vibeulon:v-002 -minted_by-> record:.* :: minted_by runs from a vibeulon to a quest/)
    expect(reasons).toMatch(/quest:orphan-quest-001 :: a quest needs its campaign/)
    expect(g.graph.edges.find((e) => e.kind === 'minted_by')).toMatchObject({ src: 'council:vibeulon:v-001', dst: 'council:quest:raise-awareness-bar-marketing-intake-wake-001' })
    expect(modelId('pr:johnair01/bars-engine#1473')).toEqual({ id: 'council:pr:johnair01.bars-engine.1473', kind: 'pr' })
    expect(modelId('live:village-001/index.html')).toEqual({ id: 'council:live:village-001:index.html', kind: 'live' })
  })

  it('filters by edge kind, and exports the whole graph', async () => {
    const cites = await subgraph(ROOT, 2, fakeReader(), ['cites'])
    expect(new Set(cites.graph.edges.map((e) => e.kind))).toEqual(new Set(['cites']))
    const all = await exportGraph(fakeReader())
    expect(all.root).toBeNull()
    expect(all.graph.nodes.map((n) => n.id)).toContain('council:row:far-away-look-1')
  })
})
