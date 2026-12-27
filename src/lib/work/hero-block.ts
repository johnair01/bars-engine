/**
 * @file Hero Block: what a lane may do for work it has just handed on (records `hero-block-practice-001` and
 * `living-binding-hero-block-continuation-001`; the projection began in pull request 1371).
 * @description A steer or a release is an offer, never the recipient's acceptance. Support is offered only when the
 * graph shows the handed ticket waiting on it, its files do not touch the recipient's, and the origin lane may take it.
 * Otherwise the lane makes deliberate space, or takes a separate graph action that is never called a Hero Block. What
 * the store cannot say comes back as `unresolved`. Nothing here claims, dispatches, mints or writes.
 *
 * Pure: the same handoff over the same snapshot answers the same offer and the same digest.
 */
import { createHash } from 'node:crypto'
import { bottlenecks } from '@/lib/board/bottlenecks'
import type { OpenState } from '@/lib/board/edges'
import type { TicketContract } from './contract'

export interface HeroTicket { id: string; title: string; state: string; lane: string; lanes: string[]; contract: TicketContract }

/** The handoff as the ticket itself keeps it, in `basis.steered`. */
export interface Handoff { from: string; to: string; at: string; fromState?: string }

export interface HeroSnapshot {
  ticket: HeroTicket
  edges: { from: string; to: string }[]
  open: (node: string) => OpenState
  /** The tickets the edges touch, by node. */
  tickets: Map<string, HeroTicket>
  incomplete?: string[]
}

export interface HeroUnresolved {
  reason: 'no_dependency_edges' | 'recipient_scope_unknown' | 'support_scope_unknown' | 'scope_overlap' | 'not_in_origin_lanes'
    | 'blocker_held' | 'blocker_has_no_ticket' | 'no_legal_frontier_ticket' | 'snapshot_incomplete' | 'graph_unreadable'
  node?: string
  detail: string
}

export interface HeroOffer { ticketId: string; title: string; expectedBenefit: string; files: string[] }

export interface HeroBlock {
  practice: 'hero-block-practice-001'
  title: 'Hero Block'
  parentTicketId: string
  handoffId: string
  handoff: 'cross_lane' | 'same_lane_release'
  originLane: string
  recipientLane: string
  handoffState: 'offered' | 'claimed'
  optional: true
  prompt: string
  choices: ('contribute-support' | 'make-deliberate-space')[]
  support: HeroOffer[]
  /** The best other ticket on the graph for the origin lane. It is not support for this handoff. */
  separateAction: { kind: 'graph-frontier'; ticketId: string; title: string; readies: string[]; reach: number } | null
  unresolved: HeroUnresolved[]
  digest: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The handoff a ticket's basis records; null when it records none, or it was steered to a hold. */
export function handoffOf(basis: unknown): Handoff | null {
  const s = (basis as { steered?: Record<string, unknown> } | null)?.steered
  if (!s || typeof s.from !== 'string' || typeof s.to !== 'string' || typeof s.at !== 'string') return null
  if (!s.from || !s.to || !s.at || s.to === 'hold') return null
  return { from: s.from, to: s.to, at: s.at, ...(typeof s.fromState === 'string' ? { fromState: s.fromState } : {}) }
}

/** A path up to its first wildcard, without a leading `./` or a closing slash. */
const stem = (f: string) => f.trim().replace(/^\.?\//, '').split('*')[0]

/** Whether two contracts may touch the same file: null when either does not say which files it may change. */
export function scopesOverlap(a: TicketContract, b: TicketContract): boolean | null {
  if (!a.repo || !b.repo || !a.files?.length || !b.files?.length) return null
  if (a.repo.toLowerCase() !== b.repo.toLowerCase()) return false
  const touches = (x: string, y: string) => {
    if (stem(x) === stem(y)) return true
    const inside = (dir: string, wild: boolean, path: string) => path.startsWith(wild || dir.endsWith('/') || !dir ? dir : `${dir}/`)
    return inside(stem(x), x.includes('*'), stem(y)) || inside(stem(y), y.includes('*'), stem(x))
  }
  return a.files.some(x => b.files!.some(y => touches(x, y)))
}

/** The Hero Block for a handoff, or null when there was none: a hold, a repeat steer, or a ticket that is finished. */
export function heroBlockFollowup(handoff: Handoff | null, snap: HeroSnapshot): HeroBlock | null {
  const t = snap.ticket
  if (!handoff || !t.id || (t.state !== 'ready' && t.state !== 'claimed') || t.lane !== handoff.to) return null
  const crossLane = handoff.from !== handoff.to
  if (!crossLane && handoff.fromState !== 'held') return null

  const node = `ticket:${t.id}`
  const unresolved: HeroUnresolved[] = (snap.incomplete ?? []).map(detail => ({ reason: 'snapshot_incomplete', detail }))
  const gates = new Map<string, string[]>()
  for (const e of snap.edges) if (e.from !== e.to && snap.open(e.from) !== false) (gates.get(e.to) ?? gates.set(e.to, []).get(e.to)!).push(e.from)
  const before = new Set<string>(), stack = [...(gates.get(node) ?? [])]
  while (stack.length) {
    const n = stack.pop()!
    if (n === node || before.has(n)) continue
    before.add(n)
    stack.push(...(gates.get(n) ?? []))
  }

  const support: HeroOffer[] = []
  if (!before.size) unresolved.push({ reason: 'no_dependency_edges', node, detail: 'the graph names nothing unfinished that this ticket waits on, so no support can be shown to help it' })
  const scoped = !!(t.contract.repo && t.contract.files?.length)
  if (before.size && !scoped) unresolved.push({ reason: 'recipient_scope_unknown', node, detail: 'the handed ticket does not name its repo and files, so no support can be shown to stay clear of it' })
  for (const n of [...before].sort(cmp)) {
    const b = snap.tickets.get(n)
    if (!b) { unresolved.push({ reason: 'blocker_has_no_ticket', node: n, detail: 'the ticket waits on this, and no ticket carries the work' }); continue }
    if (b.state === 'held') { unresolved.push({ reason: 'blocker_held', node: n, detail: 'the ticket waits on this, and it is held; a hold is lifted by its owner, not by this offer' }); continue }
    // Claimed work is its crew's; work that itself waits cannot be started.
    if (b.state !== 'ready' || gates.has(n)) continue
    if (!b.lanes.includes(handoff.from)) { unresolved.push({ reason: 'not_in_origin_lanes', node: n, detail: `the ${handoff.from} lane is not one this ticket may go to` }); continue }
    if (!scoped) continue
    const over = scopesOverlap(t.contract, b.contract)
    if (over === null) unresolved.push({ reason: 'support_scope_unknown', node: n, detail: 'it does not name its repo and files, so it cannot be shown to stay clear of the handed ticket' })
    else if (over) unresolved.push({ reason: 'scope_overlap', node: n, detail: 'its files overlap the handed ticket\'s, so working both at once would collide' })
    else support.push({ ticketId: b.id, title: b.title, expectedBenefit: `Finishing it removes something ticket ${t.id} waits on.`, files: b.contract.files! })
  }

  const line = bottlenecks(snap.edges, snap.open).bottlenecks.find(b => {
    const c = snap.tickets.get(b.node)
    return b.ready && b.node !== node && !before.has(b.node) && c?.state === 'ready' && c.lanes.includes(handoff.from)
      && scopesOverlap(t.contract, c.contract) === false
  })
  if (!line) unresolved.push({ reason: 'no_legal_frontier_ticket', detail: `no other ready ticket that holds work back is open to the ${handoff.from} lane and clear of this one` })

  const offer: Omit<HeroBlock, 'digest'> = {
    practice: 'hero-block-practice-001', title: 'Hero Block', parentTicketId: t.id, handoffId: `${node}@${handoff.at}`,
    handoff: crossLane ? 'cross_lane' : 'same_lane_release', originLane: handoff.from, recipientLane: handoff.to,
    handoffState: t.state === 'claimed' ? 'claimed' : 'offered', optional: true,
    prompt: 'What complementary action would make this undertaking more fruitful?',
    choices: support.length ? ['contribute-support', 'make-deliberate-space'] : ['make-deliberate-space'],
    support,
    separateAction: line ? { kind: 'graph-frontier', ticketId: line.node.slice('ticket:'.length), title: snap.tickets.get(line.node)!.title, readies: line.readies, reach: line.reach } : null,
    unresolved,
  }
  return { ...offer, digest: createHash('sha256').update(JSON.stringify(offer)).digest('hex') }
}
