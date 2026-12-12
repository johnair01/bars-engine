/**
 * @file The council's graph: typed nodes and the edges a write already implies (council pass mcp-graph-1, 2026-12-01,
 * changes 3 and 4; Wendell: "How can we use MCP to create a more deft graph", then "Let's work those").
 * @description Before this, links lived as loose JSON fields on 1 percent of rows (60 `parent`, 56 `blocks`, 2 `pr`,
 * no goal, of 4,309 rows), and nothing walked them. This file reads the edges out of a row, a ticket and a closed
 * ticket's pull request, and ranks a goal's frontier. It is pure, so the rules are tested without a database;
 * src/lib/board/edges-db.ts writes and reads the `board_edges` table.
 */

export const NODE_TYPES = ['row', 'ticket', 'goal', 'record', 'pr', 'bar', 'quest'] as const
export type NodeType = (typeof NODE_TYPES)[number]

/**
 * The kinds of edge, read from the edge's start: X blocks Y (Y waits on X), X serves goal G, X supersedes Y, ticket T
 * answers row R, T built_by pull request P, X parent Y (Y is X's parent), X posted_in pass record P, X cites Y.
 */
export const EDGE_KINDS = ['blocks', 'serves', 'supersedes', 'answers', 'built_by', 'parent', 'posted_in', 'cites'] as const
export type EdgeKind = (typeof EDGE_KINDS)[number]

export interface Edge { from: string; to: string; kind: EdgeKind }

const TYPED = new RegExp(`^(${NODE_TYPES.join('|')}):\\S`)

/** A node id with its type: `fnl-look-2` read as a row is `row:fnl-look-2`; an id that already names a type keeps it. */
export function nodeId(raw: string, type: NodeType = 'row'): string {
  const v = raw.trim()
  return TYPED.test(v) ? v : `${type}:${v}`
}

/** A pull request as `pr:owner/repo#n`, from a GitHub link or from `owner/repo#n`; null when it is neither. */
export function prNode(raw: string): string | null {
  const url = raw.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/)
  if (url) return `pr:${url[1]}/${url[2]}#${url[3]}`
  const short = raw.trim().match(/^(?:pr:)?([\w.-]+\/[\w.-]+)#(\d+)$/)
  return short ? `pr:${short[1]}#${short[2]}` : null
}

const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean)

const isKind = (k: unknown): k is EdgeKind => typeof k === 'string' && (EDGE_KINDS as readonly string[]).includes(k)

/**
 * The edges a row names: `parent`, `blocks`, `supersedes`, `goal` (serves), `pr` (built_by), `pass` (posted_in) and
 * an explicit `links: [{to, kind}]`. A goal may be a LensGoal id or stable key; a blocked or superseded id defaults to
 * a row. Duplicates and self-links are dropped.
 */
export function edgesOfRow(docId: string, data: Record<string, unknown>): Edge[] {
  const from = nodeId(docId)
  const out: Edge[] = []
  const add = (to: string | null, kind: EdgeKind) => { if (to && to !== from) out.push({ from, to, kind }) }
  for (const p of list(data.parent)) add(nodeId(p), 'parent')
  for (const b of list(data.blocks)) add(nodeId(b), 'blocks')
  for (const s of list(data.supersedes)) add(nodeId(s), 'supersedes')
  for (const g of [...list(data.goal), ...list(data.goals)]) add(nodeId(g, 'goal'), 'serves')
  for (const p of list(data.pr)) add(prNode(p), 'built_by')
  if (typeof data.pass === 'string' && data.pass.trim()) add(nodeId(data.pass, 'record'), 'posted_in')
  if (Array.isArray(data.links)) {
    for (const l of data.links) {
      const o = (l ?? {}) as Record<string, unknown>
      if (typeof o.to === 'string' && o.to.trim() && isKind(o.kind)) add(o.kind === 'built_by' ? prNode(o.to) : nodeId(o.to), o.kind)
    }
  }
  const seen = new Set<string>()
  return out.filter(e => { const k = `${e.to}|${e.kind}`; return seen.has(k) ? false : (seen.add(k), true) })
}

/** The edges a ticket implies: it answers each row it rests on, serves its contract's goal, and is built by its PR. */
export function edgesOfTicket(id: string, basis: unknown, goal?: string): Edge[] {
  const from = `ticket:${id}`
  const b = (basis ?? {}) as { rows?: unknown; draft?: { url?: unknown }; parent?: unknown }
  const out: Edge[] = list(b.rows).filter(r => !r.includes(':') || TYPED.test(r)).map(r => ({ from, to: nodeId(r), kind: 'answers' as const }))
  if (goal) out.push({ from, to: nodeId(goal, 'goal'), kind: 'serves' })
  if (typeof b.parent === 'string' && b.parent.trim()) out.push({ from, to: nodeId(b.parent, 'ticket'), kind: 'parent' })
  const pr = typeof b.draft?.url === 'string' ? prNode(b.draft.url) : null
  if (pr) out.push({ from, to: pr, kind: 'built_by' })
  return out
}

/** Whether a node still needs work: true, false, or null when the store cannot say (a pull request, a record). */
export type OpenState = boolean | null

export interface FrontierItem {
  node: string
  /** How many open nodes in the goal's tree wait on it, directly or through others. */
  unblocks: number
  /** True when it serves the goal itself rather than only blocking something that does. */
  serves: boolean
  open: OpenState
}

/**
 * A goal's frontier: the open nodes that serve the goal or block something that does, ranked by how many open nodes
 * wait on each (generative dependencies, bars-engine CLAUDE.md principle 5), then by serving the goal directly. `serves`
 * are the nodes with a serves edge into the goal's tree; `blocks` are every live blocks edge; `open` says which nodes
 * still need work. The walk goes at most `depth` blocks-edges back from the served nodes.
 */
export function frontier(serves: string[], blocks: Edge[], open: (n: string) => OpenState, depth = 5): FrontierItem[] {
  const waitsOn = new Map<string, string[]>() // node -> the nodes that block it
  for (const e of blocks) if (e.kind === 'blocks') (waitsOn.get(e.to) ?? waitsOn.set(e.to, []).get(e.to)!).push(e.from)
  const served = new Set(serves)
  const tree = new Set<string>(serves)
  let ring = [...serves]
  for (let d = 0; d < depth && ring.length; d++) {
    const next: string[] = []
    for (const n of ring) for (const b of waitsOn.get(n) ?? []) if (!tree.has(b)) { tree.add(b); next.push(b) }
    ring = next
  }
  // What each node unblocks: the open nodes downstream of it inside the tree.
  const blocksOut = new Map<string, string[]>()
  for (const e of blocks) if (e.kind === 'blocks' && tree.has(e.from) && tree.has(e.to))
    (blocksOut.get(e.from) ?? blocksOut.set(e.from, []).get(e.from)!).push(e.to)
  const downstream = (n: string): number => {
    const seen = new Set<string>(); const stack = [...(blocksOut.get(n) ?? [])]
    while (stack.length) { const m = stack.pop()!; if (seen.has(m)) continue; seen.add(m); stack.push(...(blocksOut.get(m) ?? [])) }
    return [...seen].filter(m => open(m) !== false).length
  }
  return [...tree]
    .map(node => ({ node, unblocks: downstream(node), serves: served.has(node), open: open(node) }))
    .filter(i => i.open !== false)
    .sort((a, b) => b.unblocks - a.unblocks || Number(b.serves) - Number(a.serves) || a.node.localeCompare(b.node))
}
