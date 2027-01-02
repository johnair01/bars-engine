/**
 * @route POST /api/work/:id/:move
 * @entity SYSTEM
 * @description A worker's move on the ticket it claimed: heartbeat (extend the lease), done (with its result, a pull
 *   request link or a note), release (give it back to the lane's deck) or failed; and unhold, which lifts a hold (a held ticket goes back to ready). Work queues, slice 1;
 *   unhold: Board v2 part 2, slice 1b. retry: a failed ticket returns to the deck once a review of the failure
 *   exists and names it.
 * @permissions the token of the lane that holds the ticket, or COUNCIL_MENU_TOKEN (retry and close: council only).
 *   The board owner's sign-in also signs unhold, close and retry, so a hold reaches the board without a token
 * @example POST /api/work/ckx123/retry {"aar":"COUNCIL/logs/AAR_2026-11-18_deepai-timeouts.md"}
 * @example POST /api/work/ckx123/close {"result":"https://github.com/johnair01/bars-engine/pull/872"}
 *   (close: council only; shuts a held, failed, ready or claimed ticket whose work is already done, which `done` refuses)
 *   (`cites` and `built_by` are optional lists of record ids: the canon or bible records the work used, and what built it;
 *   a game-work done without `cites` is recorded as would-refuse, not refused; `context` is the list of receipt ids claude_context wrote,
 *   recorded for every ticket; a claude-lane done without a receipt this server wrote is refused unless the result starts `stale:`)
 * @example POST /api/work/ckx123/release {"result":"needs an image model; this lane has none","steer":"chatgpt"}
 * @example POST /api/work/ckx123/release {"result":"too big for one run","split":[{"title":"...","brief":"...","move":"Clean Up","done":"..."}, ...]}
 * @example POST /api/work/ckx123/release {"result":"needs his Mac: the Blender harness lives there","hold":true,"waitsOn":"record:<id>"}
 * @example POST /api/work/ckx123/failed {"result":"tests fail on main","waitsOn":"ticket:<id>"}   (or "waitsOn":"nothing")
 *   (release takes one of steer, split or hold; a plain release is taken only while the lane's lamp is out. src/lib/work/disposition.ts.
 *   `hold` with a reason: the ticket rests held with the reason kept as basis.hold, instead of going back to the deck.
 *   `split` makes 2 to 6 child tickets, each with a basic move and `done`, and closes the parent as split; optional `quest` names the parent quest)
 * @example POST /api/work/ckx123/done {"result":"https://github.com/wendell-britt/six-faces-council/pull/700","look":"lh-brass-look-3"}
 *   (`look` is optional: the board row of the look the voyage brought home; GET /api/work/rings reads it)
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { isBoardOwner } from '@/lib/board/owner'
import { isLane, laneCaller } from '@/lib/work/lanes'
import { ticketKind } from '@/lib/work/lanes'
import { cleanIds, recordDoneShadow } from '@/lib/work/shadow'
import { contextFinding, contextRequired, NEEDS_CONTEXT } from '@/lib/work/claude-context'
import { closeTicket, moveTicket, retryTicket, unholdTicket } from '@/lib/work/queue'
import { failCause, linkBlockers } from '@/lib/work/waits-on'
import { releaseTicket } from '@/lib/work/disposition'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }
const MOVES = new Set(['heartbeat', 'done', 'release', 'failed', 'unhold', 'retry', 'close'])
/** The moves the board owner signs himself: the three doors a held or failed ticket waits behind. */
const OWNER_MOVES = new Set(['unhold', 'close', 'retry'])
/** The name of the review that justifies a retry: a path or a link, no spaces. */
const AAR = /^[A-Za-z0-9._:\/-]{3,300}$/

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; move: string }> }) {
  const { id, move } = await params
  if (!MOVES.has(move)) return NextResponse.json({ error: 'move must be heartbeat, done, release, failed, unhold, retry or close' }, { status: 404 })
  const t = await db.workTicket.findFirst({ where: { id, lane: { not: EXECUTION_LANE } }, select: { lane: true, title: true, brief: true, basis: true } })
  if (!t) return NextResponse.json({ error: 'No such ticket' }, { status: 404 })
  const who = isLane(t.lane) ? laneCaller(req, t.lane) : null
  // The owner's own sign-in opens the three doors a held or failed ticket waits behind (2026-12-02: a decision only he
  // can answer, behind a door only a token opened). /api/work/:id/steer already lets him in the same way.
  const owner = !who && (await isBoardOwner())
  if (!who && !owner) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (owner && !OWNER_MOVES.has(move))
    return NextResponse.json({ error: `the owner signs unhold, close and retry; ${move} is a worker's move and stays its lane's` }, { status: 403 })
  const b = (await req.json().catch(() => ({}))) as { result?: unknown; look?: unknown; aar?: unknown; hold?: unknown; inheritance?: unknown; cites?: unknown; built_by?: unknown; steer?: unknown; split?: unknown; quest?: unknown; context?: unknown; waitsOn?: unknown; holdReason?: unknown; noteAnswers?: unknown }
  const result = typeof b.result === 'string' ? b.result.slice(0, 2000) : null
  if (move === 'unhold') {
    const u = await unholdTicket(db, id, who ?? 'owner', new Date())
    if (!u.ok) return NextResponse.json({ error: u.error, cause: u.cause, boundary: u.boundary }, { status: u.status })
    return NextResponse.json({ ticket: { id: u.ticket.id, state: u.ticket.state, lane: u.ticket.lane, attempts: u.ticket.attempts },
      recovery: u.recovery, boundary: u.boundary }, { headers: NO_STORE })
  }
  if (move === 'close') {
    if (who && who !== 'council') return NextResponse.json({ error: 'close is signed by council or the board owner' }, { status: 403 })
    const c = await closeTicket(db, id, result ?? '', who ?? 'owner', new Date())
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: c.status })
    return NextResponse.json({ ticket: { id: c.ticket.id, state: c.ticket.state, lane: c.ticket.lane, result: c.ticket.result } }, { headers: NO_STORE })
  }
  if (move === 'retry') {
    if (who && who !== 'council') return NextResponse.json({ error: 'retry is signed by council or the board owner: a review of the failure is not the failed maker\'s to give' }, { status: 403 })
    const aar = typeof b.aar === 'string' && AAR.test(b.aar) ? b.aar : null
    if (!aar) return NextResponse.json({ error: 'retry needs aar: the path or link of the review that explains the failure' }, { status: 400 })
    const r = await retryTicket(db, id, aar, who ?? 'owner', new Date())
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane } }, { headers: NO_STORE })
  }
  if (move === 'release') {
    const r = await releaseTicket(db, id, who === 'lane' ? t.lane : null, b as Record<string, unknown>, new Date())
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, leaseUntil: r.ticket.leaseUntil, result: r.ticket.result },
      ...('children' in r ? { children: r.children } : {}) }, { headers: NO_STORE })
  }
  const look = typeof b.look === 'string' && /^[A-Za-z0-9._:-]{1,120}$/.test(b.look) ? b.look : null
  // Picture work ends in a look row Wendell can see (2026-11-21: DeepAI closed four tickets and posted no look because
  // none asked for one). A picture ticket is done with `look` (the board row id) or a result that says `no look:` and why.
  if (move === 'done' && !look && ticketKind(t.title, t.brief) === 'picture' && !/\bno look:/i.test(result ?? '')) {
    return NextResponse.json({ error: 'a picture ticket is done with look (the board row id of the look you posted), or a result saying "no look: <why>"' }, { status: 400 })
  }
  // A ticket that pins inheritance is done only through the gate, on this lane path as on chatgpt_complete.
  let inheritance: unknown = null
  if (move === 'done' && (t.basis as { inheritance?: unknown } | null)?.inheritance) {
    const { gateCompletion } = await import('@/lib/work/inheritance-boundary')
    const g = await gateCompletion(t.basis, b.inheritance as never)
    if (!g.ok) return NextResponse.json({ error: g.error, reason: 'inheritance-missing', receipt: g.receipt ?? null }, { status: 412 })
    inheritance = g.receipt
  }
  // Context receipt (claude-context.ts): done cites the receipt claude_context wrote. Refused for the claude lane (Wendell, 2026-12-12) unless the result starts `stale:`; recorded for the others.
  if (move === 'done' && contextRequired(t.lane, result)) {
    const cur = await db.workTicket.findUnique({ where: { id }, select: { basis: true } })
    if (!contextFinding(cur?.basis, cleanIds(b.context)).ok) return NextResponse.json({ error: NEEDS_CONTEXT }, { status: 400 })
  }
  // A failed ticket says what it waits on, or that it waits on nothing (waits-on.ts); the link is stored with the move.
  const waits = move === 'failed' ? await failCause(db, id, b.waitsOn) : { nodes: [] as string[] }
  if ('error' in waits) return NextResponse.json({ error: waits.error }, { status: 400 })
  // Answers to the notes left on this work come with its done (notes.ts).
  if (move === 'done' && b.noteAnswers !== undefined) {
    const { takeAnswers } = await import('@/lib/work/notes')
    const wrong = await takeAnswers(db, 'done', { ticketId: id, noteAnswers: b.noteAnswers })
    if (wrong) return NextResponse.json({ error: wrong }, { status: 400 })
  }
  const r = await moveTicket(db, id, who === 'lane' ? t.lane : null, move as 'done', result, new Date(), look, b.hold === true)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await linkBlockers(db, id, waits.nodes)
  if (inheritance) {
    const nb = r.ticket.basis as { inheritance?: object } | null
    await db.workTicket.update({ where: { id }, data: { basis: { ...(nb ?? {}), inheritance: { ...(nb?.inheritance ?? {}), receipt: inheritance } } as never } })
  }
  // Shadow check (pipeline-discipline-gates-1): record a game-work done's gaps and write cites / built_by edges; never refuses.
  if (move === 'done') await recordDoneShadow(db, r.ticket, b)
  return NextResponse.json({ ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane,
    leaseUntil: r.ticket.leaseUntil, result: r.ticket.result } }, { headers: NO_STORE })
}
