/**
 * Notes that travel the same path the play does (ticket cmydt6e7o08qk34gpc34v0cz4). One chat learned that a file would
 * tear six necks and could not tell the chat about to publish it. amend_ticket refuses a claimed ticket, and Wendell, asked
 * to carry the note by hand, could not know which chat it was. His words, 2027-01-02: "The game tracks provenance of
 * players and bars so whatever context is playing with those that's were the info needs to be updated. Downstream on
 * their path".
 *
 * So a note is addressed to what is being played, never to a chat: a record with a link `{to, kind: "asks"}` to a
 * `ticket:`, a `bar:`, a `worker:<name>`, a `person:<player id>` or a `live:<game>`. When a chat acts on the board, the
 * nodes its call names are walked upstream (a ticket's parents and the BARs its moves made, a BAR's parents), and the notes
 * waiting on them are put in the answer. post_board_docs writes one, so a chat with an old tool list can too.
 *
 * A note has to be answered. It was advice at first, handed over once and gone in a week, and Wendell refused that the same
 * day: "If it's advice then it can't hold the other agent accountable". So whoever plays the work says, for each note,
 * that it was done and how, or that it will not be done and why (`noteAnswers` on any council call under the claim). Until then
 * `put_live_files` under that ticket and the ticket's `done` are refused. The holder may say no, because the one who wrote the
 * note may be wrong, but he cannot say nothing. The answer stays on the note and goes into the ticket's result, with his name.
 * A note ends when it is answered or taken back (`status: "done"`), never by getting old.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { normalizeAgentName } from '@/lib/mcp/agent-name'
import { parseSessionKey, sessionSecretMatches } from './loop-rules'
import { titled } from './worker'

type Db = PrismaClient | Prisma.TransactionClient
type Args = Record<string, unknown>
const BOARD = 'council'
export const NOTE_KIND = 'asks'
const MAX_NOTES = 5, MAX_BODY = 1500, MAX_UP = 10, MAX_READ = 100, MIN_HOW = 15

/** Calls whose answers carry notes. A search or a list is left out: nobody is playing anything there. */
const CARRIES = new Set(['work_begin', 'work_advance', 'work_finish', 'work_release', 'next_move', 'log_move', 'create_custom_bar', 'read_ticket',
  'claude_context', 'close_ticket', 'put_live_files', 'put_kit_files', 'get_bar'])
/** Calls whose `id` is a ticket, and the one whose `id` is a BAR. */
const TICKET_ID = new Set(['read_ticket', 'close_ticket'])

export interface Handed { claim: string; at: string; tool: string }
/** One worker's answer to a note: `did` it and how, or `wont` and why. `ticket` is the work it was answered for. */
export interface Answered { ticket: string | null; claim: string | null; by: string; say: 'did' | 'wont'; how: string; at: string }
export interface Note { id: string; on: string; title: string; body: string; by: string; at: string; handed: Handed[]; answers: Answered[] }
export interface Playing { nodes: string[]; claim: string | null; ticket: string | null; proven: boolean; worker: string | null }

const str = (v: unknown): string => typeof v === 'string' ? v.trim() : ''
const obj = (v: unknown): Args => v && typeof v === 'object' && !Array.isArray(v) ? v as Args : {}
const bare = (v: unknown, type: string) => str(v).replace(new RegExp(`^${type}:`), '')

/** The ticket, its parents, and the BARs its moves made. */
async function upTicket(db: Db, id: string): Promise<string[]> {
  const out = [`ticket:${id}`]
  for (let at = out[0]; out.length < MAX_UP;) {
    const up = await db.boardEdge.findFirst({ where: { board: BOARD, fromNode: at, kind: 'parent', retiredAt: null }, select: { toNode: true } })
    if (!up || out.includes(up.toNode)) break
    out.push(at = up.toNode)
  }
  const made = await db.boardEdge.findMany({ where: { board: BOARD, kind: 'cites', retiredAt: null, fromNode: { startsWith: `record:move-${id}-` },
    toNode: { startsWith: 'bar:' } }, orderBy: { createdAt: 'desc' }, take: MAX_UP, select: { toNode: true } })
  return [...out, ...made.map(e => e.toNode)]
}

/** The BARs and every BAR they grew from. */
async function upBars(db: Db, ids: string[]): Promise<string[]> {
  const seen = new Set<string>()
  for (let next = ids, depth = 0; next.length && depth < MAX_UP; depth++) {
    next.forEach(id => seen.add(id))
    const rows = await db.customBar.findMany({ where: { id: { in: next } }, select: { parentId: true } })
    next = [...new Set(rows.map(r => r.parentId).filter((p): p is string => !!p && !seen.has(p)))]
  }
  return [...seen].map(id => `bar:${id}`)
}

/** What a call is playing with, and the claim it plays under. `answer` is what the tool said, for work_begin's own pick. */
export async function playing(db: Db, name: string, args: Args, answer: Args = {}, now = new Date()): Promise<Playing> {
  const claimId = str(args.claimId) || str(obj(args.workSession).claimId) || str(obj(answer.claim).id)
  const held = claimId ? await db.workLoopClaim.findUnique({ where: { id: claimId }, select: { id: true, ticketId: true, playerId: true } }) : null
  const ticket = held?.ticketId ?? (bare(args.ticketId, 'ticket') || bare(args.ticket, 'ticket') || (TICKET_ID.has(name) ? bare(args.id, 'ticket') : ''))
  const live = !held && ticket ? await db.workLoopClaim.findFirst({ where: { ticketId: ticket, status: 'active', leaseUntil: { gt: now } },
    orderBy: { claimedAt: 'desc' }, select: { id: true, playerId: true } }) : null
  const nodes = new Set<string>(ticket ? await upTicket(db, ticket) : [])
  const bars = [bare(args.bar, 'bar'), bare(args.parentId, 'bar'), name === 'get_bar' ? bare(args.id, 'bar') : '', ...[...nodes].filter(n => n.startsWith('bar:')).map(n => n.slice(4))].filter(Boolean)
  if (bars.length) (await upBars(db, [...new Set(bars)])).forEach(n => nodes.add(n))
  const named = str(args.worker) || str(args.agent) || str(obj(answer.worker).name)
  const player = held?.playerId ?? live?.playerId
  let worker = named || null
  if (player) {
    nodes.add(`person:${player}`)
    const p = await db.player.findUnique({ where: { id: player }, select: { name: true } })
    worker = p?.name ? titled(p.name) : worker
    if (p?.name) for (const n of workerNodes(p.name)) nodes.add(n)
  }
  if (named) for (const n of workerNodes(named)) nodes.add(n)
  for (const f of Array.isArray(args.files) ? args.files : []) {
    const game = str(obj(f).path).split('/')[0]
    if (game && name === 'put_live_files') nodes.add(`live:${game}`)
  }
  return { nodes: [...nodes], claim: held?.id ?? live?.id ?? null, ticket: ticket || null, proven: !!held, worker }
}

const workerNodes = (name: string) => [...new Set([name.trim(), normalizeAgentName(name), titled(normalizeAgentName(name))])].map(n => `worker:${n}`)

/** The notes on these nodes that nobody took back, newest first. */
export async function notesOn(db: Db, nodes: string[]): Promise<Note[]> {
  if (!nodes.length) return []
  const edges = await db.boardEdge.findMany({ where: { board: BOARD, kind: NOTE_KIND, retiredAt: null, toNode: { in: nodes }, fromNode: { startsWith: 'record:' } },
    orderBy: { createdAt: 'desc' }, take: MAX_READ, select: { fromNode: true, toNode: true, createdAt: true } })
  const out = new Map<string, Note>()
  for (const e of edges) {
    const id = e.fromNode.slice('record:'.length)
    if (out.has(id)) continue
    const save = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId: id }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
    const d = obj(save?.data)
    if (!save || d.status === 'done') continue
    out.set(id, { id, on: e.toNode, title: str(d.title).slice(0, 200), body: str(d.body).slice(0, MAX_BODY), by: str(obj(d.provenance).author) || 'another chat',
      at: e.createdAt.toISOString(), handed: Array.isArray(d.handed) ? d.handed as Handed[] : [],
      answers: Array.isArray(d.answers) ? d.answers as Answered[] : [] })
  }
  return [...out.values()]
}

/** A note to a worker or a person is settled once. One on the work is settled for each ticket played downstream of it. */
const settled = (n: Note, p: Playing) => n.answers.some(a => /^(worker|person):/.test(n.on) || (p.ticket ? a.ticket === p.ticket : a.claim === p.claim))
const open = async (db: Db, p: Playing) => (await notesOn(db, p.nodes)).filter(n => !settled(n, p))

/** Write onto the note itself, so the one who left it sees it there. */
async function write(db: Db, id: string, change: (d: Args) => Args) {
  const save = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId: id }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
  if (!save) return
  const d = obj(save.data)
  await db.boardSave.create({ data: { board: BOARD, collection: 'records', docId: id, source: 'notes', data: { ...d, ...change(d) } as object } })
}
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : []

const HOW = 'Answer each one with noteAnswers: [{"id": "<note id>", "say": "did" or "wont", "how": "<what you did, or why not>"}] on any council call under your claim. '
  + 'If you will not do it, say why: the one who left it may be wrong. The ticket cannot publish or finish until every note has an answer, and your answer is kept with your name.'
const shown = (notes: Note[]) => ({ say: `Left on this work by someone upstream of you. Check what it says for yourself. ${HOW}`,
  notes: notes.slice(0, MAX_NOTES).map(({ id, on, title, body, by, at }) => ({ id, on, title, body, by, at })),
  ...(notes.length > MAX_NOTES ? { more: notes.length - MAX_NOTES } : {}) })

/**
 * Take `noteAnswers` off a call before its tool runs, and keep them. Only the holder answers: the claim is proved by the
 * call, or the ticket has no loop claim to prove. Returns what was wrong, or null.
 */
export async function takeAnswers(db: Db, name: string, args: Args, now = new Date()): Promise<string | null> {
  if (args.noteAnswers === undefined) return null
  // A chat whose tool list has no such field may send it as text.
  let given = args.noteAnswers
  if (typeof given === 'string') try { given = JSON.parse(given) } catch { given = null }
  delete args.noteAnswers
  if (!Array.isArray(given) || !given.length) return `noteAnswers is a list. ${HOW}`
  const p = await playing(db, name, args, {}, now)
  if (!p.ticket && !p.claim) return 'noteAnswers needs the work it answers for: send your workSession, or name the ticket.'
  if (p.claim && !p.proven && name !== 'put_live_files') return 'Only the worker who holds this ticket answers its notes: send your workSession, or your sessionKey, claimId and fencingToken.'
  const session = obj(args.workSession), key = str(args.sessionKey) || str(session.sessionKey)
  if (p.proven && !(await holds(db, p.claim!, key))) return 'That sessionKey does not hold this claim, so it cannot answer its notes.'
  const notes = new Map((await notesOn(db, p.nodes)).map(n => [n.id, n]))
  const good: { id: string; a: Answered }[] = []
  for (const g of given.map(obj)) {
    const id = bare(g.id, 'record'), how = str(g.how).slice(0, 600)
    if (!notes.has(id)) return `No note ${id || '(no id)'} waits on this work.`
    if (g.say !== 'did' && g.say !== 'wont') return `Note ${id}: say is "did" or "wont".`
    if (how.length < MIN_HOW) return `Note ${id}: how says ${g.say === 'did' ? 'what you did and where it can be seen' : 'why you will not'}, in a sentence.`
    good.push({ id, a: { ticket: p.ticket, claim: p.claim, by: p.worker ?? 'an unnamed worker', say: g.say, how, at: now.toISOString() } })
  }
  for (const { id, a } of good) await write(db, id, d => ({ answers: [...list(d.answers), a] }))
  return null
}

async function holds(db: Db, claimId: string, key: string): Promise<boolean> {
  const parsed = parseSessionKey(key)
  if (!parsed) return false
  const c = await db.workLoopClaim.findUnique({ where: { id: claimId }, select: { sessionId: true, status: true } })
  if (c?.status !== 'active' || c.sessionId !== parsed.id) return false
  const s = await db.workLoopSession.findUnique({ where: { id: parsed.id }, select: { secretHash: true } })
  return !!s && sessionSecretMatches(parsed.secret, s.secretHash)
}

/**
 * The notes an answer should carry, or null. The holder gets each one whole the first time, then one line until he answers.
 * A reader who is not the holder sees them whole.
 */
export async function carry(db: Db, name: string, args: Args, answer: Args, now = new Date()): Promise<Args | null> {
  if (!CARRIES.has(name)) return null
  const p = await playing(db, name, args, answer, now)
  // read_ticket is where the one who left it looks, so it shows every note, who was handed it and what he answered.
  if (name === 'read_ticket') {
    const all = await notesOn(db, p.nodes)
    return all.length ? { say: 'Notes left on this work. `answers` says who did each one, or why not; a note with none still waits.', notes: all.slice(0, MAX_NOTES * 2) } : null
  }
  const notes = await open(db, p)
  if (!notes.length) return null
  if (!p.proven) return shown(notes)
  const fresh = notes.filter(n => !n.handed.some(h => h.claim === p.claim)).slice(0, MAX_NOTES)
  for (const n of fresh) await write(db, n.id, d => ({ handed: [...list(d.handed), { claim: p.claim, at: now.toISOString(), tool: name }].slice(-50) }))
  return fresh.length ? shown(fresh) : { say: `${notes.length === 1 ? 'A note still waits' : `${notes.length} notes still wait`} for your answer: ${notes.map(n => `${n.id} (${n.title})`).join('; ')}. ${HOW}` }
}

/** The stop on a publish: every note on this work has the holder's answer first. */
export async function stopToRead(db: Db, args: Args, now = new Date()): Promise<({ error: string } & Args) | null> {
  const paths = (Array.isArray(args.files) ? args.files : []).map(f => str(obj(f).path))
  if (!paths.length || paths.every(p => /^[^/]+\/candidate\//.test(p))) return null
  const notes = await open(db, await playing(db, 'put_live_files', args, {}, now))
  return notes.length ? { error: `Nothing was published: ${count(notes)} on this work with no answer. Read below, then make this call again with noteAnswers.`, ...shown(notes) } : null
}
const count = (notes: Note[]) => notes.length === 1 ? 'there is a note' : `there are ${notes.length} notes`

/** The stop on a ticket's done, whichever door it comes through (queue-lanes.ts moveTicket; close_ticket). Null when every note is answered. */
export async function unanswered(db: Db, ticket: string, now = new Date()): Promise<string | null> {
  const notes = await open(db, await playing(db, 'done', { ticketId: ticket }, {}, now))
  return notes.length ? `Not done yet: ${count(notes)} on this work with no answer. ${notes.slice(0, MAX_NOTES).map(n => `[${n.id}] ${n.title}: ${n.body.slice(0, 400)}`).join(' | ')} ${HOW}` : null
}

/** One line for the ticket's result: what became of each note, so a refusal is read by whoever reads the work. */
export async function answeredLine(db: Db, ticket: string, now = new Date()): Promise<string> {
  const p = await playing(db, 'done', { ticketId: ticket }, {}, now)
  const said = (await notesOn(db, p.nodes)).flatMap(n => n.answers.filter(a => a.ticket === ticket).slice(-1).map(a => `"${n.title.slice(0, 80)}" ${a.say === 'did' ? 'done' : 'NOT done'} (${a.by}): ${a.how.slice(0, 200)}`))
  return said.length ? `Notes left on this work: ${said.join(' | ')}` : ''
}
