/**
 * @file The council's graph: typed nodes and the edges a write already implies (council pass mcp-graph-1, 2026-12-01,
 * changes 3 and 4; Wendell: "How can we use MCP to create a more deft graph", then "Let's work those").
 * @description Before this, links lived as loose JSON fields on 1 percent of rows (60 `parent`, 56 `blocks`, 2 `pr`,
 * no goal, of 4,309 rows), and nothing walked them. This file reads the edges out of a row, a ticket and a closed
 * ticket's pull request, and ranks a goal's frontier. It is pure, so the rules are tested without a database;
 * src/lib/board/edges-db.ts writes and reads the `board_edges` table.
 */

import { inheritsOf, vibeulonsOf } from './charge'
import { edgesOfAlignment } from './bar-alignment'

export const NODE_TYPES = ['row', 'ticket', 'goal', 'record', 'pr', 'bar', 'quest', 'live', 'vibeulon', 'report', 'person', 'milestone', 'move', 'worker'] as const
export type NodeType = (typeof NODE_TYPES)[number]

/**
 * The kinds of edge, read from the edge's start: X blocks Y (Y waits on X), X serves goal G, X supersedes Y, ticket T
 * answers row R, T built_by pull request P, X parent Y (Y is X's parent), X posted_in pass record P, X cites Y, and X
 * shown_in look row L (the look that put X in front of Wendell). A live game `live:<game>` is built_by the ticket or the
 * BAR record that published it (BAR provenance, Wendell 2026-12-12: "What a bar gets created how its provenance tracked").
 * A record inherits the records its lineage names; a vibeulon `vibeulon:<id>` is minted_by the BAR whose provenance lists
 * it, and bought the work it paid for (Wendell 2026-12-12: "A vibeulon being an asset is what ties bars together and
 * allows the asset graph to be legible"; src/lib/board/charge.ts). A vibeulon is held_by the `person:<player id>` whose felt
 * shift minted it, so a person's own graph is walkable (Wendell 2026-12-16: "award vibeulons to my personal sourcecred
 * graph"; src/lib/board/award.ts). A BAR `bar:<id>` minted its colorless vibeulon `vibeulon:<id>` at birth (NPG-14), so
 * a move record that cites the BAR walks on to that coin. A record asks something of the ticket, BAR, `worker:<name>`, person or live
 * game it was written for, and the board hands it to whoever plays that next (src/lib/work/notes.ts).
 */
export const EDGE_KINDS = ['blocks', 'serves', 'supersedes', 'answers', 'built_by', 'parent', 'posted_in', 'cites', 'shown_in', 'inherits', 'minted_by', 'minted', 'bought', 'held_by', 'attempts', 'asks'] as const
export type EdgeKind = (typeof EDGE_KINDS)[number]

export interface Edge { from: string; to: string; kind: EdgeKind }

/**
 * The edge a BAR makes to the colorless vibeulon it minted at birth (NPG-14): `bar:<id>` minted `vibeulon:<id>`. The
 * move record that cites the BAR reaches the BAR, and the BAR reaches its coin.
 */
export function barMintedEdge(barId: string, vibeulonId: string): Edge {
  return { from: nodeId(barId, 'bar'), to: nodeId(vibeulonId, 'vibeulon'), kind: 'minted' }
}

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

/**
 * The nodes a piece of prose names, so lineage written as text becomes a link: `/live/<game>/` is `live:<game>`,
 * `records/<id>` and a typed `record:<id>` are records, `ticket:<id>` is a ticket. Ids that only appear bare in prose are
 * left alone: a bare word is too easy to misread as an id.
 */
export function mentionsIn(text: unknown): string[] {
  if (typeof text !== 'string' || !text) return []
  const out = new Set<string>()
  for (const m of text.matchAll(/\/live\/([a-z0-9][\w.-]*)\//gi)) out.add(`live:${m[1]}`)
  for (const m of text.matchAll(/(?:^|[\s(`'"])records\/([\w.-]+[\w])/g)) out.add(`record:${m[1]}`)
  for (const m of text.matchAll(/\b(record|ticket):([\w.-]+[\w])/g)) out.add(`${m[1]}:${m[2]}`)
  return [...out]
}

/** A live game named by a put's `by`, `<lane>:<record id>`, when the id reads like a record; null otherwise. */
export function liveBuiltBy(path: string, by: unknown): Edge | null {
  const game = path.split('/')[0]
  const m = typeof by === 'string' ? by.trim().match(/^[\w-]+:([a-z0-9][\w.-]*[\w])$/i) : null
  return game && m && m[1].includes('-') ? { from: `live:${game}`, to: `record:${m[1]}`, kind: 'built_by' } : null
}

/** The ticket a live version was published under (live/ticket-lock.ts), as a link from the game to that work. */
export function liveUnderTicket(path: string, ticket: unknown): Edge | null {
  const game = path.split('/')[0]
  return game && typeof ticket === 'string' && ticket ? { from: `live:${game}`, to: `ticket:${ticket}`, kind: 'built_by' } : null
}

const PROSE_FIELDS = ['link', 'play', 'research', 'why', 'then', 'body', 'brief', 'result'] as const

const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean)

/**
 * The ids a field names. An id has no spaces, so a sentence written into `blocks` ("waits on the look, then the
 * build") never splits into made-up row nodes.
 */
const ids = (v: unknown): string[] => list(v).filter(x => !/\s/.test(x))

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
  for (const p of ids(data.parent)) add(nodeId(p), 'parent')
  for (const b of ids(data.blocks)) add(nodeId(b), 'blocks')
  for (const s of ids(data.supersedes)) add(nodeId(s), 'supersedes')
  for (const g of [...ids(data.goal), ...ids(data.goals)]) add(nodeId(g, 'goal'), 'serves')
  for (const p of ids(data.pr)) add(prNode(p), 'built_by')
  if (typeof data.pass === 'string' && data.pass.trim()) add(nodeId(data.pass, 'record'), 'posted_in')
  if (typeof data.record === 'string' && data.record.trim()) add(nodeId(data.record, 'record'), 'cites')
  for (const f of PROSE_FIELDS) for (const n of mentionsIn(data[f])) add(n, 'cites')
  if (Array.isArray(data.links)) {
    for (const l of data.links) {
      const o = (l ?? {}) as Record<string, unknown>
      if (typeof o.to === 'string' && o.to.trim() && isKind(o.kind)) add(o.kind === 'built_by' ? prNode(o.to) : nodeId(o.to), o.kind)
    }
  }
  const seen = new Set<string>()
  return out.filter(e => { const k = `${e.to}|${e.kind}`; return seen.has(k) ? false : (seen.add(k), true) })
}

/**
 * The edges a ticket implies: it answers each row it rests on, serves its contract's goal, is built by its PR, cites
 * what its brief names, is shown in the look it brought home (`basis.look`), and builds each live game its result names.
 */
export function edgesOfTicket(id: string, basis: unknown, goal?: string, text: { brief?: string | null; result?: string | null; milestone?: string | null } = {}): Edge[] {
  const from = `ticket:${id}`
  const b = (basis ?? {}) as { rows?: unknown; draft?: { url?: unknown }; parent?: unknown; campaign?: unknown; look?: unknown }
  const out: Edge[] = list(b.rows).filter(r => !r.includes(':') || TYPED.test(r)).map(r => ({ from, to: nodeId(r), kind: 'answers' as const }))
  if (goal) out.push({ from, to: nodeId(goal, 'goal'), kind: 'serves' })
  if (typeof b.parent === 'string' && b.parent.trim()) out.push({ from, to: nodeId(b.parent, 'ticket'), kind: 'parent' })
  // Only a campaign amend_ticket checked is stored typed; older basis.campaign values are prose or bare and make no link.
  if (typeof b.campaign === 'string' && /^record:\S+$/.test(b.campaign)) out.push({ from, to: b.campaign, kind: 'serves' })
  const pr = typeof b.draft?.url === 'string' ? prNode(b.draft.url) : null
  if (pr) out.push({ from, to: pr, kind: 'built_by' })
  if (typeof b.look === 'string' && b.look.trim()) out.push({ from, to: nodeId(b.look), kind: 'shown_in' })
  const milestone = text.milestone ?? (typeof (basis as { contract?: { milestone?: unknown } } | null)?.contract?.milestone === 'string'
    ? (basis as { contract: { milestone: string } }).contract.milestone : null)
  if (milestone && milestone.trim()) out.push({ from, to: nodeId(milestone, 'milestone'), kind: 'attempts' })
  for (const n of mentionsIn(text.brief)) if (n !== from) out.push({ from, to: n, kind: 'cites' })
  for (const n of mentionsIn(text.result)) {
    if (n.startsWith('live:')) out.push({ from: n, to: from, kind: 'built_by' })
    else if (n !== from) out.push({ from, to: n, kind: 'cites' })
  }
  const seen = new Set<string>()
  return out.filter(e => { const k = `${e.from}|${e.to}|${e.kind}`; return seen.has(k) ? false : (seen.add(k), true) })
}

/**
 * The edges a store record implies, so a BAR's lineage is walkable: its `parent` (the quest it belongs to), the records
 * it inherits (top-level, provenance, JSON body or "Inherit ..." prose; see inheritsOf), the records its `provenance`
 * names as `source`, `unpacking` or `parent`, the vibeulons its provenance lists (each minted_by this record, and
 * bought the work it paid for), any `links: [{to, kind}]`, and the records, live games and tickets its body names.
 * Inherits are candidates: the write path keeps only those that exist as records (keepExistingRecords).
 */
export function edgesOfRecord(docId: string, data: Record<string, unknown>): Edge[] {
  const from = nodeId(docId, 'record')
  const out: Edge[] = []
  const add = (to: string | null, kind: EdgeKind) => { if (to && to !== from) out.push({ from, to, kind }) }
  for (const p of ids(data.parent)) add(nodeId(p, 'record'), 'parent')
  const prov = (data.provenance ?? {}) as Record<string, unknown>
  if (prov && typeof prov === 'object') {
    for (const k of ['source', 'unpacking', 'parent']) for (const v of list(prov[k]))
      if (/^[a-z0-9][\w.-]*-[\w.-]*[\w]$/i.test(v) && !/^[0-9a-f]{32,}$/i.test(v)) add(nodeId(v, 'record'), 'cites')
  }
  for (const id of inheritsOf(docId, data)) add(nodeId(id, 'record'), 'inherits')
  if (typeof data.campaign === 'string' && data.campaign.trim()) add(nodeId(data.campaign, 'record'), 'serves')
  // A declared, validated alignment (src/lib/board/bar-alignment.ts): primary campaign serves, parent, secondary and evidence cite.
  if (data.alignment && typeof data.alignment === 'object') for (const e of edgesOfAlignment(docId, data)) add(e.to, e.kind)
  for (const f of PROSE_FIELDS) for (const n of mentionsIn(data[f])) add(n, 'cites')
  if (Array.isArray(data.links)) {
    for (const l of data.links) {
      const o = (l ?? {}) as Record<string, unknown>
      if (typeof o.to === 'string' && o.to.trim() && isKind(o.kind)) add(o.kind === 'built_by' ? prNode(o.to) : nodeId(o.to, 'record'), o.kind)
    }
  }
  for (const v of vibeulonsOf(data)) {
    const vib = nodeId(v.id, 'vibeulon')
    out.push({ from: vib, to: from, kind: 'minted_by' })
    if (v.bought) out.push({ from: vib, to: nodeId(v.bought), kind: 'bought' })
    if (v.holder) out.push({ from: vib, to: nodeId(v.holder, 'person'), kind: 'held_by' })
  }
  const seen = new Set<string>()
  return out.filter(e => { const k = `${e.from}|${e.to}|${e.kind}`; return seen.has(k) ? false : (seen.add(k), true) })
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
