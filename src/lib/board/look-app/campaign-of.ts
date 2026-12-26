/**
 * The campaign a card emerged from, read from the graph (Wendell, 2026-12-25: "The system has enough context to inherit
 * the campaign the card emerged from"). The order: the row's own `campaign`; a campaign record the card or its ticket
 * links; the campaign record serving the goal they serve. Two candidates are no answer: it never guesses.
 */
import { db } from '@/lib/db'
import { latestDoc } from '../store'
import { cleanCampaign } from './card-moves'

/** A campaign's own record, not a cross-link, move or award that carries its name. */
export const isCampaignNode = (n: string) => /^record:(?!cross-link-|move-|award-|closeread-)[a-z0-9-]*-(sub)?campaign-\d+$/.test(n)

/** The ticket a card came from: its closing read, its `ticket`, or a `ticket:` link. */
export function ticketsOf(row: Record<string, unknown>): string[] {
  const links = Array.isArray(row.links) ? row.links as { to?: unknown }[] : []
  const named = [(row.closingRead as { ticket?: unknown } | undefined)?.ticket, row.ticket]
    .filter((t): t is string => typeof t === 'string' && !!t).map((t) => `ticket:${t.replace(/^ticket:/, '')}`)
  return [...new Set([...named, ...links.map((l) => String(l.to)).filter((t) => t.startsWith('ticket:'))])]
}

type Edge = { fromNode: string; toNode: string }
export type Edges = (where: { fromNode?: string[]; toNode?: string[]; kind?: string[] }) => Promise<Edge[]>

const stored: Edges = (w) => db.boardEdge.findMany({
  where: { board: 'council', retiredAt: null, ...(w.fromNode ? { fromNode: { in: w.fromNode } } : {}),
    ...(w.toNode ? { toNode: { in: w.toNode } } : {}), ...(w.kind ? { kind: { in: w.kind } } : {}) },
  select: { fromNode: true, toNode: true }, take: 200,
})

export async function campaignNode(id: string, row: Record<string, unknown>, edges: Edges = stored): Promise<string> {
  const from = [`row:${id}`, ...ticketsOf(row)]
  const own = await edges({ fromNode: from, kind: ['cites', 'serves'] })
  const only = (nodes: string[]) => { const c = [...new Set(nodes.filter(isCampaignNode))]; return c.length === 1 ? c[0] : '' }
  // Links run both ways in the store: the card or ticket names the campaign, or the campaign record cites the ticket.
  const citing = await edges({ toNode: ticketsOf(row), kind: ['cites'] })
  const direct = only([...own.map((e) => e.toNode), ...citing.map((e) => e.fromNode)])
  if (direct) return direct
  const goals = own.map((e) => e.toNode).filter((n) => n.startsWith('goal:'))
  return goals.length ? only((await edges({ toNode: goals, kind: ['serves'] })).map((e) => e.fromNode)) : ''
}

/** The campaign's name for the card. '' when none is found, and a card still draws when the graph cannot be read. */
export async function inheritedCampaign(id: string, row: Record<string, unknown>): Promise<string> {
  const said = cleanCampaign(row.campaign)
  if (said) return said
  try {
    const node = await campaignNode(id, row)
    if (!node) return ''
    const docId = node.slice('record:'.length)
    const doc = await latestDoc('council', 'records', docId) as { title?: unknown; body?: unknown } | null
    // A JSON record keeps its title inside the body.
    let title = doc?.title
    if (!title && typeof doc?.body === 'string') { try { title = (JSON.parse(doc.body) as { title?: unknown }).title } catch { /* prose */ } }
    return cleanCampaign(title) || docId
  } catch { return '' }
}
