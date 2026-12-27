/**
 * @file Milestones whose tickets are finished and whose gate nobody has recorded.
 * @description Finished tickets never pass a gate (record campaign-milestone-accelerate-continuation-gate-001: record
 * the actual result and evidence, no proxy pass). This only lists what is due and what is missing; it writes nothing.
 * A gate passes when the milestone carries `gateResult: { result: 'pass', evidence: [...] }`, in the document or in its
 * JSON body.
 */
import { recordOpen } from './bottlenecks'
import { nodeId } from './edges'
import type { Delivery } from './pr-state'

type Doc = Record<string, unknown>

const bodyOf = (doc: Doc): Doc => {
  if (typeof doc.body !== 'string' || !doc.body.trim().startsWith('{')) return {}
  try { return JSON.parse(doc.body) as Doc } catch { return {} }
}
const field = (doc: Doc, key: string) => doc[key] ?? bodyOf(doc)[key]

/** True only for a recorded pass that names its evidence. */
export function gatePassed(doc: Doc): boolean {
  const r = field(doc, 'gateResult') as { result?: unknown; evidence?: unknown } | undefined
  return r?.result === 'pass' && Array.isArray(r.evidence) && r.evidence.some(e => typeof e === 'string' && !!e.trim())
}

/** The tickets a milestone names, in its `links` and its body's `tickets`. */
export function milestoneTickets(doc: Doc): string[] {
  const linked = (Array.isArray(doc.links) ? doc.links : []).map(l => String((l as { to?: unknown })?.to ?? '')).filter(t => t.startsWith('ticket:'))
  const listed = field(doc, 'tickets')
  const named = Array.isArray(listed) ? listed.filter((t): t is string => typeof t === 'string').map(t => nodeId(t, 'ticket')) : []
  return [...new Set([...linked, ...named])].sort()
}

export interface GateDue { node: string; gate: string; tickets: string[]; missing: string[] }

export function gatesDue(docs: [string, Doc][], ticketState: Map<string, string>, delivery: Map<string, Delivery>): GateDue[] {
  const due: GateDue[] = []
  for (const [node, doc] of docs) {
    const gate = field(doc, 'gate'), tickets = milestoneTickets(doc)
    if (typeof gate !== 'string' || !gate.trim() || !tickets.length || gatePassed(doc) || recordOpen(doc.status) === false) continue
    if (!tickets.every(t => ticketState.get(t) === 'done')) continue
    const missing = tickets.flatMap(t => delivery.get(t) === 'blocked' ? [`${t}: its pull request has not merged`]
      : delivery.get(t) === 'unknown' ? [`${t}: whether its pull request merged could not be read`] : [])
    due.push({ node, gate, tickets, missing: [...missing, 'no recorded gate result with evidence'] })
  }
  return due.sort((a, b) => a.node.localeCompare(b.node))
}
