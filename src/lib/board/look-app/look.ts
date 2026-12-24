import 'server-only'
import { db } from '@/lib/db'
import { latestDoc } from '@/lib/board/store'
import { applyWrite, validateSave } from '@/lib/board/save'
import { listOpen, readAnswers } from '@/lib/board/mcp-reads'
import { ticketFromSave } from '@/lib/work/from-save'
import { wakePickupAfter } from '@/lib/work/wake'
import { readyDraftsAfterSave } from '@/lib/board/ready-drafts'
import { writeRowEdges } from '@/lib/board/edges-db'
import type { AnswerDoc, RowDoc } from '@/lib/work/ticket'
import { lookCardHtml } from './card-html'
import { lookUrl } from './link'
import { authorStamp, type Author } from '@/lib/board/author'
import {
  PRESS_META, QUOTE_MAX, chatRuling, isOwnerSignIn, ownerRefusal, pressHolds, pressSeals, type Signer,
} from './owner-ruling'
import {
  BOARD_ORIGIN, LOOK_CARD_URI, answerBody, answerForm, elicitModes, foldedSupersedes, foldBody, inputResponses, lookView,
  moveFromForm, readState, rowIsLook, savedLine, signState, BASIC_MOVE_NAME, MOVES, type Answered, type FoldCandidate,
  type LookRow, type LookView, type MoveInput,
} from './view'

/**
 * The board MCP's look card (MCP Apps) and its asks (elicitation). Three tools:
 *   show_look   draws an open look beside the chat, with its picture and the three moves (the model calls it).
 *   answer_look saves the move he pressed on that card, or a ruling he gave in chat (owner-ruling.ts).
 *   ask_look    asks him for his answer in a form, for a client that takes elicitation and draws no app.
 * remove_live_file asks him to confirm first, when the client takes elicitation (confirmRemove).
 *
 * His answers are his (src/lib/board/session-write.ts). answer_look saves one only under his own sign-in, from a press
 * on the card or with his quoted words after the card was shown; ask_look saves only what his own form returns.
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
  description: 'An open look from the Council Board as the game\'s 5:7 card: the picture, the ask, and the buttons for its kind.',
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
    description: 'Draw one look from the Council Board beside the chat as its card, with the buttons for its kind. '
      + 'His press saves his answer. If he rules in chat instead and tells you to save it, call answer_look with his exact '
      + 'words. With no id it draws the newest open look. A client that draws no apps gets the look as text.',
    inputSchema: { type: 'object', properties: { id: LOOK_ID } },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: LOOK_CARD_URI }, 'ui/resourceUri': LOOK_CARD_URI },
  },
  {
    name: 'decision_queue',
    title: 'The top open decisions',
    description: 'List the top three open decisions (limit up to 10), ranked by what each unblocks, with the ask, the '
      + 'options and what happens if he does not answer. Then call show_look with an id to draw its card. His press '
      + 'saves his ruling; never answer from your own judgment.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 10 } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'deal_deck',
    title: 'Deal him the deck',
    description: 'Deal the open decisions from the Council Board beside the chat as a hand of cards (up to 5, most '
      + 'stakes first): each names the basic move it is worked in and opens to the buttons for its kind. His press saves '
      + 'his answer; never answer from your own judgment. A client that draws no apps gets the cards and links as text.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: DECK_MAX } } },
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: LOOK_CARD_URI }, 'ui/resourceUri': LOOK_CARD_URI },
  },
  {
    name: 'answer_look',
    title: 'Save his move on a look',
    description: 'Save Wendell\'s move on a look. The card calls this on a seal press. You may '
      + 'call it when he rules in this chat: show the card with show_look first, then send `artifactShown: true`, '
      + '`quotedAuthority` (his exact words) and `via: chat:<client>`. Never call it from a recommendation, your own '
      + 'judgment or an earlier chat. Only his sign-in saves: an agent token or another player is refused, as is a '
      + 'call without his words or the card. An answered look is refused.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        play: { type: 'object',
          description: 'A card move with its typed choices, checked against schemas/moves/card-play.schema.json. The card sends it.' },
        move: { type: 'string', enum: MOVES, description: 'A chat ruling with no card move.' },
        choice: { type: 'string' },
        choices: { type: 'array', items: { type: 'string' } },
        note: { type: 'string', maxLength: 2000 },
        stall: { type: 'string' },
        keep: { type: 'array', items: { type: 'string' } },
        via: { type: 'string', maxLength: 200, description: 'A chat ruling: chat:<client>.' },
        artifactShown: { type: 'boolean', description: 'A chat ruling: true after show_look drew this look here.' },
        quotedAuthority: { type: 'string', maxLength: QUOTE_MAX, description: 'A chat ruling: his exact words.' },
        press: { type: 'string', description: 'The card\'s own press seal. The card sends it; leave it out in a chat ruling.' },
      },
      required: ['id'],
    },
    _meta: { ui: { resourceUri: LOOK_CARD_URI, visibility: ['model', 'app'] } },
  },
  {
    name: 'fold_look',
    title: 'Fold a look into another',
    description: 'Only the look card calls this: the board owner folds a duplicate look into the canonical one; '
      + 'the extra gets a compost answer.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, into: { type: 'string' } },
      required: ['id', 'into'],
    },
    _meta: { ui: { resourceUri: LOOK_CARD_URI, visibility: ['app'] } },
  },
  {
    name: 'ask_look',
    title: 'Ask him a look in chat',
    description: 'Ask Wendell for his answer to one look through a form in the chat (elicitation), for a client that '
      + 'takes it. His form answer is saved as his. Where apps draw, show_look is better: it shows the picture. '
      + 'With no id it asks the newest open look.',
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
  return a?.state === 'answered' ? { choice: a.choice, label: a.label, steer: a.steer, savedAt: a.savedAt, deferred: a.deferred } : null
}

/** The other open looks this one can fold into: the canonical cards that survive. Empty when none can be read. */
async function foldCandidatesFor(id: string): Promise<FoldCandidate[]> {
  try {
    const open = await listOpen(50)
    const out: FoldCandidate[] = []
    for (const q of open.questions) {
      if (q.id === id || out.length >= 20) continue
      const row = await latestDoc('council', 'rows', q.id) as LookRow | null
      if (!rowIsLook(q.id, row)) continue
      const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
      out.push({ id: q.id, title: s(row?.lookTitle) || s(row?.title) || s(row?.q) || q.id, ask: s(row?.q) })
    }
    return out
  } catch { return [] }
}

/** The look as a view, by id (the look's own page reads it). */
export const lookViewById = (id: string) => viewOf(id)

async function viewOf(rawId: unknown): Promise<LookView | { error: string }> {
  const found = await findLook(rawId)
  if ('error' in found) return found
  const [answered, campaigns, foldInto] = await Promise.all([answeredOf(found.id), liveCampaigns(), foldCandidatesFor(found.id)])
  return lookView(found.id, found.row, answered, campaigns, foldInto)
}

/** The campaigns a card can be sent to. A card still draws when they cannot be read. */
async function liveCampaigns(): Promise<string[]> {
  try {
    const live = await db.campaign.findMany({ where: { status: 'LIVE' }, select: { name: true }, orderBy: { updatedAt: 'desc' }, take: 12 })
    return live.map((c) => c.name)
  } catch { return [] }
}

/**
 * The phone page posts the typed play alone. This checks it against the card and answers the document to save, so both
 * pages save through one check. Null when the save is not a card move (the board page's own answers).
 */
export async function playedAnswer(save: unknown): Promise<{ data: Record<string, unknown> } | { error: string } | null> {
  const o = (save && typeof save === 'object' ? save : {}) as Record<string, unknown>
  const data = (o.data && typeof o.data === 'object' ? o.data : {}) as Record<string, unknown>
  if (o.board !== 'council' || o.collection !== 'questions' || (data.play === undefined && data.cardMove === undefined)) return null
  if (typeof o.docId !== 'string' || !o.docId.trim()) return { error: 'the save names no card' }
  const v = await viewOf(o.docId)
  if ('error' in v) return v
  const made = answerBody(v, { play: data.play ?? null }, 'board-look-link')
  return 'error' in made ? made : { data: made.body }
}

/**
 * Fold a duplicate look into a canonical look and compost the extra: the canonical row names the extra in `supersedes`
 * and the extra gets a compost answer, so both leave decision_queue and the open deck and survive a reload. Called by
 * the look page's Fold button and the look card's hidden fold_look tool; the page checks the board owner first.
 */
export interface FoldOutcome { ok?: true; line?: string; error?: string; status?: number }
export async function foldLookInto(duplicateId: string, canonicalId: string): Promise<FoldOutcome> {
  const dup = duplicateId.trim(), canonId = canonicalId.trim()
  if (!dup || !canonId) return { error: 'Fold needs both the extra look and the look to fold it into.', status: 400 }
  if (dup === canonId) return { error: 'A look cannot fold into itself.', status: 400 }
  const [dupRow, canonRow, dupAnswer, canonAnswer] = await Promise.all([
    latestDoc('council', 'rows', dup) as Promise<LookRow | null>,
    latestDoc('council', 'rows', canonId) as Promise<LookRow | null>,
    latestDoc('council', 'questions', dup),
    latestDoc('council', 'questions', canonId),
  ])
  if (!rowIsLook(dup, dupRow)) return { error: `${dup}: no look by that id on the Council Board.`, status: 404 }
  if (!rowIsLook(canonId, canonRow)) return { error: `${canonId}: no look by that id on the Council Board.`, status: 404 }
  if (dupAnswer) return { error: `${dup} is already answered, so it cannot be folded.`, status: 409 }
  if (canonAnswer) return { error: `${canonId} is already answered; choose a look that is still open.`, status: 409 }
  const supersedes = foldedSupersedes(canonRow!, dup)
  const nextCanon = { ...canonRow!, supersedes }
  await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: canonId, recordedAt: null, record: null,
    data: nextCanon as object } })
  const nextDup = { ...dupRow!, foldedInto: canonId }
  await db.boardSave.create({ data: { board: 'council', collection: 'rows', docId: dup, recordedAt: null, record: null,
    data: nextDup as object } })
  await db.boardSave.create({ data: { board: 'council', collection: 'questions', docId: dup, recordedAt: new Date(),
    record: 'board state; not recorded on main', data: foldBody(canonId) as object } })
  await writeRowEdges(db, canonId, nextCanon, 'board-look-fold').catch(() => null)
  return { ok: true, line: `Folded ${dup} into ${canonId} and composted the extra look.` }
}

/** fold_look: called only by the look card. */
export async function foldLook(args: Record<string, unknown>): Promise<AppResult> {
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  const into = typeof args.into === 'string' ? args.into.trim() : ''
  if (!id || !into) return refuse('fold_look needs the extra look id and the canonical look id as into')
  const r = await foldLookInto(id, into)
  if (r.error) return refuse(r.error)
  return done(r.line ?? `Folded ${id} into ${into}.`, { structuredContent: { folded: id, into, line: r.line } })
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
async function saveAnswer(view: LookView, body: Record<string, unknown>, source?: string): Promise<AppResult> {
  const before = await latestDoc('council', 'questions', view.id) as (AnswerDoc & { deferred?: boolean }) | null
  if (before && !(before.deferred && !before.choice && !before.steer)) // a parked card still takes its answer
    return refuse(`${view.id} is already answered, so this move was not saved. The board keeps his first answer.`)
  const v = validateSave({ board: 'council', collection: 'questions', docId: view.id, mode: 'set', data: body })
  if (!v.ok) return refuse(`${view.id}: the store refused the answer (${v.errors.join('; ')})`)
  const doc = applyWrite(null, v.save)
  const saved = await db.boardSave.create({
    data: { board: 'council', collection: 'questions', docId: view.id, recordedAt: new Date(),
            record: 'board state; not recorded on main', data: doc as object, ...(source ? { source } : {}) },
    select: { receivedAt: true },
  })
  const work = await ticketFromSave(db, 'council', 'questions', view.id, doc)
  if (work?.created && work.lane === 'claude' && work.state !== 'held') wakePickupAfter(`answer to ${view.id}`)
  const row = await latestDoc('council', 'rows', view.id) as RowDoc | null
  readyDraftsAfterSave('council', 'questions', view.id, doc as AnswerDoc, row)
  const line = savedLine(view, doc)
  return done(line, { structuredContent: { saved: true, id: view.id, line, receivedAt: saved.receivedAt, work: work ?? null } })
}

/** The card's `_meta`: the page it draws on, and for his own sign-in the press seals the model does not see. */
function cardMeta(ids: string[], who: Signer, secret: string) {
  const seals = pressSeals(ids, who, secret)
  return { ui: { resourceUri: LOOK_CARD_URI }, ...(Object.keys(seals).length ? { [PRESS_META]: seals } : {}) }
}

export async function showLook(args: Record<string, unknown>, who: Signer, secret: string): Promise<AppResult> {
  const v = await viewOf(args.id)
  if ('error' in v) return refuse(v.error)
  return done(lookText(v), { structuredContent: { ...v, link: lookUrl(v.id) }, _meta: cardMeta([v.id], who, secret) })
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

/** The open decisions with options, most stakes first, as listOpen ranks them; answered ones are skipped. */
async function openDecisions(n: number): Promise<Picked[]> {
  const open = await listOpen(50)
  const picked: Picked[] = []
  for (const q of open.questions) {
    if (picked.length >= n) break
    const row = await latestDoc('council', 'rows', q.id) as LookRow | null
    if (!row || row.kind !== 'questions') continue
    const view = lookView(q.id, row, await answeredOf(q.id))
    if (view.answered || view.parked || !view.options.length) continue
    picked.push({ view, r: q as Picked['r'] })
  }
  return picked
}

/**
 * decision_queue: the top open decisions, ranked by what they unblock (stakes), as the words for the model and
 * structured data naming each id. The model then calls show_look with each id to draw its card; he presses a move and
 * the card saves it as his answer, the same questions document the board writes. Nothing here writes an answer.
 */
export async function decisionQueue(args: Record<string, unknown>): Promise<AppResult> {
  const n = Math.min(Math.max(Number(args.limit) || QUEUE_SIZE, 1), 10)
  const picked = await openDecisions(n)
  if (!picked.length) return done('No decision is open on the Council Board right now.', { structuredContent: { decisions: [] } })
  const text = picked.map((p, i) => queueLine(i + 1, p.view, p.r as never)).join('\n\n')
    + `\n\nDeal them as a hand with deal_deck, or draw one with show_look (its id). His press saves his answer; never answer from your own judgment.`
  return done(text, { structuredContent: { decisions: picked.map((p) => ({
    id: p.view.id, title: p.view.title, ask: p.view.ask, recommended: p.view.recommended, basicMove: p.view.basicMove,
    options: p.view.options.map((o) => o.v), stakes: p.r.stakes, defaultOnTimeout: p.r.defaultOnTimeout, link: lookUrl(p.view.id),
  })) } })
}

/** The hand as words, for the model and for a client that draws no app. Pure, for the tests. */
export function deckText(cards: LookView[]): string {
  return cards.map((v, i) => `${i + 1}. ${BASIC_MOVE_NAME[v.basicMove]}: ${v.title || v.ask} (${v.id})\n   ${lookUrl(v.id)}`).join('\n')
    + '\n\nThe hand is drawn beside the chat. Wait for his press; each card saves its own answer.'
}

/** deal_deck: up to DECK_MAX open decisions as one hand of cards. Nothing here writes an answer. */
export async function dealDeck(args: Record<string, unknown>, who: Signer, secret: string): Promise<AppResult> {
  const n = Math.min(Math.max(Number(args.limit) || DECK_MAX, 1), DECK_MAX)
  const picked = await openDecisions(n)
  if (!picked.length)
    return done('No decision is open on the Council Board right now. The hand is empty.', { structuredContent: { deck: [] }, _meta: { ui: { resourceUri: LOOK_CARD_URI } } })
  const deck = picked.map((p) => ({ ...p.view, link: lookUrl(p.view.id) }))
  return done(deckText(deck), { structuredContent: { deck }, _meta: cardMeta(deck.map((v) => v.id), who, secret) })
}

export async function answerLook(args: Record<string, unknown>, who: Signer & Author, secret: string): Promise<AppResult> {
  if (!isOwnerSignIn(who)) return refuse(ownerRefusal('answer_look', who))
  const id = typeof args.id === 'string' ? args.id.trim() : ''
  if (!id) return refuse('answer_look needs the id of the look the card shows')
  const pressed = args.press !== undefined
  if (pressed && !pressHolds(args.press, id, who, secret))
    return refuse(`${id}: this card is too old to save a press. Ask Claude to show the card again, or tap it on the board.`)
  const ruling = pressed ? null : chatRuling(args, who)
  if (ruling && 'error' in ruling) return refuse(`answer_look: ${ruling.error}`)
  if (pressed && args.play === undefined)
    return refuse(`${id}: this card is too old to save a press. Ask Claude to show the card again.`)
  const v = await viewOf(id)
  if ('error' in v) return refuse(v.error)
  const made = answerBody(v, args as MoveInput, ruling?.via ?? 'claude-look-card')
  if ('error' in made) return refuse(made.error)
  if (!ruling) return saveAnswer(v, made.body)
  return saveAnswer(v, { ...made.body, quotedAuthority: ruling.quotedAuthority, artifactShown: true }, authorStamp(who))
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
