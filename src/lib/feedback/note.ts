/**
 * post_feedback: store an in-game feedback note. The screenshot goes through the same picture store as put_picture
 * (src/lib/board/picture-store.ts), and the note becomes one ready WorkTicket in the council work queue
 * (src/lib/work/queue.ts) carrying every field on its basis, so a lane can claim it with work_begin and read it back
 * with read_ticket / list_tickets.
 *
 * It is its own tool because the board's other write doors do not fit a feedback note: post_rows takes only the five
 * board lists (positions, questions, terms, causes, battles), a records document takes only the eight record kinds
 * and would change the board-save schema, and post_ticket refuses a ticket with no ruling, source or LensGoal.
 */
import { db } from '@/lib/db'
import { storePicture } from '@/lib/board/picture-store'
import { authorStamp, type Author } from '@/lib/board/author'
import { pushTicket } from '@/lib/work/queue'
import { parseExplicitLanes } from '@/lib/work/lanes'
import {
  FEEDBACK_PASS, feedbackBrief, feedbackSourceKey, feedbackTitle, parseFeedback, type FeedbackNote, type FeedbackPicture,
} from './note-format'

export type PostFeedbackResult =
  | {
    ok: true
    board: 'council'
    record: string
    ticket: { id: string; lane: string; state: string; created: boolean }
    picture: FeedbackPicture | null
    marks: number
    trail: number
  }
  | { ok: false; error: string }

export async function postFeedback(
  raw: Record<string, unknown>,
  who: Author,
  client: Parameters<typeof pushTicket>[0] = db,
): Promise<PostFeedbackResult> {
  const parsed = parseFeedback(raw)
  if (!parsed.ok) return parsed
  const n: FeedbackNote = parsed.note

  const lanes = parseExplicitLanes(n.lanes ?? undefined)
  if (!lanes.ok) return { ok: false, error: lanes.error }

  let picture: FeedbackPicture | null = null
  if (n.screenshot) {
    const stored = await storePicture({
      data: n.screenshot.data,
      type: n.screenshot.type,
      round: `feedback-${n.surface}`.slice(0, 60),
      maker: 'feedback-widget',
    })
    if (stored.error || !stored.picture) {
      return { ok: false, error: `the screenshot was not stored: ${stored.error ?? 'nothing came back'}` }
    }
    picture = { sha: stored.picture.sha, type: stored.picture.type, size: stored.picture.size, url: stored.picture.url }
  }

  const sourceKey = feedbackSourceKey(n)
  const postedAs = authorStamp(who, n.by)
  const pushed = await pushTicket(client, {
    sourceKey,
    title: feedbackTitle(n),
    brief: feedbackBrief(n, picture),
    basis: {
      rows: [],
      answer: n.note,
      label: 'in-game feedback note',
      steer: '',
      savedAt: n.at,
      basis: 'feedback',
      pass: FEEDBACK_PASS,
      record: sourceKey,
      note: n.note,
      surface: n.surface,
      pageUrl: n.pageUrl,
      pageTitle: n.pageTitle,
      viewport: n.viewport,
      marks: n.marks,
      inputTrail: n.inputTrail,
      screenshot: picture,
      postedAs,
      ...(n.by ? { by: n.by } : {}),
      // Explicit empty list: a feedback note is not a drawing, whatever words the note uses.
      needs: [],
    } as never,
    lanes: lanes.lanes,
    ...(lanes.explicit ? { explicitLanes: true } : {}),
  })

  return {
    ok: true,
    board: 'council',
    record: sourceKey,
    ticket: { id: pushed.ticket.id, lane: pushed.ticket.lane, state: pushed.ticket.state, created: pushed.created },
    picture,
    marks: n.marks.length,
    trail: n.inputTrail.length,
  }
}
