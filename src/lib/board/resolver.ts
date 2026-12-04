/**
 * @file The graph-aware resolver: from a node and an intent, the next moves that are eligible, in a fixed order
 * (spec FR-001 to FR-007, .specify/specs/council-graph-aware-orchestration).
 * @description Pure. It reads a snapshot and writes nothing, calls no clock and no random source, so the same
 * snapshot, policy and intent give the same answer on every fresh client. It routes only on recorded edges and
 * states; guessing which nodes relate is the semantic extractor's job, outside this file (FR-007). Unknown is not
 * false: an edge with no evidence is returned as `unknown`, never dropped and never promoted to a block (FR-005).
 */
import { nodeId, type EdgeKind } from './edges'
import { POLICY_V1, type Boundary, type LaneMode, type NodeState, type ResolverPolicy } from './resolver-policy'

export interface SnapNode { id: string; state: NodeState; title?: string }
export interface SnapEdge {
  from: string; to: string; kind: EdgeKind
  /** Who wrote it (`BoardEdge.source`). Empty means nobody can say, so the edge is unverified. */
  source: string
  /** ISO time the edge was written; with `asOf` this decides staleness. */
  at?: string
  retired?: boolean
}
export interface SnapTicket { id: string; state: string; lane: string; node: string }
/** A ruling Wendell gave on a subject. Two live rulings on one subject with different values conflict. */
export interface SnapRuling { id: string; subject: string; value: string; superseded?: boolean }
export interface Snapshot {
  /** The snapshot's own time, an ISO string; the resolver never reads the wall clock. */
  asOf: string
  nodes: SnapNode[]
  edges: SnapEdge[]
  tickets: SnapTicket[]
  rulings?: SnapRuling[]
}
export interface Intent { node: string; operation?: 'advance' | 'start' | 'unblock' }

export interface ActionEvidence { exists: boolean; claimValidated: boolean; authorized: boolean }
export interface Action {
  move: string
  node: string
  owner: string
  reason: string
  prerequisites: string[]
  sources: string[]
  expected: string
  validator: string
  lane: LaneMode
  boundary: Boundary
  /** The existing ticket for this node, so a worker never posts a second one; else the key a new ticket must carry. */
  ticket: string | null
  idempotencyKey: string
  /** Distance from the asked node along blocks edges; larger comes first (dependencies before dependents). */
  depth: number
  concurrent: boolean
  evidence: ActionEvidence
}
export interface UnknownEdge { from: string; to: string; kind: string; why: 'no-evidence' | 'unauthorized-source' | 'unknown-node' }
export interface Resolution {
  policy: string
  node: string
  actions: Action[]
  blocker: { reason: string; detail: string[] } | null
  unknown: UnknownEdge[]
  stale: { from: string; to: string; kind: string }[]
  conflicts: { subject: string; rulings: string[] }[]
  cycle: string[] | null
  truncated: boolean
  visited: number
}

const DAY = 86_400_000
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function typeOf(id: string): string { const i = id.indexOf(':'); return i > 0 ? id.slice(0, i) : 'row' }

/** Resolve the next moves for `intent` on `snap` under `policy`. */
export function resolveNext(snap: Snapshot, intent: Intent, policy: ResolverPolicy = POLICY_V1): Resolution {
  const start = nodeId(intent.node)
  const nodes = new Map(snap.nodes.map(n => [n.id, n]))
  const asOf = Date.parse(snap.asOf)
  const out: Resolution = { policy: policy.version, node: start, actions: [], blocker: null, unknown: [], stale: [], conflicts: [], cycle: null, truncated: false, visited: 0 }

  // Edges are judged once: retired or stale edges are not followed; the rest are followed, unverified ones as unknown.
  const dependsOn = new Map<string, SnapEdge[]>() // node -> the `blocks` edges into it (its dependencies)
  const seenEdge = new Set<string>()
  for (const e of [...snap.edges].sort((a, b) => byId(`${a.from}|${a.to}|${a.kind}`, `${b.from}|${b.to}|${b.kind}`))) {
    const k = `${e.from}|${e.to}|${e.kind}`
    if (seenEdge.has(k)) continue
    seenEdge.add(k)
    if (e.kind !== 'blocks') continue
    if (e.retired || (e.at && Number.isFinite(asOf) && asOf - Date.parse(e.at) > policy.staleDays * DAY)) {
      out.stale.push({ from: e.from, to: e.to, kind: e.kind }); continue
    }
    ;(dependsOn.get(e.to) ?? dependsOn.set(e.to, []).get(e.to)!).push(e)
  }

  const ticketOf = (n: string) => snap.tickets
    .filter(t => t.node === n && ['ready', 'claimed', 'held'].includes(t.state)).sort((a, b) => byId(a.id, b.id))[0] ?? null

  const live = (n: string): NodeState => nodes.get(n)?.state ?? 'unknown'

  // Walk the hard dependencies breadth-first, bounded and cycle-safe. A dependency is followed only when its edge has
  // a trusted source and its node is known; anything else is reported unknown and never blocks.
  const depth = new Map<string, number>([[start, 0]])
  const follow = new Map<string, SnapEdge[]>() // node -> followed dependency edges
  let ring = [start]
  let budget = policy.maxNodes
  for (let d = 0; d < policy.maxDepth && ring.length; d++) {
    const next: string[] = []
    for (const n of ring.sort(byId)) {
      for (const e of dependsOn.get(n) ?? []) {
        if (!e.source) { out.unknown.push({ from: e.from, to: e.to, kind: e.kind, why: 'no-evidence' }); continue }
        if (!policy.trustedSources.some(s => e.source === s || e.source.startsWith(`${s}:`))) {
          out.unknown.push({ from: e.from, to: e.to, kind: e.kind, why: 'unauthorized-source' }); continue
        }
        if (!nodes.has(e.from)) { out.unknown.push({ from: e.from, to: e.to, kind: e.kind, why: 'unknown-node' }); continue }
        ;(follow.get(n) ?? follow.set(n, []).get(n)!).push(e)
        if (depth.has(e.from)) continue
        if (budget-- <= 0) { out.truncated = true; continue }
        depth.set(e.from, d + 1)
        next.push(e.from)
      }
    }
    ring = next
  }
  if (ring.length) out.truncated = true
  out.visited = depth.size
  out.cycle = findCycle(follow, start)

  // Conflicting rulings: two live rulings on one subject that disagree stop the walk for that subject.
  const bySubject = new Map<string, SnapRuling[]>()
  for (const r of snap.rulings ?? []) if (!r.superseded) (bySubject.get(r.subject) ?? bySubject.set(r.subject, []).get(r.subject)!).push(r)
  for (const [subject, rs] of [...bySubject].sort((a, b) => byId(a[0], b[0]))) {
    if (new Set(rs.map(r => r.value)).size > 1) out.conflicts.push({ subject, rulings: rs.map(r => r.id).sort(byId) })
  }

  out.unknown.sort((a, b) => byId(`${a.from}|${a.to}`, `${b.from}|${b.to}`))
  out.stale.sort((a, b) => byId(`${a.from}|${a.to}`, `${b.from}|${b.to}`))

  if (!nodes.has(start)) {
    out.blocker = { reason: 'unknown-node', detail: [`${start} is not in the snapshot; record it before anything can route on it`] }
    return out
  }
  if (out.cycle) {
    out.blocker = { reason: 'cycle', detail: out.cycle }
    return out
  }
  if (out.conflicts.length) {
    out.blocker = { reason: 'conflicting-rulings', detail: out.conflicts.map(c => `${c.subject}: ${c.rulings.join(' vs ')}`) }
    return out
  }
  if (live(start) === 'done') {
    out.blocker = { reason: 'already-done', detail: [`${start} is done`] }
    return out
  }

  // Leaves: open nodes in the tree whose own followed dependencies are all done. The start node counts as a leaf
  // when nothing it waits on is still open.
  const openIn = (n: string) => (follow.get(n) ?? []).filter(e => live(e.from) !== 'done')
  const leaves = [...depth.keys()].filter(n => live(n) !== 'done' && openIn(n).length === 0).sort(byId)
  const actions: Action[] = []
  for (const n of leaves) {
    const rule = policy.moves[typeOf(n)]
    if (!rule) { out.blocker = { reason: 'no-rule', detail: [`policy ${policy.version} has no move for ${typeOf(n)} nodes (${n})`] }; return out }
    const t = ticketOf(n)
    const state = live(n)
    const move = t && rule.move !== 'claim-ticket' ? 'claim-ticket' : rule.move
    const edges = snap.edges.filter(e => e.from === n || e.to === n).sort((a, b) => byId(a.source, b.source))
    actions.push({
      move, node: n, owner: rule.owner,
      reason: n === start ? `${n} is open and nothing it waits on is open` : `${n} is open and blocks ${start} at depth ${depth.get(n)}`,
      prerequisites: (follow.get(n) ?? []).map(e => e.from).sort(byId),
      sources: [...new Set(edges.map(e => e.source).filter(Boolean))].sort(byId),
      expected: rule.expected, validator: rule.validator, lane: t && rule.move !== 'claim-ticket' ? 'automatic' : rule.lane,
      boundary: rule.boundary, ticket: t?.id ?? null, idempotencyKey: `resolve:${policy.version}:${n}:${move}`,
      depth: depth.get(n) ?? 0, concurrent: false,
      evidence: { exists: nodes.has(n), claimValidated: state !== 'unknown', authorized: rule.boundary === 'none' || edges.every(e => !!e.source) },
    })
  }
  // Order: dependencies before dependents (deeper first), then node id. Priority is never invented here.
  actions.sort((a, b) => b.depth - a.depth || byId(a.node, b.node))
  for (const a of actions) a.concurrent = actions.filter(o => o.depth === a.depth).length > 1
  out.actions = actions
  if (!actions.length) out.blocker = { reason: 'no-eligible-action', detail: [`${start} waits on nodes whose state the store cannot say`] }
  return out
}

/** The first cycle among followed dependency edges reachable from `start` (sorted node ids), or null. */
function findCycle(follow: Map<string, SnapEdge[]>, start: string): string[] | null {
  const state = new Map<string, 1 | 2>() // 1 on the current path, 2 finished
  const path: string[] = []
  const visit = (n: string): string[] | null => {
    state.set(n, 1); path.push(n)
    for (const e of [...(follow.get(n) ?? [])].sort((a, b) => byId(a.from, b.from))) {
      const s = state.get(e.from)
      if (s === 1) return path.slice(path.indexOf(e.from)).sort(byId)
      if (!s) { const c = visit(e.from); if (c) return c }
    }
    path.pop(); state.set(n, 2)
    return null
  }
  return visit(start)
}
