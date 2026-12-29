/**
 * Typed graph 2/4 (ticket cmxt98qqt08jekv9nrqjiv362): every node and edge within N hops of a root, and a full export, in
 * the JSON shape of the Pydantic `Graph` model of slice 1/4 (src/lib/graph/models.py). Vercel runs no Python, so this
 * builds the shape in TypeScript; tests/graph/test_subgraph_export.py validates the committed golden export
 * (tests/graph/fixtures/subgraph-campaign-003-depth2.json) through the models, and the vitest here checks that this code
 * still produces that golden file byte for byte. A change on either side fails one of the two.
 *
 * What the models cannot hold is left out and listed in `omitted`, never bent to fit: node kinds the models do not know
 * (bar, report, person), edge kinds they do not know (shown_in, held_by), a minted_by or bought that does not run from a
 * vibeulon to a quest, and an id the models' GraphId pattern refuses.
 *
 * Privacy: a node whose stored document is private (visibility "private", or privacy_tier "structural_only") leaves its
 * graph only as a structural receipt: its id, its kind, `attrs.redacted: true` and the sha256 of its stored body. Never
 * its title, path or contents.
 */
import { createHash } from 'node:crypto'

export const GRAPH_ID = 'council'
/** Slice 1/4's NODE_KINDS and EdgeKind, kept in step by the golden-file test. */
export const MODEL_NODE_KINDS = ['record', 'row', 'ticket', 'goal', 'vibeulon', 'pr', 'live', 'campaign', 'quest'] as const
export const MODEL_EDGE_KINDS = ['blocks', 'serves', 'supersedes', 'answers', 'built_by', 'parent', 'posted_in', 'cites', 'inherits', 'minted_by', 'bought'] as const
export const MAX_DEPTH = 4
export const MAX_NODES = 500

const SEG = /^[A-Za-z0-9][A-Za-z0-9._-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)*$/

export type BoardEdge = { from: string; to: string; kind: string; source: string; createdAt: Date | string }
export type NodeDoc = { title?: string; kind?: string; status?: string; path?: string; private?: boolean; bodySha?: string; amount?: number; campaign?: string }

export interface SubgraphReader {
  /** Live (not retired) edges touching any of these board nodes, optionally only of these kinds. */
  edgesTouching(nodes: string[], kinds?: string[]): Promise<BoardEdge[]>
  /** Every live edge, at most `limit`, for the full export. */
  allEdges(limit: number): Promise<BoardEdge[]>
  /** Stable keyset page of edges visible at an edge snapshot. */
  edgePage?(asOf: Date, after: { createdAt: Date; id: string } | null, take: number): Promise<(BoardEdge & { id: string })[]>
  /** What the store says about each board node it holds (records, rows); absent nodes are left out of the map. */
  docs(nodes: string[]): Promise<Map<string, NodeDoc>>
}

export type ModelNode = Record<string, unknown> & { kind: string; id: string }
export type ModelEdge = { src: string; dst: string; kind: string; source: string; created_at: string }
export type Omitted = { item: string; reason: string }
export type SubgraphAnswer = {
  graph: { id: string; nodes: ModelNode[]; edges: ModelEdge[] }
  root: string | null
  depth: number | null
  truncated: boolean
  redacted: number
  omitted: Omitted[]
}

const typeOf = (node: string) => node.slice(0, node.indexOf(':'))
const localOf = (node: string) => node.slice(node.indexOf(':') + 1)
/** A board node (`record:x`, a bare row id) in its typed form. */
export const boardNode = (raw: string) => (/^[a-z]+:/.test(raw) ? raw : `row:${raw}`)

/** A board node as a model GraphId, or a reason it cannot be one. */
export function modelId(node: string): { id: string; kind: string } | { reason: string } {
  const kind = typeOf(node)
  if (!(MODEL_NODE_KINDS as readonly string[]).includes(kind)) return { reason: `node kind ${kind || '(none)'} is not in the typed graph models` }
  let local = localOf(node)
  if (kind === 'pr') {
    const m = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(local)
    if (!m) return { reason: 'a pr node is owner/repo#n' }
    local = `${m[1]}.${m[2]}.${m[3]}`
  }
  if (kind === 'live') local = local.replace(/\//g, ':')
  if (!SEG.test(local)) return { reason: `id ${local} does not fit the models' GraphId pattern` }
  return { id: `${GRAPH_ID}:${kind}:${local}`, kind }
}

function modelNode(node: string, id: string, kind: string, doc: NodeDoc | undefined): ModelNode {
  if (doc?.private) return { kind, id, title: '', attrs: { redacted: true, ...(doc.bodySha ? { receipt: `sha256:${doc.bodySha}` } : {}) } }
  const base: ModelNode = { kind, id, title: (doc?.title ?? '').slice(0, 300) }
  if (kind === 'record') return { ...base, record_kind: doc?.kind ?? '', status: doc?.status ?? '', path: doc?.path ?? '' }
  if (kind === 'row') return { ...base, row_kind: doc?.kind ?? '' }
  if (kind === 'vibeulon') return { ...base, amount: Math.max(1, Math.floor(doc?.amount ?? 1)) }
  if (kind === 'pr') {
    const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(localOf(node))
    return { ...base, repo: m?.[1] ?? '', number: m ? Number(m[2]) : null }
  }
  if (kind === 'live') return { ...base, path: localOf(node) }
  return base
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** Pure: board nodes and edges as the models' Graph, with what it had to leave out. */
export function toModelGraph(nodes: string[], edges: BoardEdge[], docs: Map<string, NodeDoc>): Pick<SubgraphAnswer, 'graph' | 'omitted' | 'redacted'> {
  const omitted: Omitted[] = []
  const ids = new Map<string, { id: string; kind: string }>()
  const outNodes: ModelNode[] = []
  let redacted = 0
  for (const n of [...new Set(nodes)].sort()) {
    const m = modelId(n)
    if ('reason' in m) { omitted.push({ item: n, reason: m.reason }); continue }
    const doc = docs.get(n)
    let campaign: string | null = null
    if (m.kind === 'quest') {
      // A quest has no graph of its own: the models need the campaign it lives in.
      const c = doc?.campaign ? modelId(boardNode(doc.campaign.startsWith('campaign:') ? doc.campaign : `campaign:${doc.campaign}`)) : null
      if (!c || 'reason' in c) { omitted.push({ item: n, reason: 'a quest needs its campaign, and the store names none' }); continue }
      campaign = c.id
    }
    ids.set(n, m)
    if (doc?.private) redacted++
    outNodes.push({ ...modelNode(n, m.id, m.kind, doc), ...(campaign ? { campaign } : {}) })
  }
  const outEdges: ModelEdge[] = []
  const seen = new Set<string>()
  for (const e of [...edges].sort((a, b) => `${a.from}|${a.to}|${a.kind}`.localeCompare(`${b.from}|${b.to}|${b.kind}`))) {
    const label = `${e.from} -${e.kind}-> ${e.to}`
    const s = ids.get(e.from), d = ids.get(e.to)
    if (!s || !d) { if (nodes.includes(e.from) && nodes.includes(e.to)) omitted.push({ item: label, reason: 'an end is not in the typed graph models' }); continue }
    if (!(MODEL_EDGE_KINDS as readonly string[]).includes(e.kind)) { omitted.push({ item: label, reason: `edge kind ${e.kind} is not in the typed graph models` }); continue }
    if ((e.kind === 'minted_by' || e.kind === 'bought') && (s.kind !== 'vibeulon' || d.kind !== 'quest')) {
      omitted.push({ item: label, reason: `${e.kind} runs from a vibeulon to a quest in the models` }); continue
    }
    const key = `${s.id}|${d.id}|${e.kind}`
    if (seen.has(key)) continue
    seen.add(key)
    outEdges.push({ src: s.id, dst: d.id, kind: e.kind, source: e.source || 'board', created_at: iso(e.createdAt) })
  }
  return { graph: { id: GRAPH_ID, nodes: outNodes, edges: outEdges }, omitted, redacted }
}

/** Every node and edge within `depth` hops of `root` (both directions), optionally only along `kinds`. */
export async function subgraph(rootRaw: string, depth: number, reader: SubgraphReader, kinds?: string[]): Promise<SubgraphAnswer> {
  const root = boardNode(rootRaw.trim())
  const d = Math.max(0, Math.min(Math.floor(depth), MAX_DEPTH))
  const seen = new Set<string>([root])
  const edges = new Map<string, BoardEdge>()
  let ring = [root]
  let truncated = false
  for (let hop = 0; hop < d && ring.length; hop++) {
    const found = await reader.edgesTouching(ring, kinds)
    const next: string[] = []
    for (const e of found) {
      for (const n of [e.from, e.to]) {
        if (seen.has(n)) continue
        if (seen.size >= MAX_NODES) { truncated = true; continue }
        seen.add(n); next.push(n)
      }
      if (seen.has(e.from) && seen.has(e.to)) edges.set(`${e.from}|${e.to}|${e.kind}`, e)
    }
    ring = next
  }
  // Edges among the nodes found, including those between nodes of the last ring.
  if (ring.length) for (const e of await reader.edgesTouching(ring, kinds)) if (seen.has(e.from) && seen.has(e.to)) edges.set(`${e.from}|${e.to}|${e.kind}`, e)
  const nodes = [...seen]
  const out = toModelGraph(nodes, [...edges.values()], await reader.docs(nodes))
  return { ...out, root, depth: d, truncated }
}

/** The whole live graph, at most `limit` edges, in the same shape. */
export async function exportGraph(reader: SubgraphReader, limit = 5000): Promise<SubgraphAnswer> {
  const edges = await reader.allEdges(Math.max(1, Math.min(limit, 20000)))
  const nodes = [...new Set(edges.flatMap((e) => [e.from, e.to]))]
  const out = toModelGraph(nodes, edges, await reader.docs(nodes))
  return { ...out, root: null, depth: null, truncated: edges.length >= limit }
}

/** A bounded page, never itself a claim that the whole world was inspected. */
export type GraphExportPage = Pick<SubgraphAnswer, 'graph' | 'omitted' | 'redacted'> & {
  snapshotAt: string
  cursor: string | null
  nextCursor: string | null
  hasMore: boolean
  coverage: { scope: 'board_edges'; metadata: 'current_at_read'; status: 'partial' | 'terminal_page'; rawEdges: number; includedEdges: number; omitted: number; redacted: number }
}

type EdgeAfter = { createdAt: string; id: string }
type PageCursor = { v: 1; snapshotAt: string; after: EdgeAfter }

function parsePageCursor(cursor: string): PageCursor {
  let value: unknown
  try { value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) } catch { throw new Error('invalid graph export cursor') }
  const c = value as Partial<PageCursor> | null
  if (!c || c.v !== 1 || typeof c.snapshotAt !== 'string' || typeof c.after?.createdAt !== 'string'
    || typeof c.after?.id !== 'string' || !c.after.id || !Number.isFinite(Date.parse(c.snapshotAt))
    || !Number.isFinite(Date.parse(c.after.createdAt)) || Date.parse(c.after.createdAt) > Date.parse(c.snapshotAt)
    || Date.parse(c.snapshotAt) > Date.now()) throw new Error('invalid graph export cursor')
  return c as PageCursor
}

/** Keyset pagination over one edge snapshot. Reconcile every cursor in order before claiming a complete scan. */
export async function exportGraphPage(reader: SubgraphReader, pageSize = 100, cursor?: string, asOf?: Date): Promise<GraphExportPage> {
  if (!reader.edgePage) throw new Error('graph reader does not support paged export')
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('pageSize must be 1..100')
  const prior = cursor ? parsePageCursor(cursor) : null
  if (asOf && (!Number.isFinite(asOf.getTime()) || asOf.getTime() > Date.now())) throw new Error('invalid graph export snapshot')
  if (prior && asOf && prior.snapshotAt !== asOf.toISOString()) throw new Error('graph export snapshot changed across cursor chain')
  const snapshotAt = prior?.snapshotAt ?? (asOf ?? new Date()).toISOString()
  const rows = await reader.edgePage(new Date(snapshotAt),
    prior ? { createdAt: new Date(prior.after.createdAt), id: prior.after.id } : null, pageSize + 1)
  const page = rows.slice(0, pageSize)
  const hasMore = rows.length > pageSize
  const nextCursor = hasMore && page.length
    ? Buffer.from(JSON.stringify({ v: 1, snapshotAt, after: { createdAt: new Date(page[page.length - 1].createdAt).toISOString(), id: page[page.length - 1].id } })).toString('base64url')
    : null
  const nodes = [...new Set(page.flatMap(e => [e.from, e.to]))]
  const out = toModelGraph(nodes, page, await reader.docs(nodes))
  return { ...out, snapshotAt, cursor: cursor ?? null, nextCursor, hasMore,
    coverage: { scope: 'board_edges', metadata: 'current_at_read', status: hasMore ? 'partial' : 'terminal_page', rawEdges: page.length,
      includedEdges: out.graph.edges.length, omitted: out.omitted.length, redacted: out.redacted } }
}

export const bodySha = (body: unknown) => createHash('sha256').update(typeof body === 'string' ? body : JSON.stringify(body ?? null)).digest('hex')

/** True when a stored document must leave its graph only as a structural receipt. */
export function isPrivateDoc(d: Record<string, unknown> | null | undefined): boolean {
  if (!d) return false
  const prov = d.provenance as { privacy_tier?: unknown } | undefined
  return d.visibility === 'private' || d.privacy_tier === 'structural_only' || prov?.privacy_tier === 'structural_only'
    || d.campaign_visibility === 'private'
}
