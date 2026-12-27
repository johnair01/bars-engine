/**
 * The board's customer service (board-chat-wrapper, Wendell 2026-12-13 on board-chat-shape-q-1: "We need a customer
 * service store deterministic chatbot... leverage other API options that are low cost. Deepseek would be good for
 * this... yes we need customer service for our ticketing systems").
 *
 * Deterministic first: his words are matched by fixed rules, in a fixed order, and the answer is composed from the
 * card's own fields and the tickets that name it. The same question on the same card gives the same answer, with no
 * model call and no cost. Only a question no rule matches goes on: to a low-cost model with the card's context
 * (fallback.ts) when a key is set, else to a Claude session through a ticket.
 */
export interface CardCtx {
  id: string
  q?: string
  project?: string
  next?: string
  why_you?: string
  missing?: string
  recommended?: string
  options?: { v?: string; label?: string; c?: string }[]
  /** His saved answer to the card, if any. */
  answered?: { label?: string; choice?: string; steer?: string } | null
  tickets: { id: string; title: string; state: string; lane: string; claimedBy?: string | null; result?: string | null }[]
}

export interface Answer { intent: string; text: string }

const has = (s: string, ...words: RegExp[]) => words.some(w => w.test(s))
const clip = (s: string, n = 220) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const STATE: Record<string, string> = { ready: 'waiting for a worker to pick it up', claimed: 'being worked now', done: 'done',
  failed: 'failed', held: 'held, resting until someone lifts the hold' }

/** Words that hand the question to a session on purpose; the caller makes a ticket for these. */
export const ASKS_CLAUDE = /\b(ask claude|tell claude|have claude|hand (it|this) to claude|send (it|this) to claude)\b/i

function ticketLine(c: CardCtx): string {
  if (!c.tickets.length) return 'No ticket exists for this card yet, so no worker holds it.'
  return c.tickets.slice(0, 3).map(t => `Ticket "${clip(t.title, 80)}" (${t.id}) is ${STATE[t.state] ?? t.state} in the ${t.lane} lane`
    + (t.claimedBy ? `, held by ${t.claimedBy}` : '') + (t.result ? `. Last result: ${clip(t.result, 160)}` : '') + '.').join(' ')
}

/** The rules, in order. The first that matches answers. */
export function answerFor(text: string, c: CardCtx): Answer | null {
  const s = text.toLowerCase()
  if (ASKS_CLAUDE.test(s)) return null
  if (has(s, /\bticket\b/, /\bstatus\b/, /\bprogress\b/, /\bstuck\b/, /\bwaiting\b/, /\bwho (has|is)\b/, /\blane\b/, /\bclaimed\b/, /\bwhere (is|are)\b/, /\bis (it|this) done\b/))
    return { intent: 'status', text: ticketLine(c) }
  if (has(s, /\bwhy\b/, /\bon my board\b/, /\bneed me\b/, /\bneeds me\b/, /\bwhat is this\b/, /\bexplain\b/))
    return { intent: 'why', text: [c.why_you ? `Why it is on your board: ${c.why_you}` : '', c.missing ? `What only you can give: ${c.missing}.` : ''].filter(Boolean).join(' ') || 'This card carries no stated reason. Say "ask Claude" and a session will find out.' }
  if (has(s, /\brecommend/, /\bsuggest/, /\bwhich (one|should)\b/, /\bbest\b/)) {
    const o = (c.options ?? []).find(x => x.v === c.recommended)
    return { intent: 'recommend', text: o ? `The recommendation is ${o.v}, "${o.label}": ${o.c ?? ''}`.trim() : 'This card makes no recommendation.' }
  }
  if (has(s, /\boptions?\b/, /\bchoices?\b/, /\bdifference\b/, /\bwhat does [a-d]\b/))
    return { intent: 'options', text: (c.options ?? []).length ? c.options!.map(o => `${o.v}, ${o.label}: ${o.c ?? ''}`.trim()).join('\n') : 'This card has no options; it takes a steer in words.' }
  if (has(s, /\bnext\b/, /\bwhat (do|should) i do\b/, /\bwhat now\b/, /\bwhat happens\b/))
    return { intent: 'next', text: c.next ? `Next step: ${c.next}.` : 'This card names no next step.' }
  if (has(s, /\bhow do i\b/, /\bmove\b/, /\bhold\b/, /\bcompost\b/, /\bsteer\b/, /\bdismiss\b/))
    return { intent: 'moves', text: 'A card takes three moves: Claude Takes It, Steer (a note in words, no option needed), and Compost (drop it with your reason). Hold rests it until you lift the hold.' }
  if (has(s, /\banswered\b/, /\bwhat did i (pick|choose|say)\b/))
    return { intent: 'answered', text: c.answered ? `You answered "${c.answered.label ?? c.answered.choice ?? 'a steer'}"${c.answered.steer ? `, noting: ${clip(c.answered.steer)}` : ''}.` : 'You have not answered this card.' }
  return null
}
