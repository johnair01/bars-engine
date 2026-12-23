import 'server-only'
import { db } from '@/lib/db'
import { latestDoc } from '@/lib/board/store'
import { applyWrite, validateSave } from '@/lib/board/save'
import { listOpen, readAnswers } from '@/lib/board/mcp-reads'
import { ticketFromSave } from '@/lib/work/from-save'
import { wakePickupAfter } from '@/lib/work/wake'
import { readyDraftsAfterSave } from '@/lib/board/ready-drafts'
import type { AnswerDoc, RowDoc } from '@/lib/work/ticket'
import { lookCardHtml } from './card-html'
import { deftPreflight } from './deft'
import { lookUrl } from './link'
import {
  BOARD_ORIGIN, LOOK_CARD_URI, answerBody, answerForm, elicitModes, inputResponses, lookView, moveFromForm, readState,
  rowIsLook, savedLine, signState, BASIC_MOVE_NAME, type Answered, type LookRow, type LookView, type MoveInput,
} from './view'

/**
 * The board MCP's look card (MCP Apps) and its asks (elicitation). Three tools:
 *   show_look   draws an open look beside the chat, with its picture and the three moves (the model calls it).
 *   answer_look saves the move he pressed on that card (only the card calls it: `_meta.ui.visibility: ["app"]`).
 *   ask_look    asks him for his answer in a form, for a client that takes elicitation and draws no app.
 * remove_live_file asks him to confirm first, when the client takes elicitation (confirmRemove).
 *
 * His answers are his to save, never a session's (src/lib/board/session-write.ts). So nothing here lets a model write
 * an answer: answer_look is hidden from the model, and ask_look saves only what his own form returns.
 */

/** A tool's whole result, as the route sends it: a plain result, or a 2026-07-28 input_required result. */
export type AppResult = Record<string, unknown>

const text = (t: string) => ({ type: 'text', text: t })
const done = (t: string, extra: Record<string, unknown> = {}): AppResult => ({ content: [text(t)], isError: false, ...extra })
const refuse = (t: string): AppResult => ({ content: [text(t)], isError: true })

/** The card's page and what the host's sandbox must let it load: the board's pictures and the card's three fonts. */
export const LOOK_CARD_META = {
  ui: {
    csp: {
      resourceDomains: [BOARD_ORIGIN, 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
      connectDomains: [],
    },
    prefersBorder: false,
  },
}

export const LOOK_RESOURCE = {
  uri: LOOK_CARD_URI,
  name: 'look-card',
  title: 'Look card',
  description: 'An open look from the Council Board as the game\'s 5:7 card: the picture, the ask, and three wax seals.',
  mimeType: 'text/html;profile=mcp-app',
  _meta: LOOK_CARD_META,
}

export function readLookResource(uri: string) {
  if (uri !== LOOK_CARD_URI) return null
  return { contents: [{ uri, mimeType: LOOK_RESOURCE.mimeType, text: lookCardHtml(), _meta: LOOK_CARD_META }] }
}

/** The most cards a hand holds: a few cards dealt, not a list to parse (Wendell, 2026-12-13 and 2026-12-19). */
export const DECK_MAX = 5

const LOOK_ID = { type: 'string', description: 'The look row\'s id, e.g. `cd-dojo-doors-look-1`. Leave it out for the newest open look.' }

export const LOOK_TOOLS = [
  {
    name: 'show_look',
    title: 'Show him a look',
    description: 'Draw one look from the Council Board beside the chat as its card: the picture, the ask, and the three '
      + 'moves (Claude Takes It, Steer, Compost). When Wendell presses a seal, the card saves his answer to the store '
      + 'itself; do not answer for him. With no id it draws the newest open look. In a client that draws no apps, the '
      + 'text names the look, its options and its picture link.',
    inputSchema: { type: 'object', properties: { id: LOOK_ID } },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: LOOK_CARD_URI }, 'ui/resourceUri': LOOK_CARD_URI },
  },
  {
    name: 'decision_queue',
    title: 'The top open decisions',
    description: 'List the top three open decisions (limit up to 10), ranked by what each unblocks, each with its ask, '
      + 'options, what it unblocks and what happens if he does not answer. Then call show_look with each id to draw '
      + 'its card in the chat. His press saves his answer as his ruling; a model never answers.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 10 } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'deal_deck',
    title: 'Deal him the deck',
    description: 'Deal the open decisions from the Council Board beside the chat as a hand of cards (up to 5, most '
      + 'stakes first): each card shows its picture, the basic move it is worked in (Wake Up, Open Up, Clean Up, Grow '
      + 'Up or Show Up), and opens to the three moves. When Wendell presses a seal, the card saves his answer itself; '
      + 'do not answer for him. In a client that draws no apps, the text lists the cards and their links.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: DECK_MAX } } },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: LOOK_CARD_URI }, 'ui/resourceUri': LOOK_CARD_URI },
  },
  {
    name: 'answer_look',
    title: 'Save the move he pressed',
    description: 'Only the look card calls this, when Wendell presses one of its seals. It saves his move on the look '
      + 'to the store, as the board does. A model never calls it: his answers are his.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        move: { type: 'string', enum: ['claude_takes_it', 'steer', 'compost'] },
        choice: { type: 'string' },
        choices: { type: 'array', items: { type: 'string' } },
        note: { type: 'string', maxLength: 2000 },
        stall: { type: 'string' },
        keep: { type: 'array', items: { type: 'string' } },
      },
      required: ['id', 'move'],
    },
    _meta: { ui: { resourceUri: LOOK_CARD_URI, visibility: ['app'] } },
  },
  {
    name: 'ask_look',
    title: 'Ask him a look in chat',
    description: 'Ask Wendell for his answer to one look through a form in the chat (elicitation), for a client that '
      + 'takes it. His form answer is saved as his. In a client that draws apps, show_look is better: it shows the '
      + 'picture. With no id it asks the newest open look.',
    inputSchema: { type: 'object', properties: { id: LOOK_ID } },
  },
]

/** The look to draw: the id named, or the newest open question row that is a look. */
async function findLook(rawId: unknown): Promise<{ id: string; row: LookRow } | { error: string }> {
  const id = typeof rawId === 'string' ? rawId.trim() : ''
  if (id) {
    const row = await latestDoc('council', 'rows', id) as LookRow | null
    if (!row) return { error: `${id}: no row by that id on the Council Board` }
    // A decision without a picture draws as a card too (decision_queue names such rows); only a non-question row is refused.
    if (!rowIsLook(id, row) && row.kind !== 'questions') return { error: `${id} is a board row but not a question or a look. read_rows shows it.` }
    return { id, row }
  }
  const open = await listOpen(50)
  for (const q of open.questions) {
    const row = await latestDoc('council', 'rows', q.id) as LookRow | null
    if (rowIsLook(q.id, row)) return { id: q.id, row: row as LookRow }
  }
  return { error: 'No look is open on the Council Board right now.' }
}

async function answeredOf(id: string): Promise<Answered | null> {
  const [a] = await readAnswers([id])
  return a?.state === 'answered' ? { choice: a.choice, label: a.label, steer: a.steer, savedAt: a.savedAt } : null
}

/** The look as a view, by id (the look's own page reads it). */
export const lookViewById = (id: string) => viewOf(id)

async function viewOf(rawId: unknown): Promise<LookView | { error: string }> {
  const found = await findLook(rawId)
  if ('error' in found) return found
  return lookView(found.id, found.row, await answeredOf(found.id))
}

/** The look as words, for the model and for a client that draws no app. */
function lookText(v: LookView): string {
  const ways = v.options.map((o) => `${o.v}. ${o.label}${o.recommended ? ' (recommended)' : ''}`).join('\n')
  const state = v.answered
    ? `\n\nAlready answered${v.answered.savedAt ? ` at ${v.answered.savedAt}` : ''}: ${v.answered.label || v.answered.choice || 'a note'}`
      + (v.answered.steer ? `, with the note "${v.answered.steer}"` : '') + '.'
    : '\n\nThe card is drawn beside the chat. Wait for his press; the card saves it.'
  return `${v.title || v.id} (${v.id}, ${v.deck}, held by the ${v.faceName})\n\n${v.ask}\n\n${ways}`
    + `\n\nAnswer it here (opens on this look): ${lookUrl(v.id)}` + (v.still ? `\nPicture: ${v.still}` : '') + (v.href ? `\nOpen it: ${v.href}` : '') + state
}

/** Save his answer as the board's POST /api/board/saves does: one document, then the ticket, the wake and the drafts. */
async function saveAnswer(view: LookView, body: Record<string, unknown>): Promise<AppResult> {
  if (await latestDoc('council', 'questions', view.id))
    return refuse(`${view.id} is already answered, so this move was not saved. The board keeps his first answer.`)
  const v = validateSave({ board: 'council', collection: 'questions', docId: view.id, mode: 'set', data: body })
  if (!v.ok) return refuse(`${view.id}: the store refused the answer (${v.errors.join('; ')})`)
  const doc = applyWrite(null, v.save)
  const saved = await db.boardSave.create({
    data: { board: 'council', collection: 'questions', docId: view.id, recordedAt: new Date(),
            record: 'board state; not recorded on main', data: doc as object },
    select: { receivedAt: true },
  })
  const work = await ticketFromSave(db, 'council', 'questions', view.id, doc)
  if (work?.created && work.lane === 'claude' && work.state !== 'held') wakePickupAfter(`answer to ${view.id}`)
  const row = await latestDoc('council', 'rows', view.id) as RowDoc | null
  readyDraftsAfterSave('council', 'questions', view.id, doc as AnswerDoc, row)
  const line = savedLine(view, doc)
  return done(line, { structuredContent: { saved: true, id: view.id, line, receivedAt: saved.receivedAt, work: work ?? null } })
}

export async function showLook(args: Record<string, unknown>): Promise<AppResult> {
  const found = await findLook(args.id)
  if ('error' in found) return refuse(found.error)
  // 4-gate DeftOption pre-flight: a rubber-stamp card or prose-only card never reaches his eyes.
  const pre = deftPreflight(found.id, found.row)
  if (!pre.ok) {
    return {
      content: [text(`LOOK BOUNCED to lane ${pre.lane}. ${pre.delta_note}`)], isError: true,
      structuredContent: { bounced: true, id: found.id, lane: pre.lane, delta_note: pre.delta_note,
        failedGates: pre.failures.map((f) => f.gate), gates: pre.gates },
    }
  }
  const v = lookView(found.id, found.row, await answeredOf(found.id))
  return done(lookText(v), { structuredContent: { ...v, link: lookUrl(v.id) }, _meta: { ui: { resourceUri: LOOK_CARD_URI } } })
}

const QUEUE_SIZE = 3

/** One decision as the queue lists it: what it is, what it unblocks, what silence does. Pure, for the tests. */
export function queueLine(rank: number, v: LookView, r: { stakes?: { tickets: number; looks: number; rows: number; other: number; total: number }; defaultOnTimeout?: string; defaultWhy?: string }): string {
  const st = r.stakes
  const unblocks = st && st.total
    ? `Unblocks ${[st.tickets && `${st.tickets} ticket(s)`, st.looks && `${st.looks} look(s)`, st.rows && `${st.rows} row(s)`, st.other && `${st.other} other`].filter(Boolean).join(', ')}.`
    : 'Nothing is known to wait on it.'
  const ways = v.options.map((o) => `${o.v}. ${o.label}${o.recommended ? ' (recommended)' : ''}`).join(' / ')
  return `${rank}. ${v.title || v.id} (${v.id})\n   ${v.ask}\n   ${ways}\n   ${unblocks}\n   If he does not answer: ${r.defaultOnTimeout ?? 'hold'}. ${r.defaultWhy ?? ''}`
}

/**
 * decision_queue: the top open decisions, ranked by what they unblock (stakes), as the words for the model and
 * structured data naming each id. The model then calls show_look with each id to draw its card; he presses a move and
 * the card saves it as his answer, the same questions document the board writes. Nothing here writes an answer.
 */
type Picked = { view: LookView; r: { id: string; stakes?: unknown; defaultOnTimeout?: string; defaultWhy?: string } }
export type BouncedDecision = { id: string; lane: string; delta_note: string; failedGates: string[] }

/**
 * The open decisions with options, most stakes first, as listOpen ranks them; answered ones are skipped. Every
 * candidate runs the 4-gate DeftOption pre-flight first: a failing card is bounced to its lane, never returned.
 */
async function openDecisions(n: number): Promise<{ picked: Picked[]; bounced: BouncedDecision[] }> {
  const open = await listOpen(50)
  const picked: Picked[] = []
  const bounced: BouncedDecision[] = []
  for (const q of open.questions) {
    if (picked.length >= n) break
    const row = await latestDoc('council', 'rows', q.id) as LookRow | null
    if (!row || row.kind !== 'questions') continue
    const answered = await answeredOf(q.id)
    if (answered) continue
    const pre = deftPreflight(q.id, row)
    if (!pre.ok) {
      bounced.push({ id: q.id, lane: pre.lane, delta_note: pre.delta_note, failedGates: pre.failures.map((f) => f.gate) })
      continue
    }
    const view = lookView(q.id, row, null)
    if (!view.options.length) continue
    picked.push({ view, r: q as Picked['r'] })
  }
  return { picked, bounced }
}

/**
 * decision_queue: the top open decisions, ranked by what they unblock (stakes), as the words for the model and
 * structured data naming each id. The model then calls show_look with each id to draw its card; he presses a move and
 * the card saves it as his answer, the same questions document the board writes. Nothing here writes an answer.
 */
export async function decisionQueue(args: Record<string, unknown>): Promise<AppResult> {
  const n = Math.min(Math.max(Number(args.limit) || QUEUE_SIZE, 1), 10)
  const { picked, bounced } = await openDecisions(n)
  if (!picked.length && !bounced.length) {
    return done('No decision is open on the Council Board right now.', { structuredContent: { decisions: [], bounced: [] } })
  }
  const bounceText = bounced.map((b) => b.delta_note).join('\n')
  if (!picked.length) {
    return done(`No deft card is ready to render. Cards bounced back to their lanes:\n${bounceText}`,
      { structuredContent: { decisions: [], bounced } })
  }
  const text = picked.map((p, i) => queueLine(i + 1, p.view, p.r as never)).join('\n\n')
    + (bounceText ? `\n\nBounced back to their lanes:\n${bounceText}` : '')
    + `\n\nDeal them as a hand with deal_deck, or draw one with show_look (its id). His press saves his answer; never answer for him.`
  return done(text, { structuredContent: { decisions: picked.map((p) => ({
    id: p.view.id, title: p.view.title, ask: p.view.ask, recommended: p.view.recommended, basicMove: p.view.basicMove,
    options: p.view.options.map((o) => o.v), stakes: p.r.stakes, defaultOnTimeout: p.r.defaultOnTimeout, link: lookUrl(p.view.id),
  })), bounced } })
}

/** The hand as words, for the model and for a client that draws no app. Pure, for the tests. */
export function deckText(cards: LookView[]): string {
  return cards.map((v, i) => `${i + 1}. ${BASIC_MOVE_NAME[v.basicMove]}: ${v.title || v.ask} (${v.id})\n   ${lookUrl(v.id)}`).join('\n')
    + '\n\nThe hand is drawn beside the chat. Wait for his press; each card saves its own answer.'
}

/** deal_deck: up to DECK_MAX open decisions as one hand of cards. Nothing here writes an answer. */
export async function dealDeck(args: Record<string, unknown>): Promise<AppResult> {
  const n = Math.min(Math.max(Number(args.limit) || DECK_MAX, 1), DECK_MAX)
  const { picked } = await openDecisions(n)
  if (!picked.length)
    return done('No decision is open on the Council Board right now. The hand is empty.', { structuredContent: { deck: [] }, _meta: { ui: { resourceUri: LOOK_CARD_URI } } })
  const deck = picked.map((p) => ({ ...p.view, link: lookUrl(p.view.id) }))
  return done(deckText(deck), { structuredContent: { deck }, _meta: { ui: { resourceUri: LOOK_CARD_URI } } })
}

export async function answerLook(args: Record<string, unknown>): Promise<AppResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return refuse('answer_look needs the id of the look the card shows')
  const v = await viewOf(id)
  if ('error' in v) return refuse(v.error)
  const made = answerBody(v, args as MoveInput, 'claude-look-card')
  if ('error' in made) return refuse(made.error)
  return saveAnswer(v, made.body)
}

/**
 * ask_look over the 2026-07-28 multi round-trip shape. The first call answers `input_required` with his form; the
 * client asks him and calls again with `inputResponses` and the `requestState` it was given, and that call saves.
 * A client that takes only URL mode gets the board's link; one that takes neither gets the look as words.
 */
export async function askLook(args: Record<string, unknown>, params: Record<string, unknown>, secret: string): Promise<AppResult> {
  const replies = inputResponses(params)
  if (Object.keys(replies).length || params.requestState !== undefined) {
    const state = readState(params.requestState, secret)
    if (!state || state.t !== 'ask_look' || typeof state.id !== 'string')
      return refuse('ask_look: that answer came back without a valid request state (or after 30 minutes). Ask again.')
    const v = await viewOf(state.id)
    if ('error' in v) return refuse(v.error)
    const open = replies.open
    if (open) {
      const now = await answeredOf(v.id)
      return done(now ? `He answered on the board: ${now.label || now.choice || 'a note'}.`
        : `${v.id} is still open; he did not answer it on the board.`)
    }
    const reply = replies.answer
    if (!reply || reply.action !== 'accept' || !reply.content)
      return done(`He put ${v.id} down without answering. Nothing was saved, and the look stays open on the board.`)
    const move = moveFromForm(v, reply.content)
    if (move.move === 'compost' && !move.stall) {
      return {
        resultType: 'input_required',
        inputRequests: { answer: answerForm(v) },
        requestState: signState({ t: 'ask_look', id: v.id }, secret),
      }
    }
    const made = answerBody(v, move, 'claude-ask-form')
    if ('error' in made) return refuse(made.error)
    return saveAnswer(v, made.body)
  }
  const v = await viewOf(args.id)
  if ('error' in v) return refuse(v.error)
  if (v.answered) return done(lookText(v))
  const modes = elicitModes(params)
  const requestState = signState({ t: 'ask_look', id: v.id }, secret)
  if (modes.form) return { resultType: 'input_required', inputRequests: { answer: answerForm(v) }, requestState }
  if (modes.url) {
    return {
      resultType: 'input_required',
      inputRequests: { open: { method: 'elicitation/create', params: {
        mode: 'url', message: `Answer "${v.title || v.ask}" on the Council Board.`, url: lookUrl(v.id),
      } } },
      requestState,
    }
  }
  return done(lookText(v).replace('The card is drawn beside the chat. Wait for his press; the card saves it.',
    'This client cannot ask him in a form. Call show_look where apps draw, or he answers on the board.'))
}

/**
 * The confirm step before remove_live_file. Null means go ahead: the client confirmed, or it takes no elicitation (the
 * box agents and older clients keep working as before, and revert_live_file still brings a file back).
 */
export function confirmRemove(args: Record<string, unknown>, params: Record<string, unknown>, secret: string): AppResult | null {
  const path = typeof args.path === 'string' ? args.path.trim() : ''
  const replies = inputResponses(params)
  if (Object.keys(replies).length || params.requestState !== undefined) {
    const state = readState(params.requestState, secret)
    if (!state || state.t !== 'remove_live_file' || state.path !== path)
      return refuse('remove_live_file: that confirm came back without a valid request state for this path. Nothing was removed.')
    const r = replies.confirm
    if (r?.action === 'accept' && r.content?.remove === true) return null
    return done(`Not removed: ${path} stays live.`)
  }
  if (!path || !elicitModes(params).form) return null
  return {
    resultType: 'input_required',
    inputRequests: { confirm: { method: 'elicitation/create', params: {
      mode: 'form',
      message: `Remove ${path} from the live site? Players lose it at once. revert_live_file can bring it back.`,
      requestedSchema: { type: 'object', properties: { remove: { type: 'boolean', title: 'Yes, remove it' } }, required: ['remove'] },
    } } },
    requestState: signState({ t: 'remove_live_file', path }, secret),
  }
}
