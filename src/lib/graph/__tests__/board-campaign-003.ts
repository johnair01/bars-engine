import type { BoardEdge, NodeDoc, SubgraphReader } from '../subgraph'

/** Board edges around campaign 003, as board_edges holds them, plus the cases the export must leave out or redact. */
const C3 = 'record:art-of-abundant-living-raise-awareness-campaign-003'
const AT = '2026-12-16T00:00:00.000Z'
export const BOARD_EDGES: BoardEdge[] = [
  { from: 'record:art-of-abundant-living-day-002-playable-invitation-001', to: C3, kind: 'cites', source: 'backfill', createdAt: AT },
  { from: 'record:raise-awareness-playing-the-game-navigation-001', to: C3, kind: 'cites', source: 'backfill', createdAt: AT },
  { from: 'quest:raise-awareness-bar-marketing-intake-wake-001', to: C3, kind: 'serves', source: 'session', createdAt: AT },
  { from: 'vibeulon:v-001', to: 'quest:raise-awareness-bar-marketing-intake-wake-001', kind: 'minted_by', source: 'mcp:award', createdAt: AT },
  // Two hops out: a private seed BAR cites the day-2 record.
  { from: 'record:private-seed-bar-001', to: 'record:art-of-abundant-living-day-002-playable-invitation-001', kind: 'cites', source: 'mcp:bar', createdAt: AT },
  { from: 'ticket:cmxtest01', to: 'record:raise-awareness-playing-the-game-navigation-001', kind: 'cites', source: 'ticket', createdAt: AT },
  { from: 'ticket:cmxtest01', to: 'pr:johnair01/bars-engine#1473', kind: 'built_by', source: 'ticket', createdAt: AT },
  // What the models cannot hold.
  { from: 'vibeulon:v-001', to: 'person:agent:claude', kind: 'held_by', source: 'mcp:award', createdAt: AT },
  { from: 'vibeulon:v-002', to: 'record:raise-awareness-playing-the-game-navigation-001', kind: 'minted_by', source: 'mcp:award', createdAt: AT },
  { from: 'quest:orphan-quest-001', to: C3, kind: 'serves', source: 'session', createdAt: AT },
  // Three hops out: not in a depth-2 read.
  { from: 'row:far-away-look-1', to: 'ticket:cmxtest01', kind: 'answers', source: 'session', createdAt: AT },
]
export const BOARD_DOCS: Record<string, NodeDoc> = {
  [C3]: { title: '30 Days of Visibility — Intersectional Campaign', kind: 'research', status: 'active', path: 'council/research/art-of-abundant-living-raise-awareness-campaign-003.json' },
  'record:art-of-abundant-living-day-002-playable-invitation-001': { title: 'Day 2 — Let people touch the value / intersecting campaign move', kind: 'research', status: 'candidate' },
  'record:raise-awareness-playing-the-game-navigation-001': { title: 'Raise Awareness — player navigation from BAR 002', kind: 'research', status: 'candidate' },
  'record:private-seed-bar-001': { title: 'My private seed', kind: 'bar', private: true, bodySha: 'a'.repeat(64) },
  'quest:raise-awareness-bar-marketing-intake-wake-001': { title: 'The Story That Could Land: BAR-first marketing intake', campaign: 'art-of-abundant-living-raise-awareness-campaign-003' },
}

export function fakeReader(): SubgraphReader & { calls: number } {
  const r = {
    calls: 0,
    async edgesTouching(nodes: string[], kinds?: string[]) {
      r.calls++
      return BOARD_EDGES.filter((e) => (nodes.includes(e.from) || nodes.includes(e.to)) && (!kinds?.length || kinds.includes(e.kind)))
    },
    async allEdges(limit: number) { return BOARD_EDGES.slice(0, limit) },
    async docs(nodes: string[]) { return new Map(nodes.filter((n) => BOARD_DOCS[n]).map((n) => [n, BOARD_DOCS[n]])) },
  }
  return r
}
