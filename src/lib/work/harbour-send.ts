import { contractOf, freebuffBatch, freebuffLaunch, scopesOverlap, type HumanStartChild } from './contract'
import type { Db } from './queue-shared'
import { conceptGate } from './concept-art'
import { DEFAULT_LANES } from './lanes'
import type { TicketDraft } from './ticket'

/** A berth id as the harbour names it: letters, digits, hyphens and underscores. */
export const BERTH_ID = /^[a-z0-9][a-z0-9_-]{0,60}$/i

/**
 * The ticket a harbour Send makes. The Send button on the board's berth card used to fire the pickup routine through the
 * Claude Code Remote connector, which a hosted page cannot reach. It saves this ticket instead; the hourly pickup claims
 * it and the coordinator starts the berth's thread from `board/waybill.py <berth> --line` (docs/pickup.md, "A harbour
 * send"). One ticket per berth per minute, so a double tap makes one.
 */
export function ticketFromHarbourSend(berth: string, now = new Date()): TicketDraft | null {
  if (!BERTH_ID.test(berth)) return null
  const minute = now.toISOString().slice(0, 16)
  return {
    sourceKey: `harbour-send/${berth}@${minute}`,
    title: `Work the ${berth} berth`,
    brief: `In wendell-britt/six-faces-council on main, run \`python3 board/waybill.py ${berth} --line\` and follow the line it prints.`,
    basis: { rows: [`harbour:${berth}`], answer: '', label: 'Send to Claude on the harbour', steer: '', savedAt: now.toISOString() },
    lanes: [...DEFAULT_LANES],
  }
}

/**
 * The ticket the board's "Pull now" button makes: a request to land his saved answers on main without a board read.
 * The pickup claims it like any Send; its row `pull:now` tells the thread to run `python3 board/live_pull.py` and close
 * the ticket (docs/pickup.md, "A pull request"). One ticket per minute, so a double tap makes one.
 */
export function ticketFromPullNow(now = new Date()): TicketDraft {
  const minute = now.toISOString().slice(0, 16)
  return {
    sourceKey: `pull-now@${minute}`,
    title: 'Pull his saved answers onto main',
    brief: 'In wendell-britt/six-faces-council on main, run `python3 board/live_pull.py`, then close this ticket with `python3 board/work_pickup.py done <id>`. Do not start a board read.',
    basis: { rows: ['pull:now'], answer: '', label: 'Pull now on the board', steer: '', savedAt: now.toISOString() },
    lanes: ['claude'],  // the pull needs a session with the council token, not a freebuff lane,
  }
}

/* Freebuff is attended. These projections are read-only and never authorize
 * execution; the actual signed-in worker must pass work_begin's fences. */
type LaunchRow = Pick<HumanStartChild, 'id' | 'title' | 'lane' | 'state' | 'basis' | 'brief'>

export function stagedFreebuffLaunch(t: LaunchRow) {
  if (t.lane !== 'freebuff' || t.state !== 'ready') return null
  return freebuffLaunch({ ...t, prerequisites: 'unknown', authority: 'unknown' })
}

// No policy is chosen by default. A steward may configure a threshold at deployment.
export function freebuffBatchThreshold(raw = process.env.WORK_FREEBUFF_BATCH_THRESHOLD) {
  if (!raw || !/^\d+$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 2 && n <= 100 ? n : null
}

/** Only use with the complete authorized Freebuff ready deck. The graph must
 * affirm campaign binding and every declared dependency; absence of evidence
 * is not execution permission. Authority here is staging scope compatibility,
 * not the future worker's authentication or access. No writes. */
export async function projectFreebuffDeck(db: Db, rows: LaunchRow[], threshold: number) {
  const children: HumanStartChild[] = rows.map(t => ({ ...t, campaign: undefined, prerequisites: 'unknown', authority: 'unknown' }))
  try {
    const ids = rows.map(t => 'ticket:' + t.id)
    const [edges, claims] = await Promise.all([
      db.boardEdge.findMany({ where: { board: 'council', retiredAt: null, OR: [
        { kind: 'blocks', toNode: { in: ids } }, { kind: 'serves', fromNode: { in: ids } },
      ] }, select: { fromNode: true, toNode: true, kind: true } }),
      db.workTicket.findMany({ where: { state: 'claimed' }, select: { id: true, brief: true, basis: true, state: true } }),
    ])
    for (const c of children) {
      const b = (c.basis ?? {}) as { campaign?: unknown; blockedOn?: unknown }
      const campaign = typeof b.campaign === 'string' ? b.campaign.trim() : ''
      if (campaign && edges.some(e => e.kind === 'serves' && e.fromNode === 'ticket:' + c.id && e.toNode === 'record:' + campaign))
        c.campaign = campaign
      const incoming = edges.filter(e => e.kind === 'blocks' && e.toNode === 'ticket:' + c.id)
      if (conceptGate(c.basis)) c.prerequisites = 'blocked'
      else if (Array.isArray(b.blockedOn) && b.blockedOn.every(x => typeof x === 'string') &&
        incoming.every(e => e.fromNode.startsWith('ticket:'))) {
        const deps = [...new Set([...b.blockedOn as string[], ...incoming.map(e => e.fromNode.slice(7))])]
        const found = deps.length ? await db.workTicket.findMany({ where: { id: { in: deps } }, select: { id: true, state: true } }) : []
        c.prerequisites = deps.every(id => found.some(d => d.id === id && d.state === 'done')) ? 'verified' : 'blocked'
      }
      const own = contractOf(c.basis, c.brief)
      const conflict = claims.filter(t => t.state === 'claimed' && t.id !== c.id).some(t => {
        const other = contractOf(t.basis, t.brief)
        return !other.repo || !other.files?.length || !own.repo || !own.files?.length ||
          (own.repo === other.repo && scopesOverlap(own.files, other.files))
      })
      c.authority = conflict ? 'blocked' : 'verified'
    }
  } catch {
    // Never promote partial evidence from a failed graph/ownership read.
    for (const c of children) { c.prerequisites = 'unknown'; c.authority = 'unknown'; delete c.campaign }
  }
  return freebuffBatch(children, threshold)
}
