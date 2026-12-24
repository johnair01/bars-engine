import { after } from 'next/server'
import { db } from '@/lib/db'
import { latestDoc } from '@/lib/board/store'
import { pushTicket } from '@/lib/work/queue'
import { ticketFromChat, type ChatDoc } from '@/lib/work/ticket'
import { wakePickupAfter } from '@/lib/work/wake'
import { answerFor, type CardCtx } from './answer'
import { askModel } from './fallback'

/** The card a chat is about: its row, his answer to it, and the tickets that name it. */
export async function cardContext(about: string): Promise<CardCtx> {
  const [row, ans, tickets] = await Promise.all([
    latestDoc('council', 'rows', about).catch(() => null) as Promise<Record<string, unknown> | null>,
    latestDoc('council', 'questions', about).catch(() => null) as Promise<Record<string, unknown> | null>,
    db.workTicket.findMany({ where: { sourceKey: { contains: about } }, orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, title: true, state: true, lane: true, claimedBy: true, result: true } }).catch(() => []),
  ])
  const r = (row ?? {}) as unknown as CardCtx
  return { id: about, q: r.q, project: r.project, next: r.next, why_you: r.why_you, missing: r.missing, recommended: r.recommended,
    options: r.options, answered: ans ? { label: ans.label as string | undefined, choice: ans.choice as string | undefined, steer: ans.steer as string | undefined } : null, tickets }
}

async function say(about: string, text: string) {
  const now = new Date()
  await db.boardSave.create({ data: { board: 'council', collection: 'chat', docId: `${about}--${now.getTime().toString(36)}b`,
    recordedAt: now, record: 'board state; not recorded on main', source: 'help-desk',
    data: { about, from: 'board', text, savedAt: now.toISOString() } } })
}

/** Answer one message of his: fixed rules, then the low-cost model, then a Claude session through a ticket. Never throws. */
export async function replyToChat(docId: string, doc: Record<string, unknown>) {
  const d = doc as ChatDoc
  if (d.from !== 'wendell' || !d.about || !d.text) return
  try {
    const ctx = await cardContext(d.about)
    const rule = answerFor(d.text, ctx)
    if (rule) return await say(d.about, rule.text)
    const asked = /\bask claude|tell claude|have claude|to claude\b/i.test(d.text)
    const model = asked ? null : await askModel(d.text, ctx)
    if (model) return await say(d.about, `${model}\n\n(Answered by the help-desk model from this card only. Say "ask Claude" to hand it to a session.)`)
    const draft = ticketFromChat('council', 'chat', docId, d)
    if (draft) { await pushTicket(db, draft); wakePickupAfter(`chat on ${d.about}`) }
    await say(d.about, 'I have handed this to Claude. Its reply shows here.')
  } catch (e) { console.error('[board] chat reply failed', docId, e) }
}

export function replyToChatAfter(docId: string, doc: Record<string, unknown>) {
  const run = () => replyToChat(docId, doc)
  try { after(run) } catch { void run() }
}
