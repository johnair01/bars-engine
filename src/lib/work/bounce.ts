/**
 * @file Bounces: tickets a lane claimed and gave back without a result, read as what they are and turned into steers
 * or smaller quests (Wendell, 2026-12-12: "Let's find a way for those bounces to be steers or breakdowns into smaller
 * parts they can actually work using the basic moves and the campaign and quest model").
 *
 * A bounce lands as `auto-held: claimed 3 times and released with no move logged (last: <why>)` (before 2026-12-30:
 * `released without a result`). On 2026-12-12, 31 of the
 * newest 100 held tickets were auto-held, and the "why" was almost never "the lane is wrong": it was a missing picture,
 * a ship that had not happened, a phone nobody had, a box path, a ticket too big for one tick, or a worker that died
 * (`session ended with 1`). A bounce lifted by hand goes back to the same lane and bounces again (attempts 24 and 31 are
 * on the board). Each kind has its own next move, so the move is named here, in code, rather than left for a person to
 * read thirty reasons.
 *
 *  - `classifyBounce(result)` reads the reason and says the kind and the move: steer (another lane, or a split behind a
 *    concept ticket), wait (a ship or an answer), his-step (a device or credential only he has), or breakdown.
 *  - `breakdownTicket(db, id)` makes the breakdown: the ticket becomes a campaign and five quests, one per basic move
 *    of the game loop (Wake Up, Open Up, Clean Up, Grow Up, Show Up). Each quest is a ticket one tick can finish. The
 *    first is ready; each next one is held until the one before it is done (`advanceQuest`).
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

export type BounceKind =
  | 'needs-image' | 'waits-on-ship' | 'waits-on-his-answer' | 'his-step' | 'box-only'
  | 'too-large' | 'no-contract' | 'missing-input' | 'stale' | 'prerequisite' | 'session-ended' | 'other'
export type BounceMove = 'split' | 'wait' | 'his-step' | 'steer' | 'breakdown' | 'close-check' | 'hold'

export interface Bounce { kind: BounceKind; move: BounceMove; why: string; lane?: string }

/** The reason after `(last: `, or the whole result when it is not an auto-hold line. */
export function bounceReason(result: string | null | undefined): string {
  const r = (result ?? '').trim()
  const i = r.indexOf('(last:')
  if (i < 0) return r.replace(/^auto-held:\s*/i, '')
  const tail = r.slice(i + 6)
  const end = tail.lastIndexOf('). Lift the hold')
  return (end >= 0 ? tail.slice(0, end) : tail).trim()
}

/** True for a ticket that bounced: auto-held, or held with a worker's own "blocked/needs" line. */
export const isBounce = (state: string, result: string | null | undefined) => state === 'held' && /^auto-held/i.test((result ?? '').trim())

/**
 * Read the reason a worker gave and name the move. The tests are ordered: the first that matches wins, size before picture before
 * ship before device, because a ticket that needs a picture is never fixed by waiting for a ship. Anything unread is
 * `other` and goes to a breakdown, which is the safe default (it only makes smaller tickets).
 */
export function classifyBounce(result: string | null | undefined): Bounce {
  const why = bounceReason(result)
  const t = why.toLowerCase()
  const has = (re: RegExp) => re.test(t)
  // Size first: a ticket too big for one tick names its parts' blockers too (a phone, a picture, a draft), and cutting it is the fix.
  if (has(/too large|too big|needs splitting|8 items|several need/))
    return { kind: 'too-large', move: 'breakdown', why }
  if (has(/image model|concept art|no gemini|draw(s|ing)? .*art|new face\/hair art|image lane/))
    return { kind: 'needs-image', move: 'split', lane: 'chatgpt', why }
  if (has(/waits on his answer|board row [\w-]+; build waits|asked first per ticket|waiting on (his|an) answer/))
    return { kind: 'waits-on-his-answer', move: 'wait', why }
  if (has(/(still open|not shipped|not on main|ship-next|after #\d+ ships|retry after the daily ship|stale-wait|not in main|still draft)/))
    return { kind: 'waits-on-ship', move: 'wait', why }
  if (has(/real phone|remote control|sign-in|signed in|his step|his device|his phone|credential|bot wall|403|needs his mac|owner-only/))
    return { kind: 'his-step', move: 'his-step', why }
  if (has(/box-only|\/opt\/|not in a claude cloud|calrunian box/))
    return { kind: 'box-only', move: 'steer', lane: 'calrunian', why }
  if (has(/stale|premature|already landed|superseded|already on main|premise not met/))
    return { kind: 'stale', move: 'close-check', why }
  if (has(/no repo|no files|no done line|lacks all|ticket_check lacks/))
    return { kind: 'no-contract', move: 'breakdown', why }
  if (has(/prerequisite|unmet|blocked by two|blocked on source|source gaps|not locatable|not in the store|exists nowhere|no record|cannot find|find_records cannot|inputs? (is|are) not/))
    return { kind: has(/prerequisite|unmet/) ? 'prerequisite' : 'missing-input', move: 'breakdown', why }
  if (has(/session ended|lane timed out|released (without a result|with no move logged) \(last: no note/))
    return { kind: 'session-ended', move: 'breakdown', why }
  return { kind: 'other', move: 'breakdown', why }
}

/** The basic moves of the game loop, in order (Wendell: "all work follows the game loop Wake Up / Open Up / Clean Up / Grow Up / Show Up"). */
export const QUEST_MOVES = ['wake', 'open', 'clean', 'grow', 'show'] as const
export type QuestMove = (typeof QUEST_MOVES)[number]
const MOVE_NAME: Record<QuestMove, string> = { wake: 'Wake Up', open: 'Open Up', clean: 'Clean Up', grow: 'Grow Up', show: 'Show Up' }

const RULES = [
  'Consult the Council MCP first (whoami, ticket_check, find_records, list_pictures, canon_lookup). Where it has a hole, file a ticket for the hole (post_ticket) and stop; do not improvise around it.',
  'Not done or not checked means a ticket with a remediation plan. A picture you did not look at is not checked.',
  'If the work needs a picture drawn, it goes to the image lane as its own ticket (post_ticket needs ["image"]); this lane has no image model.',
].join('\n')

/** What each quest asks, tuned by what the bounce said blocked it. One tick of work each. */
export function questBrief(move: QuestMove, parent: { id: string; title: string; brief: string }, bounce: Bounce, n: number): string {
  const head = `Quest ${n} of 5, ${MOVE_NAME[move]}, in the campaign "${parent.title}" (parent ticket ${parent.id}).\nThe parent bounced: ${bounce.why || 'no reason was given'}\n`
  const body: Record<QuestMove, string> = {
    wake: 'Wake Up is the cheapest research: read what the record already holds on this (find_records, the parent brief below, the last worker\'s notes on the parent), and write down the holes as a short list. Nothing is built. Finish by naming, in your result, the holes and which later quest each belongs to.',
    open: 'Open Up is the smallest possible start: state the done line (one sentence a check can test), the repo and the files a lane may change, and the one slice the next quests will build. Write them onto the parent with the contract lines in its brief (`repo:`, `files:`, `done:`, `goal:`). If the done line needs an answer from Wendell, post the board row and finish this quest saying so.',
    clean: `Clean Up clears the blocker the bounce named${bounce.kind === 'prerequisite' || bounce.kind === 'missing-input' ? ' (its missing input or prerequisite: find it, file it, or file the ticket that makes it)' : bounce.kind === 'too-large' ? ' (the size: cut the work into slices of one tick each and name them)' : ''}. If the blocker is a step only Wendell can take, file it as a ticket with the exact step and hold; do not wait on it inside this quest.`,
    grow: 'Grow Up names the capability the slice needs and shows it on one small case: the tool you can run, the check you can pass, the thing you can now do. Feed it what Clean Up pulled. Nothing is built in this quest. If no capability is missing, finish by saying which one you already hold and what shows it.',
    show: 'Show Up builds the one slice Open Up named, and only that slice. Test it locally first (scripts/local/check.sh). If it would not finish in one tick, split it again instead of starting it. Then put the result where it can be seen: a look with pictures you viewed (close-ups, not only hashes), a draft pull request marked ship-next when the local check is green, or the live page. Say what was not checked, and file a ticket with a remediation plan for each.',
  }
  return `${head}\n${body[move]}\n\n${RULES}\n\nThe parent's brief, for context:\n${parent.brief.slice(0, 5000)}`
}

/**
 * Break a ticket into a campaign of five quests, one per basic move. The parent becomes the campaign: held, its basis
 * lists the quests and carries the bounce. The first quest is ready; each later one is held until the one before is done
 * (`advanceQuest`). A second call returns the first call's quests. Quests inherit the parent's contract, so a lane that
 * needs one can take them. `lane` defaults to the parent's lane order (claude when it was an image lane).
 */
export async function breakdownTicket(db: Db, id: string, opts: { by: string; now?: Date } = { by: 'breakdown' }):
  Promise<{ ok: true; already: boolean; bounce: Bounce; quests: { id: string; move: QuestMove; state: string }[] } | { ok: false; status: number; error: string }> {
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return { ok: false, status: 404, error: 'No such ticket' }
  if (t.state !== 'held' && t.state !== 'ready') return { ok: false, status: 409, error: `The ticket is ${t.state}; only a ready or held ticket can be broken down` }
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const bounce = classifyBounce(t.result)
  const lane = t.lanes.find(l => l === 'claude') ?? 'claude'
  const quests: { id: string; move: QuestMove; state: string }[] = []
  const now = opts.now ?? new Date()
  let prev: string | null = null
  for (const [i, move] of QUEST_MOVES.entries()) {
    const key = `quest/${t.id}/${move}`
    const found = await db.workTicket.findUnique({ where: { sourceKey: key } })
    if (found) { quests.push({ id: found.id, move, state: found.state }); prev = found.id; continue }
    const first = i === 0
    const c: { id: string; state: string } = await db.workTicket.create({ data: {
      sourceKey: key, title: `${MOVE_NAME[move]}: ${t.title}`.slice(0, 200), brief: questBrief(move, t, bounce, i + 1),
      basis: { rows: [], answer: '', label: 'quest', steer: '', savedAt: now.toISOString(), basis: 'quest',
        ...(basis.contract ? { contract: basis.contract } : {}), ...(basis.goal ? { goal: basis.goal } : {}),
        quest: { move, n: i + 1, of: 5, parent: t.id, next: i < 4 ? QUEST_MOVES[i + 1] : null, previous: prev } } as Prisma.InputJsonValue,
      lanes: [lane], lane, state: first ? 'ready' : 'held',
      ...(first ? {} : { result: `quest-wait: ${MOVE_NAME[QUEST_MOVES[i - 1]]} must finish first` }) } })
    quests.push({ id: c.id, move, state: c.state })
    prev = c.id
  }
  const already = quests.every(q => !!q.id) && (!!basis.breakdown || (!!basis.campaign && typeof basis.campaign === 'object'))
  await db.workTicket.update({ where: { id: t.id }, data: {
    state: 'held', claimedBy: null, leaseUntil: null, attempts: 0,
    result: `campaign: broken into five quests (${quests.map(q => q.id).join(', ')}); the parent closes when Show Up is done.`,
    basis: { ...basis, bounce, breakdown: { by: opts.by, at: now.toISOString(), quests: quests.map(q => q.id) } } as unknown as Prisma.InputJsonValue } })
  return { ok: true, already, bounce, quests }
}

/**
 * A quest finished: ready the next one. Show Up finished closes the parent campaign. Safe to call for any ticket; one
 * that is not a quest does nothing.
 */
export async function advanceQuest(db: Db, ticket: { id: string; basis: unknown; result?: string | null }, now = new Date()): Promise<{ readied?: string; closedParent?: string } | null> {
  const q = (ticket.basis as { quest?: { move?: string; parent?: string } } | null | undefined)?.quest
  if (!q?.parent || !q.move) return null
  const i = QUEST_MOVES.indexOf(q.move as QuestMove)
  if (i < 0) return null
  if (i < QUEST_MOVES.length - 1) {
    const next = await db.workTicket.findUnique({ where: { sourceKey: `quest/${q.parent}/${QUEST_MOVES[i + 1]}` } })
    if (next && next.state === 'held') {
      await db.workTicket.update({ where: { id: next.id }, data: { state: 'ready', attempts: 0, result: null } })
      return { readied: next.id }
    }
    return null
  }
  const parent = await db.workTicket.findUnique({ where: { id: q.parent } })
  if (parent && parent.state !== 'done') {
    await db.workTicket.update({ where: { id: parent.id }, data: { state: 'done', doneAt: now, leaseUntil: null,
      result: `Done through its quests; Show Up ${ticket.id}: ${(ticket.result ?? '').slice(0, 400)}` } })
    return { closedParent: parent.id }
  }
  return null
}
