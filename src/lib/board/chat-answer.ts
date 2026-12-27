import 'server-only'
import { db } from '@/lib/db'
import { latestDoc } from '@/lib/board/store'
import { ticketFromSave } from '@/lib/work/from-save'
import { carryAnswer, groupTicket, planFromStore, rehomeTickets } from '@/lib/board/look-group-db'
import { readyDraftsAfterSave } from '@/lib/board/ready-drafts'
import { wakePickupAfter } from '@/lib/work/wake'
import { isChargeRow } from '@/lib/board/look-app/charge'

/**
 * His answer given in a chat, saved on an existing Council question row (bars-engine #1462): a listed option, a steer
 * note, or both, with the chat source in `via`. Shared by POST /api/board/saves (menu token) and the MCP tool
 * answer_row (his own sign-in), so both refuse the same things: an invented option, a replaced answer, a settled row.
 */
export type ChatAnswerCheck =
  | { ok: true; data: Record<string, unknown>; label: string | null }
  | { ok: false; status: number; error: string }

const KEYS = new Set(['choice', 'steer', 'savedAt', 'via'])
const SHAPE = 'Only a chat answer can be saved here: a listed choice, a steer note, or both, with a `via` that starts with chat'

export async function checkChatAnswer(docId: string, data: Record<string, unknown>): Promise<ChatAnswerCheck> {
  const choice = typeof data.choice === 'string' ? data.choice.trim() : ''
  const rawSteer = typeof data.steer === 'string' ? data.steer : ''
  const steer = rawSteer.trim()
  const via = typeof data.via === 'string' ? data.via.trim() : ''
  if (Object.keys(data).some(k => !KEYS.has(k)) || !/^chat(?::|$)/.test(via) || via.length > 200 ||
      (data.choice !== undefined && typeof data.choice !== 'string') ||
      (data.steer !== undefined && typeof data.steer !== 'string') || steer.length > 2000 || (!choice && !steer))
    return { ok: false, status: 403, error: SHAPE }
  const [question, answer, settled] = await Promise.all([
    latestDoc('council', 'rows', docId), latestDoc('council', 'questions', docId),
    latestDoc('council', 'resolved', `questions--${docId}`),
  ])
  const option = question && Array.isArray(question.options)
    ? question.options.find(o => o && typeof o === 'object' && (o as { v?: unknown }).v === choice) as { label?: unknown } | undefined
    : undefined
  if (!question || question.kind !== 'questions' || !Array.isArray(question.options) || (choice && !option))
    return { ok: false, status: 422, error: 'Question or option not found' }
  if (answer) return { ok: false, status: 409, error: 'Question already answered' }
  if (settled && settled.decision !== 'deferred') return { ok: false, status: 409, error: 'Question already settled' }
  // Keep the stored answer in the board's own shape: no empty choice field when only a steer note is given.
  return {
    ok: true,
    data: { ...(choice ? { choice } : {}), ...(steer ? { steer: rawSteer } : {}), savedAt: data.savedAt, via },
    label: option && typeof option.label === 'string' ? option.label : null,
  }
}

export type SaveWork = Awaited<ReturnType<typeof ticketFromSave>>

/**
 * What a saved answer starts, the same for every path that saves one: the look group's carry, the work ticket, the
 * pickup wake and the drafts that waited on it.
 */
export async function afterBoardSave(board: string, collection: string, docId: string, doc: Record<string, unknown>): Promise<SaveWork> {
  // Push from the board: his answer to a council question goes to the work lanes as it is saved (work queues, slice 1).
  // Related looks answer as one (look groups): the answer carries to the open looks in its group, a compost with a
  // survivor moves its tickets there instead of orphaning them, and a look that supersedes others takes their tickets.
  let plan = null
  let row: Record<string, unknown> | null = null
  if (board === 'council' && collection === 'questions') {
    try { row = await latestDoc(board, 'rows', docId); plan = await planFromStore(db, board, docId, row, doc) }
    catch (e) { console.error('[board] look group plan failed', docId, e) }
  }
  const charged = board === 'council' && collection === 'questions'
    && (docId.startsWith('closing-read-') || doc.cardMove === 'charge' || isChargeRow(row))
  const work = plan?.skipTicket || charged ? null : await ticketFromSave(db, board, collection, docId, doc)
  if (plan) {
    try {
      if (plan.carryTo.length) await carryAnswer(db, board, docId, plan.carryTo, doc)
      if (plan.rehome) await rehomeTickets(db, plan.rehome.from, plan.rehome.to)
      if (work?.created && plan.carryTo.length) await groupTicket(db, work.id, [docId, ...plan.carryTo])
    } catch (e) { console.error('[board] look group carry failed', docId, e) }
  }
  // A charge is feedback: it is kept on the work it is about and opens no work of its own.
  if (charged) {
    try { await (await import('./closing-read-db')).recordClosingRead(db, docId, doc) }
    catch (e) { console.error('[board] closing read not recorded', docId, e) }
  }
  // His answer starts the work: a new Claude-lane ticket wakes the pickup now, not at the next hourly run.
  if (work?.created && work.lane === 'claude' && work.state !== 'held')
    wakePickupAfter(collection === 'steps' ? `card ${docId} sent to a face` : collection === 'positions' ? `Claude Takes It on ${docId}` : `answer to ${docId}`)
  // His plain yes on a look readies the drafts that waited on it, after this answers (writers-api FR-004).
  readyDraftsAfterSave(board, collection, docId, doc)
  return work
}
