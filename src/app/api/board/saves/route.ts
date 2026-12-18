/**
 * @route GET|POST /api/board/saves
 * @entity SYSTEM
 * @description The boards' store (nonprofit, council): read every document, or save one, as the board's single owner;
 *   a council menu seal also writes each item as a Tap the Vein task, and a council seeds save sets that task aside
 * @permissions owner (bars-engine sign-in cookie naming BOARD_OWNER_PLAYER_ID); Council question choices also accept COUNCIL_MENU_TOKEN in the Authorization header
 * @example GET /api/board/saves?board=nonprofit
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { boardOwnerId, isBoardOwner } from '@/lib/board/owner'
import { tokenMatches } from '@/lib/council/token'
import { applyWrite, MAX_SAVE_BYTES, RECORD_KINDS, validateSave } from '@/lib/board/save'
import { lastPull, latestDoc, latestDocs, settledSeq, unrecordedSaves } from '@/lib/board/store'
import { writeBoardSeal } from '@/lib/tap-the-vein/board-seal'
import { setAsideFromBoard } from '@/lib/tap-the-vein/board-set-aside'
import { ticketFromSave } from '@/lib/work/from-save'
import { carryAnswer, groupTicket, planFromStore, rehomeTickets } from '@/lib/board/look-group-db'
import { readyDraftsAfterSave } from '@/lib/board/ready-drafts'
import { wakePickupAfter } from '@/lib/work/wake'
import { replyToChatAfter } from '@/lib/board/support/respond'
import { PAGE_PATHS, pushedSha } from '@/lib/board/content-store'
import { carriesLink, leanDoc, leanDocs, originOf, restorePictures } from '@/lib/board/pictures'

export const dynamic = 'force-dynamic'
// The pickup wake sleeps out its batching window after the response (src/lib/work/wake.ts), so the function must live longer.
export const maxDuration = 180
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!(await isBoardOwner())) return NextResponse.json({ error: 'Sign in as the board owner' }, { status: 401 })
  const board = req.nextUrl.searchParams.get('board') || 'nonprofit'
  // page: the board's current build, so a page open since an older build reloads instead of losing the rows main has
  // recorded since (they leave this read once recorded; board-reverts, 2026-11-03).
  // cursor: the change-log number this read covers, so the page asks GET /api/board/changes for what came after it
  // (live board step 3). Null where the log is not numbered yet; the page then keeps its whole-store refresh.
  const [cursor, docs, pull, waiting, page] = await Promise.all([Promise.resolve().then(() => settledSeq(board)).catch(() => null),
    latestDocs(board, { leaveOutRecordedRows: true }), lastPull(board),
    unrecordedSaves(board), PAGE_PATHS[board] && !(board === 'nonprofit' && process.env.BOARD_PAGE_URL) ? pushedSha(PAGE_PATHS[board]) : null])
  // Pictures on demand: each large picture goes out as a link the browser fetches when the page draws it
  // (board-store-size.md step 4).
  return NextResponse.json({ docs: leanDocs(docs, originOf(req), board), lastPull: pull, unrecorded: waiting, page, cursor },
    { headers: NO_STORE })
}

export async function POST(req: NextRequest) {
  const ownerSession = await isBoardOwner()
  const authorization = req.headers.get('authorization')
  const menuSecret = process.env.COUNCIL_MENU_TOKEN
  const menuToken = !ownerSession && !!menuSecret && !!authorization &&
    tokenMatches(authorization.startsWith('Bearer ') ? authorization.slice(7) : authorization, menuSecret)
  if (!ownerSession && !menuToken) return NextResponse.json({ error: 'Sign in as the board owner or use the Council menu token' }, { status: 401 })
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== req.nextUrl.host) return NextResponse.json({ error: 'Cross-site save' }, { status: 403 })
  const raw = await req.text()
  if (raw.length > MAX_SAVE_BYTES) return NextResponse.json({ error: 'Save too large' }, { status: 413 })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Not JSON' }, { status: 400 }) }
  const v = validateSave(body)
  if (!v.ok) return NextResponse.json({ error: 'Not a board save', details: v.errors }, { status: 422 })
  const { board, collection, docId } = v.save
  // The menu token may save a chat answer to an existing Council question: a listed option, a steer note, or both,
  // with the chat source in `via`. It cannot edit board state, replace an answer, or invent a choice. Owner cookie
  // saves keep their existing contract.
  if (menuToken) {
    const data = v.save.data
    const choice = typeof data.choice === 'string' ? data.choice.trim() : ''
    const rawSteer = typeof data.steer === 'string' ? data.steer : ''
    const steer = rawSteer.trim()
    const via = typeof data.via === 'string' ? data.via.trim() : ''
    const keys = new Set(['choice', 'steer', 'savedAt', 'via'])
    if (board !== 'council' || collection !== 'questions' || v.save.mode === 'update' ||
        Object.keys(data).some(k => !keys.has(k)) || !/^chat(?::|$)/.test(via) || via.length > 200 ||
        (data.choice !== undefined && typeof data.choice !== 'string') ||
        (data.steer !== undefined && typeof data.steer !== 'string') || steer.length > 2000 ||
        (!choice && !steer))
      return NextResponse.json({ error: 'Menu token may only save a chat answer to an existing Council question' }, { status: 403 })
    const [question, answer, settled] = await Promise.all([
      latestDoc('council', 'rows', docId), latestDoc('council', 'questions', docId),
      latestDoc('council', 'resolved', `questions--${docId}`),
    ])
    if (!question || question.kind !== 'questions' || !Array.isArray(question.options) ||
        (choice && !question.options.some(option => option && typeof option === 'object' && option.v === choice)))
      return NextResponse.json({ error: 'Question or option not found' }, { status: 422 })
    if (answer) return NextResponse.json({ error: 'Question already answered' }, { status: 409 })
    if (settled && settled.decision !== 'deferred')
      return NextResponse.json({ error: 'Question already settled' }, { status: 409 })
    // Keep the stored answer in the board's own shape: no empty choice field when only a steer note is given.
    v.save.data = { ...(choice ? { choice } : {}), ...(steer ? { steer: rawSteer } : {}), savedAt: data.savedAt, via }
  }
  if (collection === 'rows')  // rows are the council's, posted by sessions (/api/board/session-writes); his saves are answers
    return NextResponse.json({ error: 'Rows are posted by sessions, not saved from the page' }, { status: 403 })
  // A voice event is his only when he made it: the owner's cookie sets the mark and a body's own value is dropped
  // (voice-desk FR-003). Only the owner's cookie reaches here with a voice save; the menu token is refused above.
  if (collection === 'voice') {
    const { marked_by: _ignored, ...rest } = v.save.data
    v.save.data = ownerSession ? { ...rest, marked_by: 'wendell' } : rest
  }
  // A chat message is his only when the owner's cookie wrote it; the menu token cannot reach it (refused above).
  if (collection === 'chat') v.save.data = { ...v.save.data, from: 'wendell' }
  // A page that read a picture as its link and saves the document back gets the picture put back first.
  const linked = carriesLink(v.save.data)
  const latest = v.save.mode === 'update' || linked ? await latestDoc(board, collection, docId) : null
  if (linked) v.save.data = restorePictures(v.save.data, { board, collection, docId }, latest)
  const doc = applyWrite(v.save.mode === 'update' ? latest : null, v.save)
  const data = { board, collection, docId, recordedAt: RECORD_KINDS.has(collection) ? null : new Date(),
                 record: RECORD_KINDS.has(collection) ? null : 'board state; not recorded on main' }
  // The Council Board's seal: each sealed item becomes a Tap the Vein task and the menu carries its id (ttv-one-store).
  const owner = boardOwnerId()
  // "Set aside" on the Council Board: the task rests in his seed library, recorded here, not on main (docs/seed-library.md).
  if (board === 'council' && collection === 'seeds') {
    if (!owner) return NextResponse.json({ error: 'BOARD_OWNER_PLAYER_ID is not set' }, { status: 503 })
    const out = await db.$transaction(async (tx) => {
      const r = await setAsideFromBoard(tx, owner, docId)
      if (!r.ok) return r
      const row = await tx.boardSave.create({ data: { ...data, recordedAt: new Date(), record: 'set aside in bars-engine',
        data: doc as object }, select: { receivedAt: true } })
      return { ...r, receivedAt: row.receivedAt }
    })
    if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE })
    return NextResponse.json({ ok: true, doc, receivedAt: out.receivedAt }, { headers: NO_STORE })
  }
  const seal = board === 'council' && collection === 'morning' && docId === 'menu' && typeof doc.menu === 'string' && owner
  const row = seal
    ? await db.$transaction(async (tx) => {
        doc.menu = await writeBoardSeal(tx, owner, doc.menu as string)
        return tx.boardSave.create({ data: { ...data, data: doc as object }, select: { receivedAt: true } })
      })
    : await db.boardSave.create({ data: { ...data, data: doc as object }, select: { receivedAt: true } })
  // Push from the board: his answer to a council question goes to the work lanes as it is saved (work queues, slice 1).
  // Related looks answer as one (look groups): the answer carries to the open looks in its group, a compost with a
  // survivor moves its tickets there instead of orphaning them, and a look that supersedes others takes their tickets.
  let plan = null
  if (board === 'council' && collection === 'questions') {
    try { plan = await planFromStore(db, board, docId, await latestDoc(board, 'rows', docId), doc) }
    catch (e) { console.error('[board] look group plan failed', docId, e) }
  }
  const work = plan?.skipTicket ? null : await ticketFromSave(db, board, collection, docId, doc)
  if (plan) {
    try {
      if (plan.carryTo.length) await carryAnswer(db, board, docId, plan.carryTo, doc)
      if (plan.rehome) await rehomeTickets(db, plan.rehome.from, plan.rehome.to)
      if (work?.created && plan.carryTo.length) await groupTicket(db, work.id, [docId, ...plan.carryTo])
    } catch (e) { console.error('[board] look group carry failed', docId, e) }
  }
  // His answer starts the work: a new Claude-lane ticket wakes the pickup now, not at the next hourly run.
  if (work?.created && work.lane === 'claude' && work.state !== 'held')
    wakePickupAfter(collection === 'steps' ? `card ${docId} sent to a face` : collection === 'positions' ? `Claude Takes It on ${docId}` : `answer to ${docId}`)
  // His plain yes on a look readies the drafts that waited on it, after this answers (writers-api FR-004).
  readyDraftsAfterSave(board, collection, docId, doc)
  // His chat message is answered by the board's help desk (deterministic rules, then a low-cost model, then a session).
  if (board === 'council' && collection === 'chat') replyToChatAfter(docId, doc)
  return NextResponse.json({ ok: true, doc: leanDoc(doc, originOf(req), { board, collection, docId }), receivedAt: row.receivedAt,
    ...(work ? { work } : {}) }, { headers: NO_STORE })
}
