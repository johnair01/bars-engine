/**
 * @file Which open work holds back the most other work, read from the graph (record `graph-logjam-regression-001`).
 * @description `frontier` in edges.ts counts the open nodes downstream of each node. That count answered 0 for every
 * campaign milestone, because milestones say what they wait on in their body (`depends: [1, 2]`) and no edge was ever
 * made from it. This file projects those declarations into `blocks` edges, keeps where each came from, and then tells
 * three things apart that one number hid: how much waits on a blocker (reach), how much closing it alone would make
 * ready (readies), and what the store cannot say (unknown gates, unresolved numbers, contradictions, cycles).
 *
 * Pure: the same snapshot always answers the same lines in the same order. Reading the store is edges-db.ts's job.
 */
import { nodeId, type OpenState } from './edges'

/** A record as the projection reads it: its node, the campaigns it serves, and its stored document. */
export interface DependsSource { node: string; campaigns: string[]; doc: Record<string, unknown> }

/** X blocks Y, and where the graph learned it: a stored `blocks` edge, or a field of Y's body. */
export interface BlockEdge { from: string; to: string; source: 'edge' | 'body.depends' | 'body.dependsOn' }

export interface DependsIssue {
  node: string
  /** What was written: a milestone number, an id, or the node a `depends` link names. */
  ref: string
  reason: 'unresolved' | 'ambiguous' | 'contradicts_body' | 'undeclared_link'
  detail: string
}

export interface DependsProjection { edges: BlockEdge[]; issues: DependsIssue[] }

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function bodyOf(doc: Record<string, unknown>): Record<string, unknown> {
  const b = doc.body
  if (b && typeof b === 'object' && !Array.isArray(b)) return b as Record<string, unknown>
  if (typeof b !== 'string' || !b.trimStart().startsWith('{')) return {}
  try {
    const p: unknown = JSON.parse(b)
    return p && typeof p === 'object' && !Array.isArray(p) ? p as Record<string, unknown> : {}
  } catch { return {} }
}

const milestoneNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null)

/**
 * The `blocks` edges records declare in their bodies. `depends: [n]` names a milestone by number among the records that
 * serve the same campaign; `dependsOn: [id]` names a record. A number no sibling or several siblings carry makes no
 * edge and is reported. A `links` entry of kind `depends` is not an edge kind, so the graph drops it: here it is
 * reported, never turned into an edge, because the ones in the store run against the bodies they sit beside.
 */
export function projectDepends(sources: DependsSource[]): DependsProjection {
  const issues: DependsIssue[] = []
  const edges = new Map<string, BlockEdge>()
  const byNumber = new Map<string, Set<string>>()
  const bodies = new Map(sources.map(s => [s.node, bodyOf(s.doc)]))
  for (const s of sources) {
    const n = milestoneNumber(bodies.get(s.node)!.number)
    if (n === null) continue
    for (const c of s.campaigns) {
      const k = `${c}|${n}`
      ;(byNumber.get(k) ?? byNumber.set(k, new Set()).get(k)!).add(s.node)
    }
  }
  const add = (from: string, to: string, source: BlockEdge['source']) => {
    if (!edges.has(`${from}|${to}`)) edges.set(`${from}|${to}`, { from, to, source })
  }
  for (const s of sources) {
    const body = bodies.get(s.node)!
    for (const raw of Array.isArray(body.depends) ? body.depends : []) {
      const n = milestoneNumber(raw)
      if (n === null) {
        issues.push({ node: s.node, ref: String(raw), reason: 'unresolved', detail: '`depends` holds milestone numbers; this is not one' })
        continue
      }
      const hits = new Set(s.campaigns.flatMap(c => [...(byNumber.get(`${c}|${n}`) ?? [])]))
      if (hits.size === 1) add([...hits][0], s.node, 'body.depends')
      else if (!hits.size) issues.push({ node: s.node, ref: String(n), reason: 'unresolved', detail: `no record serving the same campaign carries number ${n}` })
      else issues.push({ node: s.node, ref: String(n), reason: 'ambiguous', detail: `number ${n} is carried by ${[...hits].sort(cmp).join(', ')}` })
    }
    for (const raw of Array.isArray(body.dependsOn) ? body.dependsOn : []) {
      if (typeof raw !== 'string' || !raw.trim() || /\s/.test(raw.trim())) {
        issues.push({ node: s.node, ref: String(raw), reason: 'unresolved', detail: '`dependsOn` holds record ids; this is not one' })
        continue
      }
      add(nodeId(raw, 'record'), s.node, 'body.dependsOn')
    }
  }
  for (const s of sources) {
    for (const l of Array.isArray(s.doc.links) ? s.doc.links : []) {
      const o = (l ?? {}) as Record<string, unknown>
      if (o.kind !== 'depends' || typeof o.to !== 'string' || !o.to.trim()) continue
      const to = nodeId(o.to, 'record')
      if (edges.has(`${to}|${s.node}`)) continue // the link and the body agree: s waits on `to`
      issues.push(edges.has(`${s.node}|${to}`)
        ? { node: s.node, ref: to, reason: 'contradicts_body', detail: `the link says ${s.node} waits on ${to}; the body of ${to} says the reverse, and the body is used` }
        : { node: s.node, ref: to, reason: 'undeclared_link', detail: 'a `depends` link with no matching body declaration; not counted' })
    }
  }
  return {
    edges: [...edges.values()].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to)),
    issues: issues.sort((a, b) => cmp(a.node, b.node) || cmp(a.ref, b.ref) || cmp(a.reason, b.reason)),
  }
}

const CLOSED = new Set(['done', 'complete', 'completed', 'closed', 'qualified'])
const OPEN = new Set(['open', 'candidate', 'draft', 'partial', 'observed-partial', 'partial-execution', 'ready', 'held', 'blocked', 'pending', 'developing', 'failed'])

/**
 * Whether a record's own status says its work is finished. Only words that plainly mean finished close a gate. A status
 * that names something else (`active` on a ruling, `superseded`, `recorded`, or a sentence) answers null: unknown, which
 * still blocks and is reported, so a gate never opens on a guess.
 */
export function recordOpen(status: unknown): OpenState {
  const s = typeof status === 'string' ? status.trim().toLowerCase() : ''
  return CLOSED.has(s) ? false : OPEN.has(s) ? true : null
}

export interface Bottleneck {
  node: string
  open: OpenState
  /** Unfinished nodes that wait on it directly. */
  direct: number
  /** Unfinished nodes that wait on it directly or through others, each counted once. */
  reach: number
  /** Unfinished nodes for which it is the only gate left: closing it alone makes these ready. */
  readies: string[]
  /** Unfinished nodes that wait on it, which it does not finish the wait for: other gates remain. */
  stillWaiting: number
  /** True when nothing unfinished holds it back, so it can be worked now. */
  ready: boolean
  /** True when it waits on itself through others; nobody can finish the loop by order alone. */
  inCycle: boolean
}

export interface BottleneckReport {
  bottlenecks: Bottleneck[]
  /** Groups of nodes that wait on each other. */
  cycles: string[][]
  /** Gates whose state the store cannot say. They count as unfinished. */
  unknownGates: string[]
}

/** Strongly connected groups of two or more nodes, iterative so a long chain cannot overflow the stack. */
function cyclesOf(out: Map<string, string[]>): string[][] {
  const index = new Map<string, number>(), low = new Map<string, number>()
  const stack: string[] = [], on = new Set<string>(), groups: string[][] = []
  let i = 0
  for (const root of [...out.keys()].sort(cmp)) {
    if (index.has(root)) continue
    const work: { n: string; k: number }[] = [{ n: root, k: 0 }]
    while (work.length) {
      const w = work[work.length - 1]
      if (w.k === 0) { index.set(w.n, i); low.set(w.n, i++); stack.push(w.n); on.add(w.n) }
      const next = (out.get(w.n) ?? [])[w.k]
      if (next !== undefined) {
        w.k++
        if (!index.has(next)) work.push({ n: next, k: 0 })
        else if (on.has(next)) low.set(w.n, Math.min(low.get(w.n)!, index.get(next)!))
        continue
      }
      work.pop()
      const up = work[work.length - 1]
      if (up) low.set(up.n, Math.min(low.get(up.n)!, low.get(w.n)!))
      if (low.get(w.n) === index.get(w.n)) {
        const g: string[] = []
        let m: string
        do { m = stack.pop()!; on.delete(m); g.push(m) } while (m !== w.n)
        if (g.length > 1) groups.push(g.sort(cmp))
      }
    }
  }
  return groups.sort((a, b) => cmp(a[0], b[0]))
}

/**
 * Every unfinished blocker, ranked by what closing it alone makes ready, then by reach, then whether it can be worked
 * now. A finished blocker holds nothing back and is left out; a finished node passes no wait on to what follows it.
 */
export function bottlenecks(edges: { from: string; to: string }[], open: (node: string) => OpenState): BottleneckReport {
  const out = new Map<string, string[]>(), gates = new Map<string, string[]>()
  const seen = new Set<string>()
  for (const e of edges) {
    if (e.from === e.to || seen.has(`${e.from}|${e.to}`)) continue
    seen.add(`${e.from}|${e.to}`)
    if (open(e.from) === false || open(e.to) === false) continue
    ;(out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e.to)
    ;(gates.get(e.to) ?? gates.set(e.to, []).get(e.to)!).push(e.from)
  }
  const cycles = cyclesOf(out)
  const looped = new Set(cycles.flat())
  const lines = [...out].map(([node, to]): Bottleneck => {
    const reached = new Set<string>(), stack = [...to]
    while (stack.length) {
      const m = stack.pop()!
      if (m === node || reached.has(m)) continue
      reached.add(m)
      stack.push(...(out.get(m) ?? []))
    }
    const readies = to.filter(t => gates.get(t)!.length === 1).sort(cmp)
    return { node, open: open(node), direct: to.length, reach: reached.size, readies, stillWaiting: reached.size - readies.length,
      ready: !gates.has(node), inCycle: looped.has(node) }
  })
  return {
    bottlenecks: lines.sort((a, b) => b.readies.length - a.readies.length || b.reach - a.reach || Number(b.ready) - Number(a.ready) || cmp(a.node, b.node)),
    cycles,
    unknownGates: lines.filter(l => l.open === null).map(l => l.node).sort(cmp),
  }
}
