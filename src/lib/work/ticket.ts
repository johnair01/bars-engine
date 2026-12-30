import { createHash } from 'crypto'
import { cardMove, cleanCampaign } from '@/lib/board/look-app/card-moves'
import { cleanLanes, DEFAULT_LANES, isLane, type Lane } from './lanes'
import { cleanContract, type TicketContract } from './contract'

/** The brief an answer runs: text, a list of steps, or a mapping keyed by answer. A mapping used to be stringified, so
 * a lane read `[object Object]` where its brief goes (council position bf-card-brief-lands-object-object, 2026-11-16). */
type ThenValue = string | string[] | Record<string, string | string[]>

/** A board row as sessions post it (rows collection): a question with options; any option, or the row, may carry
 * `then` (the brief a worker runs on that answer) and the row may carry `lanes`. */
export interface RowDoc {
  q?: string
  options?: { v?: string; label?: string; c?: string; then?: ThenValue; contract?: TicketContract; nowork?: boolean }[]
  then?: ThenValue
  /** A look the poster drew for his eye: a plain yes on it asks for no build (answer-ticket rule R14). */
  look?: boolean
  /** The LensGoal id the row serves; the ticket it makes carries it. */
  goal?: string
  /** What the ticket an answer makes tells a lane: repo, files, done, goal (src/lib/work/contract.ts). An option's own
   * contract wins over the row's. */
  contract?: TicketContract
  lanes?: string[]
  /** The ticket that carries out whatever he answers (carrier.ts): his answer wakes it and files no other. */
  carrier?: string
  /** The tickets that wait on this question. Filled in by waiters.ts when it is read, never taken from what was posted. */
  waiters?: Waiter[]
  /** The Council Board card riding on the row (Board v2); only its hold and face matter to a ticket. */
  card?: { project?: string; wildcard?: { branch?: string } | null; hold?: { text?: string; at?: string } | null; front?: { next_step?: string } } | null
}

/** A ticket that waits on a question, or already carries an answer to it. */
export interface Waiter { id: string; open: boolean; keys: string[] }

/** His saved answer to a council question, as the board page saves it. */
export interface AnswerDoc {
  choice?: string
  choices?: string[]
  steer?: string
  savedAt?: string
  /** The button he pressed (src/lib/board/look-app/card-moves.ts), his typed choices, the same choices as one line
   * (card-play.ts), his own words if he added any, and where he sent it. */
  cardMove?: string
  play?: Record<string, unknown>
  said?: string
  note?: string
  lane?: string
  campaign?: string
  /** Not now: the card is parked, and nothing is worked. */
  deferred?: boolean
}

export interface TicketDraft {
  sourceKey: string
  title: string
  brief: string
  basis: { rows: string[]; answer: string; label: string; steer: string; savedAt: string; contract?: TicketContract
    /** A child ticket from a split release: its parent ticket, basic move, parent quest and place (src/lib/work/disposition.ts). */
    parent?: string; move?: string; quest?: string; part?: number; of?: number
    /** A sent lane ticket (POST /api/work/lane-sign-in): its goal, the card it came from, its lane, files and receipt. */
    goal?: string; card?: string; lane?: string; files?: string[]; receipt?: string
    /** The card button he pressed, and the campaign he sent the work to (src/lib/work/loop.ts reads `campaign`). */
    cardMove?: string; campaign?: string
    /** The typed choices he played (schemas/moves/card-play.schema.json). */
    play?: Record<string, unknown> }
  lanes: Lane[]
  /** True when the poster named the lanes: the ticket stays in one of them (no ceiling overflow). */
  explicitLanes?: boolean
  /** 'held' makes the ticket rest until an unhold move; default ready. */
  state?: 'ready' | 'held'
  /** The open ticket the question names to carry this answer out (carrier.ts). */
  carrier?: string
  /** The open tickets that wait on the question and have not heard this answer (waiters.ts). */
  waiters?: string[]
  /** The ticket that already carries this answer because it waited for it. */
  heardBy?: string
  /** The question says what the answer starts (`then`), so it is work of its own and not only the end of a wait. */
  hasThen?: boolean
  /** He said no or not yet and wrote no note: a ticket that waits hears it and keeps waiting. */
  staysHeld?: boolean
  /** The answer asks for no new work, so it goes to its carrier or nowhere. */
  carrierOnly?: boolean
}


/** A row's `carrier` as a ticket id, written `<id>` or `ticket:<id>`; null when it is missing or no ticket id. */
export function carrierId(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(?:ticket:)?([a-z0-9]{8,40})$/.exec(v.trim()) : null
  return m ? m[1] : null
}

/** The answers a ticket already carries, by the source key each would have filed under. */
export function carriedKeys(basis: unknown): string[] {
  const c = (basis as { carried?: unknown } | null)?.carried
  return Array.isArray(c) ? c.map(x => (x as { key?: unknown } | null)?.key).filter((k): k is string => typeof k === 'string') : []
}

/** Is every node a question whose answer the ticket already carries? Then a hold on them would wait for good. */
export function alreadyTold(basis: unknown, nodes: string[]): boolean {
  const told = new Set(carriedKeys(basis).map(k => `row:${k.split('/').pop()!.split('@')[0]}`))
  return nodes.length > 0 && nodes.every(n => told.has(n))
}

const COUNCIL = 'wendell-britt/six-faces-council'

/** A row's `then` as the text a worker reads: a string as it stands, a list one step per line, a mapping by the
 * chosen answer's key. An answer no key holds gives '' and the caller falls back to the gate line. */
export function thenText(value: ThenValue | null | undefined, answer = ''): string {
  if (!value) return ''
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) return value.map(v => v.trim()).filter(Boolean).join('\n')
  return thenText(answer ? value[answer] : undefined)
}

/** What he chose, as board/pull.py reads it: several choices joined by commas, else the one choice, else ''. */
export function answerOf(doc: AnswerDoc): string {
  const many = (doc.choices ?? []).filter(Boolean)
  return many.length ? many.join(', ') : (doc.choice ?? '')
}

function labelOf(row: RowDoc | null, answer: string): string {
  const opts = new Map((row?.options ?? []).map(o => [o.v, o.label ?? o.v ?? '']))
  return answer.split(',').map(a => a.trim()).filter(Boolean)
    .map(a => (opts.get(a) ?? a).replace(' (recommended)', '').replace(/^[A-Z]\. /, '')).join(' and ')
}

/**
 * The ticket an answer sends (`wq-who-routes`: by itself, into the default lanes), or null when the save holds no
 * answer and no steer. The brief is the chosen option's `then`, else the row's `then`, else the gate line: the
 * council's callsheet that waits on this id says what runs next (board/gates.py).
 */
export function ticketFromAnswer(board: string, collection: string, docId: string, doc: AnswerDoc,
                                 row: RowDoc | null): TicketDraft | null {
  const answer = answerOf(doc)
  const steer = (doc.steer ?? '').trim()
  if (!answer && (!steer || doc.deferred)) return null
  const pressed = cardMove(doc.cardMove)
  const note = (doc.note ?? '').trim()
  const chose = (doc.said ?? '').trim()
  const lane = isLane(doc.lane) ? doc.lane : null
  const campaign = cleanCampaign(doc.campaign)
  const label = answer ? labelOf(row, answer) : 'Steer only'
  const picked = (row?.options ?? []).find(o => o.v && o.v === answer)
  const carried = thenText(picked?.then, answer) || thenText(row?.then, answer)
  // Naming a lane is asking for work there, so a plain yes he sent somewhere still makes its ticket.
  const carrier = carrierId(row?.carrier)
  const noWork = !(lane && pressed?.move) && answersNeedNoWork(row, picked, answer, steer, carried)
  // A carrier hears every answer, a no included: it is waiting to be told to ship or to close.
  const waiting = row?.waiters ?? []
  if (noWork && !carrier && !waiting.length) return null
  const said = (pressed?.move
    ? `Wendell pressed "${pressed.label}" on ${docId} on the Council Board (${pressed.object})` + (answer ? `, answering: ${label}` : '')
      + (chose ? `, choosing: ${chose}` : '') + (note ? `, and in his own words: "${note}"` : '')
    : `Wendell answered ${docId} on the Council Board: ${label}` + (steer ? `, with the note: "${steer}"` : ''))
    + '.' + (campaign ? ` It belongs to the campaign "${campaign}".` : '')
  const brief = carried
    ? `${said}\n\n${carried}`
    : `${said}\n\nIn ${COUNCIL}, this ticket is the gate's claim: no other thread takes ${docId} while you hold it, `
      + `and nothing is claimed on main. Follow the line python3 board/gates.py ${docId} --line --live prints. His answer `
      + `above is the ruling and main may not have it yet; read the board with python3 board/read.py --live, never wait `
      + `for a board-pull run.`
  const key = answer + (steer ? '+' + createHash('sha1').update(steer).digest('hex').slice(0, 8) : '')
  // R14 (2026-12-13): the ticket's title is the work the answer names, never the question; the contract carries repo,
  // a done line and the goal, so no answer makes a bare ticket that sits unread.
  const contract = cleanContract({
    repo: COUNCIL,
    done: `The gate line for ${docId} reports it done: the work his answer names is shipped or filed, and the result names the pull request, look row or ticket.`,
    ...(row?.goal ? { goal: row.goal } : {}),
    ...(picked?.contract ?? row?.contract ?? {}),
  })
  const sourceKey = `${board}/${collection}/${docId}@${key}`
  const waiters = waiting.filter(w => w.open && w.id !== carrier && !w.keys.includes(sourceKey)).map(w => w.id)
  const heardBy = carrier || waiters.length ? undefined : waiting.find(w => w.id !== carrier && w.keys.includes(sourceKey))?.id
  return {
    sourceKey,
    title: pressed?.move && !answer ? clip(`${pressed.label}: ${chose || note || docId}`) : answerTitle(docId, label, steer, picked?.c),
    brief,
    basis: { rows: [docId], answer, label, steer, savedAt: doc.savedAt ?? '', contract,
      ...(pressed ? { cardMove: pressed.id } : {}), ...(doc.play ? { play: doc.play } : {}), ...(campaign ? { campaign } : {}) },
    lanes: lane ? [lane] : row?.lanes ? cleanLanes(row.lanes) : [...DEFAULT_LANES],
    ...(lane ? { explicitLanes: true } : {}),
    ...(carrier ? { carrier } : {}),
    ...(waiters.length ? { waiters } : {}),
    ...(heardBy ? { heardBy } : {}),
    ...(carried ? { hasThen: true } : {}),
    ...(saysWait(answer, label) && !steer ? { staysHeld: true } : {}),
    ...(noWork ? { carrierOnly: true } : {}),
  }
}

/** True when his choice is a no or a not yet, by the option's own name or the first words of its label. */
export function saysWait(answer: string, label: string): boolean {
  return /^(no|not[- _]?yet|later|wait|hold|leave|keep[- _]?held)$/i.test(answer.trim()) || /^(no\b|not yet\b|not now\b|leave (it|them)\b|wait\b)/i.test(label.trim())
}

const clip = (t: string, n = 90) => (t.length > n ? t.slice(0, n - 1) + '…' : t)

/** The work an answer names as a ticket title: the chosen option's first consequence sentence, else a verb-first line
 * built from his label or his steer. Never the question text (R14). */
export function answerTitle(docId: string, label: string, steer: string, consequence?: string): string {
  const first = (consequence ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0]?.replace(/[.!?]$/, '')
  if (first && first.length >= 12) return clip(first)
  if (!label || label === 'Steer only') return clip(`Act on his steer on ${docId}`)
  return clip(`Carry out "${label}" from ${docId}`)
}

const APPROVAL = /^(yes\b|keep\b|use it\b|reads? right|poses read right|smooth now|works?\b|close enough|looks? right|the whole walk works|good\b)/i

/**
 * True when his answer asks for no build, so no ticket is made (R14): a compost with no choice, an option the poster
 * marked `nowork`, an option whose consequence says nothing moves, or a plain yes on a look with no brief anywhere.
 * A steer (a note) always makes work, except a compost.
 */
export function answersNeedNoWork(row: RowDoc | null, picked: { label?: string; c?: string; nowork?: boolean; contract?: unknown } | undefined,
                                  answer: string, steer: string, carried: string): boolean {
  if (!answer && /^compost\b/i.test(steer)) return true
  if (picked?.nowork) return true
  if (steer || carried || picked?.contract || row?.contract) return false
  if (picked?.c && /^nothing (moves|changes|is built|is sent)\b/i.test(picked.c.trim())) return true
  return !!row?.look && !!picked?.label && APPROVAL.test(picked.label.replace(/^[A-Z]\.\s*/, '').trim())
}

/** A card on Your steps (steps collection) as the board saves it: `grow` is the hand-off Wendell made (Grow Up, Call
 * all six, Take it to the Shaman) and `grown[]` is the record of the faces' readings, written back by the read. */
export interface StepDoc {
  /** The card's words: Your steps saves them as `do` (board/template.html stSteps). */
  do?: string
  title?: string
  text?: string
  name?: string
  grow?: { kind?: string; face?: string; text?: string; at?: string } | null
  grown?: { at?: string }[]
  /** A look on Your eyes: his tap (`charge`), his note and when he gave them. */
  look?: boolean
  list?: string
  charge?: string
  note?: string
  noteAt?: string
  doneAt?: string
  sealed?: string
}

/** The five taps of a "not yet" (council board/charge.py): what he felt, and the move the next round takes. */
export const CHARGE_MOVES: Record<string, { felt: string; move: string; how: string }> = {
  fire: { felt: 'still wrong', move: 'proof', how: 'come back only with a hosted preview at the exact state, before and after, or a walkthrough; the report lists what is not evidence' },
  metal: { felt: "can't tell why", move: 'four theories', how: 'write four theories, check all four, report which held, then build' },
  wood: { felt: 'close, let me play', move: 'spread', how: 'many variations on one combine page, not one more round' },
  water: { felt: 'we lost something', move: 'chronicle', how: 'recover the keep list from earlier rounds, threads and git, and build from it' },
  earth: { felt: "doesn't move me", move: 'compost', how: 'the line stops and its parts go to compost; no new round' },
}

/** A "not yet" older than this when it is saved is a resave of old work, not a fresh answer, so it makes no ticket. */
export const NOT_YET_FRESH_MS = 24 * 60 * 60 * 1000

const stepTitle = (d: StepDoc, id: string) => (d.do || d.title || d.text || d.name || id).replace(/\s+/g, ' ').trim()

/**
 * The ticket a card sent to a face makes (`sdm-shaman-route`): a `grow` with no `grown[]` entry at or after `grow.at`
 * is a card the face has not read yet. The key holds the step id and `grow.at`, so a resave never makes two and a
 * second hand-off of the same card (a later `at`) makes a new one. Null when the card holds nothing to read.
 */
export function ticketFromStep(board: string, collection: string, docId: string, doc: StepDoc,
                               now = new Date()): TicketDraft | null {
  const g = doc.grow
  if (board !== 'council' || collection !== 'steps') return null
  if (!g || typeof g !== 'object') return ticketFromNotYet(docId, doc, now)
  const at = String(g.at ?? '')
  if (at && (doc.grown ?? []).some(r => r?.at && r.at >= at)) return null
  const face = (g.face ?? '').trim()
  const kind = g.kind === 'council' ? 'council' : g.kind === 'fit' || (!g.kind && !face) ? 'fit' : 'grow'
  const who = kind === 'council' ? 'Council' : face || 'Face'
  const card = stepTitle(doc, docId)
  const title = kind === 'council' ? `Council read: ${card}` : kind === 'fit' ? `${who} read: ${card}` : `${who} intake: ${card}`
  const note = (g.text ?? '').trim()
  const brief = `Wendell sent a card on Your steps to ${kind === 'council' ? 'the whole council' : `the ${who}`}: "${card}"`
    + (note ? `, with the note: "${note}"` : '') + `.\n\nIn ${COUNCIL}, read the card live with GET /api/board/session-writes?ids=steps/${docId}, `
    + `run the ${kind === 'council' ? 'six faces' : `${who}'s`} intake from council/faces.yaml and the six-faces skill, and write back on that step: `
    + `level 1, one grown[] entry {face, reading, next, at} where next is a verb-first first step he can start, and grow: null. `
    + `No other thread takes steps/${docId} while you hold this ticket.`
  return {
    sourceKey: `${board}/${collection}/${docId}@grow:${at || createHash('sha1').update(note + who).digest('hex').slice(0, 8)}`,
    title: title.length > 90 ? title.slice(0, 89) + '…' : title,
    brief,
    basis: { rows: [docId], answer: `grow:${kind}:${who}`, label: title, steer: note, savedAt: at },
    lanes: ['claude'],
  }
}

/** His saved Claude Takes It pull on a card (positions collection): `move` is the card move, `hold` the hold line. */
export interface LeverDoc {
  move?: string
  savedAt?: string
  hold?: { text?: string; at?: string } | null
}

/**
 * The ticket a Claude Takes It pull makes (Board v2 part 2, slice 1b): the lever saves `positions/<id>` with
 * `move: claude_takes_it`. The ticket works the card, and the read receipt comes first. A hold line, on the save or on
 * the rows-store card, makes the ticket `held`, so it waits until an unhold. Null for any other save.
 */
export function ticketFromLever(board: string, collection: string, docId: string, doc: LeverDoc, row: RowDoc | null): TicketDraft | null {
  if (board !== 'council' || collection !== 'positions' || doc.move !== 'claude_takes_it') return null
  const hold = (doc.hold ?? row?.card?.hold) as { text?: string } | null | undefined
  const held = !!hold && typeof hold === 'object'
  const step = (row?.card?.front?.next_step ?? '').trim()
  const q = (row?.q ?? '').trim()
  const name = step || q || `card ${docId}`
  const at = doc.savedAt ?? ''
  const brief = `Wendell pulled Claude Takes It on the card ${docId}${row?.card?.project ? ` (${row.card.project})` : ''}`
    + (step ? `: "${step}"` : '') + `.\n\nIn ${COUNCIL}, this ticket works the card. Read it live with python3 board/read.py --live, `
    + `write the read receipt first (python3 board/receipt.py write ${docId} --read <files> --acceptance "..." --standard "..."), `
    + `then work it; python3 board/work.py claim prints the line too. A card with no receipt goes back without review. `
    + `No other thread takes ${docId} while you hold this ticket.`
    + (row?.card?.wildcard?.branch ? `\n\nThis card is a wildcard: build it on ${row.card.wildcard.branch}, apart from the main card, and it never gates the main card's merge.` : '')
    + (held ? `\n\nThe card is on hold: "${(hold?.text ?? '').trim()}". This ticket waits until the hold is lifted.` : '')
  return {
    sourceKey: `${board}/${collection}/${docId}@lever:${at}`,
    title: name.length > 90 ? name.slice(0, 89) + '…' : name,
    brief,
    basis: { rows: [docId], answer: 'claude_takes_it', label: 'Claude Takes It', steer: '', savedAt: at },
    lanes: row?.lanes ? cleanLanes(row.lanes) : ['claude'],
    ...(held ? { state: 'held' as const } : {}),
  }
}

/**
 * The ticket a "not yet" on a look makes (self-restock map M3, 2026-11-25). A look on Your eyes saved with a charge
 * tap and no seal is his redirect: the next round of that look, built from his words. Before this, a "not yet" on a
 * step card made no ticket, so his note waited for a board read to find it. His note travels unaltered and is a
 * fail-only check the next round must pass. Only a fresh save counts (NOT_YET_FRESH_MS), so a resave of old steps
 * never refills the queue; the key holds the note's time, so a resave of the same note never makes two.
 */
export function ticketFromNotYet(docId: string, doc: StepDoc, now = new Date()): TicketDraft | null {
  const charge = (doc.charge ?? '').trim()
  const move = CHARGE_MOVES[charge]
  if (!doc.look || !move || doc.sealed || charge === 'earth') return null
  const at = String(doc.noteAt ?? doc.doneAt ?? '')
  const t = Date.parse(at)
  if (!at || Number.isNaN(t) || now.getTime() - t > NOT_YET_FRESH_MS) return null
  const note = (doc.note ?? '').trim()
  const card = stepTitle(doc, docId)
  const title = `Next round after your not yet: ${card}`
  const brief = `Wendell answered the look "${card}" (steps/${docId}${doc.list ? `, strand ${doc.list}` : ''}) with "not yet, ${charge} (${move.felt})"`
    + (note ? `, and the note, in his words: "${note}"` : '') + `.\n\nThe next round's move is ${move.move}: ${move.how}. `
    + `His note is a check that can only fail the round: the next look does not post until it answers every point in it. `
    + `In ${COUNCIL}, read the card live with GET /api/board/session-writes?ids=steps/${docId}, write the read receipt, `
    + `run python3 council/tools/preflight.py --draw "<subject>", build, run python3 council/tools/critic.py <earlier still> <new still>`
    + `${doc.list ? ` --strand ${doc.list}` : ''}, and post the next look with supersedes naming ${docId}. `
    + `If a newer look on this strand already answers the note, close this ticket as superseded and name that look.`
  return {
    sourceKey: `council/steps/${docId}@notyet:${at}`,
    title: title.length > 90 ? title.slice(0, 89) + '…' : title,
    brief,
    basis: { rows: [docId], answer: `notyet:${charge}`, label: title, steer: note, savedAt: at },
    lanes: ['claude'],
  }
}

/** One message he wrote in the chat on a card or look (collection chat, docId <about>--<time>). It becomes a Claude-lane
 * ticket so a session wakes, reads the thread and replies in the same chat with a `chat` session write. The key holds
 * the message id, so a resave never makes two. Null for a message that is not his. */
export interface ChatDoc { about?: string; from?: string; text?: string; savedAt?: string }
export function ticketFromChat(board: string, collection: string, docId: string, doc: ChatDoc): TicketDraft | null {
  if (board !== 'council' || collection !== 'chat' || doc.from !== 'wendell' || !doc.about || !doc.text?.trim()) return null
  const said = doc.text.replace(/\s+/g, ' ').trim()
  const title = `Reply to Wendell on ${doc.about}`
  return {
    sourceKey: `${board}/${collection}/${docId}`,
    title,
    brief: `Wendell wrote in the chat on board card ${doc.about}: "${said}"\n\nIn ${COUNCIL}, read the card and the thread (GET /api/board/session-writes?ids=rows/${doc.about},chat/${docId}, `
      + `and the earlier chat/${doc.about}--* messages), answer him in plain words, and reply with a session write to collection chat at docId ${doc.about}--<time> `
      + `with mode set and data {about: "${doc.about}", text, savedAt}. If he asks for a change, make it or file a ticket for it.`,
    basis: { rows: [doc.about], answer: 'chat', label: title, steer: said, savedAt: doc.savedAt ?? '' },
    lanes: ['claude'],
  }
}
