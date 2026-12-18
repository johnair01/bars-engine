import { describe, expect, it } from 'vitest'
import { BAR_QUERY_TOOLS, BAR_RECORD_KINDS, BarQueryError, COLLECTIVE_PROVENANCE_RULE, nativeAccess, nativeView, parseFilters, resolveRange, ticketRefs, zonedStartUtc } from '../bar-query'
import { READ_ONLY_TOOLS } from '@/lib/mcp-oauth'

describe('BAR Query Foundry 001: windows', () => {
  it('Dec 3–9 Pacific is 08:00Z to 08:00Z, end excluded', () => {
    const r = resolveRange({ fromDate: '2026-12-03', toDate: '2026-12-09', timeZone: 'America/Los_Angeles' })
    expect(r.from?.toISOString()).toBe('2026-12-03T08:00:00.000Z')
    expect(r.to?.toISOString()).toBe('2026-12-10T08:00:00.000Z')
  })
  it('follows daylight saving: Pacific midnight is 07:00Z in July and across the March change', () => {
    expect(zonedStartUtc('2026-07-01', 'America/Los_Angeles').toISOString()).toBe('2026-07-01T07:00:00.000Z')
    expect(zonedStartUtc('2026-03-08', 'America/Los_Angeles').toISOString()).toBe('2026-03-08T08:00:00.000Z')
    expect(zonedStartUtc('2026-03-09', 'America/Los_Angeles').toISOString()).toBe('2026-03-09T07:00:00.000Z')
  })
  it('refuses a zone-less instant, a day with no zone, mixed forms, and an empty window', () => {
    expect(() => resolveRange({ from: '2026-12-03T00:00:00' })).toThrow(BarQueryError)
    expect(() => resolveRange({ fromDate: '2026-12-03' })).toThrow(/timeZone/)
    expect(() => resolveRange({ from: '2026-12-03T00:00:00Z', fromDate: '2026-12-03', timeZone: 'UTC' })).toThrow(/not both/)
    expect(() => resolveRange({ from: '2026-12-04T00:00:00Z', to: '2026-12-03T00:00:00Z' })).toThrow(/empty/)
    expect(() => resolveRange({ fromDate: '2026-12-03', timeZone: 'Mars/Base' })).toThrow(/IANA/)
  })
})

describe('BAR Query Foundry 001: access and shape', () => {
  it('a player sees public plus their own; the council key sees public unless it asks', () => {
    expect(nativeAccess({ viewer: { kind: 'player', playerId: 'p1' }, includePrivate: false })).toEqual({ OR: [{ visibility: 'public' }, { creatorId: 'p1' }] })
    expect(nativeAccess({ viewer: { kind: 'agent' }, includePrivate: false })).toEqual({ visibility: 'public' })
    expect(nativeAccess({ viewer: { kind: 'agent' }, includePrivate: true })).toEqual({})
  })
  it('a player grant never reads candidates or asks for private', () => {
    const p = { kind: 'player', playerId: 'p1' } as const
    expect(() => parseFilters({ source: 'research_candidate' }, p)).toThrow(BarQueryError)
    expect(() => parseFilters({ includePrivate: true }, p)).toThrow(BarQueryError)
    expect(parseFilters({}, p).source).toBe('native')
  })
  it('search needs words; ticket references are text matches only', () => {
    expect(() => parseFilters({}, { kind: 'agent' }, true)).toThrow(/query/)
    expect(ticketRefs('Ticket `cmxg5dm1900w32oehj363asc0` and ticket cmxflm10h00rc2oeh3kg211zh')).toEqual(['cmxg5dm1900w32oehj363asc0', 'cmxflm10h00rc2oeh3kg211zh'])
    expect(ticketRefs(null)).toEqual([])
  })
  it('the three tools are read-only, in the council:read list, and candidate kinds mirror the ontology (research is a BAR)', () => {
    for (const t of BAR_QUERY_TOOLS) { expect(t.annotations.readOnlyHint).toBe(true); expect(READ_ONLY_TOOLS).toContain(t.name) }
    expect([...BAR_RECORD_KINDS]).toEqual(['research', 'bar'])
  })
})

describe('BAR Query Foundry 001: collective provenance starts at publish (NPG-10)', () => {
  type NativeRow = Parameters<typeof nativeView>[0]
  const row = (over: Partial<NativeRow> = {}): NativeRow => ({
    id: 'bar-1', title: 'A public BAR', description: 'A public BAR with a history.', type: 'insight', status: 'active',
    visibility: 'public', createdAt: new Date('2026-12-01T00:00:00.000Z'), creatorId: 'p1', claimedById: null,
    archivedAt: null, isSystem: true, isExemplar: false, campaignRef: null, parentId: null, rootId: null,
    collapsedFromQuestId: null, sourceBarId: 'source-bar-1', forkedFromId: 'fork-bar-1', mergedIntoId: null,
    lensId: null, lensGoalId: null, gardenId: null, questSource: 'quest-source', evidenceKind: 'evidence-kind',
    source321SessionId: 'session-321', proposedByAgentId: 'agent-prop', gmFace: null, hexagramId: null,
    twineStoryId: null, inviteId: null, collapsedFromInstanceId: null,
    strandMetadata: JSON.stringify({ provenance: { publishedAt: '2026-12-10T00:00:00.000Z' } }),
    ...over,
  })

  it('another viewer reads a public BAR provenance from publish time only; its creator reads the whole provenance', () => {
    const bar = row()
    const other = nativeView(bar, true, { kind: 'player', playerId: 'p2' })
    const agent = nativeView(bar, true, { kind: 'agent' })
    for (const view of [other, agent]) {
      expect(view.provenance).toEqual({ publishedAt: '2026-12-10T00:00:00.000Z' })
      for (const field of COLLECTIVE_PROVENANCE_RULE.dropped) expect(view.provenance).not.toHaveProperty(field)
    }
    expect(COLLECTIVE_PROVENANCE_RULE.kept).toEqual(['publishedAt'])

    const creator = nativeView(bar, true, { kind: 'player', playerId: 'p1' })
    expect(creator.provenance).toMatchObject({
      publishedAt: '2026-12-10T00:00:00.000Z', questSource: 'quest-source', evidenceKind: 'evidence-kind',
      source321SessionId: 'session-321', proposedByAgentId: 'agent-prop', sourceBarId: 'source-bar-1',
      forkedFromId: 'fork-bar-1', isSystem: true,
    })
  })

  it('a BAR that was public from birth uses createdAt as its publish time', () => {
    const view = nativeView(row({ strandMetadata: null }), true, { kind: 'player', playerId: 'p2' })
    expect(view.provenance).toEqual({ publishedAt: '2026-12-01T00:00:00.000Z' })
  })
})
