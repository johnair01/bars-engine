import { describe, expect, it } from 'vitest'
import { alignmentCheck, edgesOfAlignment, gateBars, readAlignment, walkParents, type Doc } from '../bar-alignment'
import { edgesOfRecord } from '../edges'

// The store as it stood on 2026-12-13 for the Living Animation Workshop chain (read back from the live store).
const store: Record<string, Doc> = {
  'animation-literacy-campaign-001': { kind: 'research', body: 'Animation Literacy Campaign 001' },
  'living-animation-workshop-campaign-001': { kind: 'research', parentId: 'animation-literacy-campaign-001', body: 'The Living Animation Workshop campaign' },
  'living-animation-workshop-capability-quest-001': { kind: 'research', barType: 'quest', parentId: 'living-animation-workshop-campaign-001', body: 'milestone' },
  'living-animation-workshop-developmental-lines-wake-001': { kind: 'bar', parentId: 'living-animation-workshop-capability-quest-001', campaignId: 'living-animation-workshop-campaign-001', body: 'lines' },
  'generative-culture-engine-campaign-001': { kind: 'research', body: 'Generative Culture Engine' },
  'some-receipt-001': { kind: 'research', body: 'a receipt' },
  'not-a-campaign-note': { kind: 'research', body: 'a note' },
  'orphan-bar-001': { kind: 'bar', parentId: 'gone-001', body: 'x' },
}
const lookup = async (id: string) => store[id] ?? null

const LAW = 'living-animation-workshop-campaign-001'
const WAKE = 'living-animation-workshop-developmental-lines-wake-001'
const bar = (over: Doc = {}): Doc => ({ kind: 'bar', path: 'council/research/x.md', body: 'text', provenance: 'author', ...over })
const aligned = (over: Doc = {}) => ({ status: 'aligned', campaign: LAW, parent: WAKE, milestone: 'establish accessible instrument capacities', ...over })
const check = (data: Doc) => alignmentCheck('new-bar-001', data, lookup)

describe('a valid campaign-linked BAR', () => {
  it('passes with campaign, parent chain and milestone', async () => {
    const r = await check(bar({ alignment: aligned() }))
    expect(r.errors).toEqual([])
    expect(r.alignment).toMatchObject({ status: 'aligned', campaign: LAW, parent: WAKE, secondary: [] })
  })
  it('defaults the parent to the campaign and reads campaignId and parentId', async () => {
    expect((await check(bar({ alignment: { status: 'aligned', milestone: 'm' }, campaignId: LAW }))).alignment).toMatchObject({ campaign: LAW, parent: LAW })
    expect((await check(bar({ alignment: { status: 'aligned', milestone: 'm' }, campaignId: LAW, parentId: WAKE }))).ok).toBe(true)
  })
  it('accepts an evidenced secondary relationship', async () => {
    const r = await check(bar({ alignment: aligned({ secondary: [{ campaign: 'generative-culture-engine-campaign-001', evidence: ['some-receipt-001'] }] }) }))
    expect(r.errors).toEqual([])
    expect(r.alignment).toMatchObject({ secondary: [{ campaign: 'generative-culture-engine-campaign-001', evidence: ['some-receipt-001'] }] })
  })
})

describe('missing, dangling and contradictory alignment', () => {
  it('refuses a BAR with no alignment, and says text is not a link', async () => {
    const r = await check(bar({ body: `serves ${LAW}` }))
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toMatch(/declares its campaign/)
  })
  it('refuses a dangling campaign, never inventing the id', async () => {
    expect((await check(bar({ alignment: aligned({ campaign: 'sourcecred-campaign-001', parent: undefined }) }))).errors.join()).toMatch(/dangling/)
  })
  it('refuses a record that is not a campaign', async () => {
    expect((await check(bar({ alignment: aligned({ campaign: 'not-a-campaign-note', parent: undefined }) }))).errors.join()).toMatch(/not a campaign/)
  })
  it('refuses a dangling parent and a parent chain that never reaches the campaign', async () => {
    expect((await check(bar({ alignment: aligned({ parent: 'nope-001' }) }))).errors.join()).toMatch(/dangling/)
    expect((await check(bar({ alignment: aligned({ parent: 'orphan-bar-001' }) }))).errors.join()).toMatch(/gone-001|dangling/)
    expect((await check(bar({ alignment: aligned({ campaign: 'generative-culture-engine-campaign-001', parent: WAKE }) }))).errors.join()).toMatch(/does not lead to campaign/)
  })
  it('refuses a missing milestone, prose ids and a self-parent', async () => {
    expect((await check(bar({ alignment: aligned({ milestone: ' ' }) }))).errors.join()).toMatch(/milestone/)
    expect((await check(bar({ alignment: aligned({ parent: 'the quest we did' }) }))).errors.join()).toMatch(/record id/)
    expect((await alignmentCheck('new-bar-001', bar({ alignment: aligned({ parent: 'new-bar-001' }) }), lookup)).errors.join()).toMatch(/own campaign or parent/)
  })
  it('refuses fields that contradict each other', async () => {
    expect((await check(bar({ campaignId: 'generative-culture-engine-campaign-001', alignment: aligned() }))).errors.join()).toMatch(/contradicts campaignId/)
    expect((await check(bar({ parentId: 'orphan-bar-001', alignment: aligned() }))).errors.join()).toMatch(/contradicts parentId/)
    expect((await check(bar({ alignment: { status: 'unaligned', reason: 'seed', campaign: LAW } }))).errors.join()).toMatch(/pick one/)
  })
  it('refuses a secondary without evidence, with absent evidence, or repeating the primary', async () => {
    const gce = 'generative-culture-engine-campaign-001'
    expect((await check(bar({ alignment: aligned({ secondary: [{ campaign: gce }] }) }))).errors.join()).toMatch(/needs evidence/)
    expect((await check(bar({ alignment: aligned({ secondary: [{ campaign: gce, evidence: ['missing-001'] }] }) }))).errors.join()).toMatch(/does not hold/)
    expect((await check(bar({ alignment: aligned({ secondary: [{ campaign: LAW, evidence: ['some-receipt-001'] }] }) }))).errors.join()).toMatch(/repeats the primary/)
  })
})

describe('private seeds', () => {
  it('accepts an explicitly unaligned seed with a reason, and writes no edge', async () => {
    const data = bar({ alignment: { status: 'unaligned', reason: 'private seed, not yet placed' } })
    expect((await check(data)).ok).toBe(true)
    expect(edgesOfAlignment('new-bar-001', data)).toEqual([])
  })
  it('refuses unaligned without a reason, and warns when the text names a campaign without an edge', async () => {
    expect((await check(bar({ alignment: { status: 'unaligned' } }))).errors.join()).toMatch(/why/)
    const r = await check(bar({ body: `this is about ${LAW}`, alignment: { status: 'unaligned', reason: 'seed' } }))
    expect(r.ok).toBe(true)
    expect(r.warnings.join()).toMatch(/text alone is not a link/)
  })
})

describe('the write gate', () => {
  const w = (docId: string, data: Doc, mode?: string) => ({ collection: 'records', docId, mode, data })
  it('refuses a new BAR without alignment and passes one that has it', async () => {
    const g = await gateBars([w('a-001', bar()), w('b-001', bar({ alignment: aligned() }))], lookup)
    expect(g.map(x => [x.docId, !!x.refusal])).toEqual([['a-001', true], ['b-001', false]])
  })
  it('leaves non-BAR records and existing BARs without alignment alone (no retroactive edits)', async () => {
    const g = await gateBars([w('c-001', { kind: 'research', path: 'council/research/c.md', body: 'x' }), w(WAKE, bar({ campaignId: LAW }))], lookup)
    expect(g).toEqual([])
  })
  it('judges an update against the stored record and a campaign written in the same call', async () => {
    const same = await gateBars([
      w('new-campaign-001', { kind: 'research', path: 'council/research/n.md', body: 'a campaign' }),
      w('child-001', bar({ alignment: { status: 'aligned', campaign: 'new-campaign-001', milestone: 'first' } })),
    ], lookup)
    expect(same.find(x => x.docId === 'child-001')?.refusal).toBeNull()
    const upd = await gateBars([w(WAKE, { alignment: { status: 'aligned', campaign: 'generative-culture-engine-campaign-001', milestone: 'm' } }, 'update')], lookup)
    expect(upd[0].refusal).toMatch(/contradicts campaignId/)
  })
})

describe('persisted edges and readback', () => {
  it('turns a validated alignment into serves, parent and cites edges', () => {
    const data = bar({ alignment: aligned({ secondary: [{ campaign: 'generative-culture-engine-campaign-001', evidence: ['some-receipt-001'] }] }) })
    expect(edgesOfRecord('new-bar-001', data)).toEqual(expect.arrayContaining([
      { from: 'record:new-bar-001', to: `record:${LAW}`, kind: 'serves' },
      { from: 'record:new-bar-001', to: `record:${WAKE}`, kind: 'parent' },
      { from: 'record:new-bar-001', to: 'record:generative-culture-engine-campaign-001', kind: 'cites' },
      { from: 'record:new-bar-001', to: 'record:some-receipt-001', kind: 'cites' },
    ]))
  })
  it('reads the ancestry back and separates a persisted edge from text that only names a campaign', async () => {
    const doc = bar({ body: `see ${LAW} and generative-culture-engine-campaign-001`, alignment: aligned() })
    store['read-bar-001'] = { ...doc, parentId: WAKE }
    const edges = [{ node: `record:${LAW}`, kind: 'serves' }, { node: `record:${WAKE}`, kind: 'parent' }]
    const r = await readAlignment('read-bar-001', lookup, async () => edges)
    expect(r?.ancestry).toEqual(['read-bar-001', WAKE, 'living-animation-workshop-capability-quest-001', LAW, 'animation-literacy-campaign-001'])
    expect(r?.campaignOnChain).toBe(true)
    expect(r?.declaredEdges.every(e => e.persisted)).toBe(true)
    expect(r?.textMentionsWithoutEdge).toEqual(['generative-culture-engine-campaign-001'])
    expect((await readAlignment('read-bar-001', lookup, async () => []))?.declaredEdges.some(e => !e.persisted)).toBe(true)
  })
  it('walks a loop and a broken chain without hanging', async () => {
    const loop: Record<string, Doc> = { a: { parentId: 'b' }, b: { parentId: 'a' } }
    expect((await walkParents('a', async id => loop[id] ?? null)).loop).toBe(true)
    expect((await walkParents('orphan-bar-001', lookup)).broken).toBe('gone-001')
  })
})

describe('regression: the SourceCred developmental-discernment insight BAR', () => {
  const insight: Doc = { kind: 'bar', parentId: WAKE, inherits: [WAKE], body: 'Author insights Dec 13: capacities develop as AQAL lines ...', provenance: 'Author conversation Dec 13 2026' }
  it('had no campaign relationship: no edge, no campaignId, legacy status', async () => {
    store['sourcecred-developmental-discernment-insight-001'] = insight
    const r = await readAlignment('sourcecred-developmental-discernment-insight-001', lookup, async () => [{ node: `record:${WAKE}`, kind: 'inherits' }])
    expect(r?.status).toBe('undeclared')
    expect(r?.campaign).toBeNull()
    expect(edgesOfRecord('sourcecred-developmental-discernment-insight-001', insight).some(e => e.kind === 'serves')).toBe(false)
  })
  it('is refused as a new BAR with no alignment, and passes with its explicit Living Animation Workshop relationship', async () => {
    expect((await alignmentCheck('sourcecred-developmental-discernment-insight-001', insight, lookup)).ok).toBe(false)
    const fixed = { ...insight, campaignId: LAW, alignment: aligned({ milestone: 'living-animation-workshop-capability-quest-001' }) }
    expect((await alignmentCheck('sourcecred-developmental-discernment-insight-001', fixed, lookup)).errors).toEqual([])
  })
})
