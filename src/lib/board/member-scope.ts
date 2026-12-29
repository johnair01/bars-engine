/**
 * @file What an invited member may read on the council board: the rows of their own campaigns, and nothing else.
 * @description Wendell, 2026-12-27 (live-board-by-account-1): "Their own board, plus their campaigns". A row belongs to a
 * campaign when its latest document says it `serves` it, through `goal` or `links`. The stored edges only find
 * candidates, because an edge outlives the link that made it; the document decides. Everything here fails closed: no
 * campaign, no link, or a private document means the member is told the row does not exist.
 */
import { db } from '@/lib/db'
import { latestDoc } from './store'
import { edgesOfRow, edgesOfTicket, type Edge } from './edges'
import { isPrivateDoc } from '@/lib/graph/subgraph'

type Doc = Record<string, unknown>
const BATCH = 25

/** Every node id a campaign goes by. A bare id in a row's `links` is stored as `row:`. */
export const campaignNodes = (refs: string[]): string[] => refs.flatMap((r) => [`record:${r}`, `goal:${r}`, `row:${r}`])

const serves = (edges: Edge[], refs: string[]): boolean => {
  const nodes = new Set(campaignNodes(refs))
  return edges.some((e) => e.kind === 'serves' && nodes.has(e.to))
}

export const rowServes = (id: string, doc: Doc | null, refs: string[]): boolean =>
  !!doc && refs.length > 0 && !isPrivateDoc(doc) && serves(edgesOfRow(id, doc), refs)

export function ticketServes(basis: unknown, refs: string[]): boolean {
  if (!refs.length) return false
  const goal = (basis as { contract?: { goal?: unknown } } | null | undefined)?.contract?.goal
  return serves(edgesOfTicket('scope', basis, typeof goal === 'string' && goal.trim() ? goal : undefined), refs)
}

/** The rows among `ids` that belong to these campaigns, each with its latest document. */
export async function memberRowsOf(ids: string[], refs: string[]): Promise<Map<string, Doc>> {
  const out = new Map<string, Doc>()
  if (!refs.length) return out
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH)
    const docs = await Promise.all(part.map((id) => latestDoc('council', 'rows', id)))
    part.forEach((id, n) => { const d = docs[n]; if (d && rowServes(id, d, refs)) out.set(id, d) })
  }
  return out
}

/** Every row of these campaigns. */
export async function memberRows(refs: string[]): Promise<Map<string, Doc>> {
  if (!refs.length) return new Map()
  const edges = await db.boardEdge.findMany({
    where: { board: 'council', kind: 'serves', retiredAt: null, fromNode: { startsWith: 'row:' }, toNode: { in: campaignNodes(refs) } },
    select: { fromNode: true },
  })
  return memberRowsOf([...new Set(edges.map((e) => e.fromNode.slice('row:'.length)))], refs)
}

/** Whether one of these rows shows the picture, by its hash or by its stored path. */
export function rowsShow(rows: Map<string, Doc>): (p: { sha: string; path?: string }) => boolean {
  const said = [...rows.values()].map((d) => JSON.stringify(d)).join('\n')
  return (p) => said.includes(p.sha) || (!!p.path && said.includes(p.path))
}
