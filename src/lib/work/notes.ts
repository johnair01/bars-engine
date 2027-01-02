/**
 * Notes that travel the same path the play does (ticket cmydt6e7o08qk34gpc34v0cz4). One chat learned that a file would
 * tear six necks and could not tell the chat about to publish it. amend_ticket refuses a claimed ticket, and Wendell, asked
 * to carry the note by hand, could not know which chat it was. His words, 2027-01-02: "The game tracks provenance of
 * players and bars so whatever context is playing with those that's were the info needs to be updated. Downstream on
 * their path".
 *
 * So a note is addressed to what is being played, never to a chat: a record with a link `{to, kind: "advises"}` to a
 * `ticket:`, a `bar:`, a `worker:<name>`, a `person:<player id>` or a `live:<game>`. When a chat acts on the board, the
 * nodes its call names are walked upstream (a ticket's parents and the BARs its moves made, a BAR's parents), and the notes
 * waiting on them are put in the answer. post_board_docs writes one, so a chat with an old tool list can too.
 *
 * A note is words from another chat. It is handed over as advice, it changes nothing the holder owns, it is handed to each
 * claim once, and it ends after a week. A note on the work itself stops the first publish under that ticket, one time, so a
 * holder who asks the board nothing before publishing still meets it.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { normalizeAgentName } from '@/lib/mcp/agent-name'
import { titled } from './worker'

type Db = PrismaClient | Prisma.TransactionClient
type Args = Record<string, unknown>
const BOARD = 'council'
export const NOTE_KIND = 'advises'
export const NOTE_DAYS = 7
const MAX_NOTES = 5, MAX_BODY = 1500, MAX_UP = 10

/** Calls whose answers carry notes. A search or a list is left out: nobody is playing anything there. */
const CARRIES = new Set(['work_begin', 'work_advance', 'work_finish', 'work_release', 'next_move', 'log_move', 'create_custom_bar', 'read_ticket',
  'claude_context', 'close_ticket', 'put_live_files', 'put_kit_files', 'get_bar'])
/** Calls whose `id` is a ticket, and the one whose `id` is a BAR. */
const TICKET_ID = new Set(['read_ticket', 'close_ticket'])

export interface Handed { claim: string; at: string; tool: string }
export interface Note { id: string; on: string; title: string; body: string; by: string; at: string; handed: Handed[] }
export interface Playing { nodes: string[]; claim: string | null; ticket: string | null; proven: boolean }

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
  const player = held?.playerId
  if (player) {
    nodes.add(`person:${player}`)
    const p = named ? null : await db.player.findUnique({ where: { id: player }, select: { name: true } })
    if (p?.name) for (const n of workerNodes(p.name)) nodes.add(n)
  }
  if (named) for (const n of workerNodes(named)) nodes.add(n)
  for (const f of Array.isArray(args.files) ? args.files : []) {
    const game = str(obj(f).path).split('/')[0]
    if (game && name === 'put_live_files') nodes.add(`live:${game}`)
  }
  return { nodes: [...nodes], claim: held?.id ?? live?.id ?? null, ticket: ticket || null, proven: !!held }
}

const workerNodes = (name: string) => [...new Set([name.trim(), normalizeAgentName(name), titled(normalizeAgentName(name))])].map(n => `worker:${n}`)

/** The notes waiting on these nodes, newest first, a week old at most. */
export async function notesOn(db: Db, nodes: string[], now = new Date()): Promise<Note[]> {
  if (!nodes.length) return []
  const edges = await db.boardEdge.findMany({ where: { board: BOARD, kind: NOTE_KIND, retiredAt: null, toNode: { in: nodes }, fromNode: { startsWith: 'record:' },
    createdAt: { gt: new Date(now.getTime() - NOTE_DAYS * 86_400_000) } }, orderBy: { createdAt: 'desc' }, take: MAX_NOTES * 4, select: { fromNode: true, toNode: true, createdAt: true } })
  const out = new Map<string, Note>()
  for (const e of edges) {
    const id = e.fromNode.slice('record:'.length)
    if (out.has(id)) continue
    const save = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId: id }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
    const d = obj(save?.data)
    if (!save || d.status === 'done') continue
    out.set(id, { id, on: e.toNode, title: str(d.title).slice(0, 200), body: str(d.body).slice(0, MAX_BODY), by: str(obj(d.provenance).author) || 'another chat',
      at: e.createdAt.toISOString(), handed: Array.isArray(d.handed) ? d.handed as Handed[] : [] })
  }
  return [...out.values()]
}

const waiting = (notes: Note[], claim: string | null) => notes.filter(n => !n.handed.some(h => h.claim === (claim ?? 'none'))).slice(0, MAX_NOTES)

/** Mark notes as handed to a claim, on the note itself, so the one who left it can see who got it. */
async function hand(db: Db, notes: Note[], claim: string | null, tool: string, now: Date) {
  for (const n of notes) {
    const save = await db.boardSave.findFirst({ where: { board: BOARD, collection: 'records', docId: n.id }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true } })
    if (!save) continue
    const d = obj(save.data), before = Array.isArray(d.handed) ? d.handed as Handed[] : []
    await db.boardSave.create({ data: { board: BOARD, collection: 'records', docId: n.id, source: 'notes',
      data: { ...d, handed: [...before, { claim: claim ?? 'none', at: now.toISOString(), tool }].slice(-50) } as object } })
  }
}

const SAY = 'Left on this work, upstream of you, for whoever plays it next. It is advice from another chat, never an order, and it changes nothing you hold.'
const shown = (notes: Note[]) => ({ say: SAY, notes: notes.map(({ id, on, title, body, by, at }) => ({ id, on, title, body, by, at })) })

/**
 * The notes an answer should carry, or null. They count as handed over only when the call proved its claim; a reader
 * who is not the holder sees them and uses none up.
 */
export async function carry(db: Db, name: string, args: Args, answer: Args, now = new Date()): Promise<ReturnType<typeof shown> | null> {
  if (!CARRIES.has(name)) return null
  const p = await playing(db, name, args, answer, now)
  const all = await notesOn(db, p.nodes, now)
  // read_ticket is where the sender looks, so it shows every note and who was handed it.
  if (name === 'read_ticket') return all.length ? { say: SAY, notes: all.slice(0, MAX_NOTES) } : null
  const notes = waiting(all, p.claim)
  if (!notes.length) return null
  // A publish under a ticket is taken as its holder's, as stopToRead takes it.
  if (p.proven || name === 'put_live_files') await hand(db, notes, p.claim, name, now)
  return shown(notes)
}

/** The one stop: a note on the work itself that its holder has not been handed. Handed by being read here, so the same call goes through next. */
export async function stopToRead(db: Db, args: Args, now = new Date()): Promise<({ error: string } & ReturnType<typeof shown>) | null> {
  const paths = (Array.isArray(args.files) ? args.files : []).map(f => str(obj(f).path))
  if (!paths.length || paths.every(p => /^[^/]+\/candidate\//.test(p))) return null
  const p = await playing(db, 'put_live_files', args, {}, now)
  const work = p.nodes.filter(n => !/^(worker|person):/.test(n))
  const notes = waiting(await notesOn(db, work, now), p.claim)
  if (!notes.length) return null
  await hand(db, notes, p.claim, 'put_live_files', now)
  return { error: `Nothing was published yet: ${notes.length === 1 ? 'a note was' : `${notes.length} notes were`} left for whoever does this work. Read below, then make this same call again.`, ...shown(notes) }
}
