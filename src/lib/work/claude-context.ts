/**
 * @file The Claude lane's "what do I need to know" call, and the receipt it leaves (Wendell, 2026-12-12: "Yes go ahead").
 * @description A thread that works a ticket had to stitch five or six board tools together (find_records, read_answers,
 * graph_neighbors, frontier, canon_lookup), so most skipped them: the 2026-12-08 audit found 0 of 100 Claude closures
 * citing canon, and nothing logged a tool call. `claude_context` answers it in one call, the way `chatgpt_context` does
 * for the ChatGPT lane: the ticket with its bounce history and parent quest, his rulings on its rows, the graph around
 * it, its goal's frontier, the records and looks that name the topic, and any canon blocks the caller asks for.
 * Called with a ticket id it also writes a receipt on the ticket (`basis.contextReceipts`), the one thing a worker
 * cannot forge by saying so: `done` cites the receipt id (`context`), and the shadow check compares it to the receipts
 * the server itself wrote. The claude lane's `done` is refused without one (CONTEXT_RECEIPT=shadow turns that off).
 */
import { createHash } from 'crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { contractGaps, contractOf } from './contract'
import { EXECUTION_LANE } from './execution-fence'

type Db = PrismaClient | Prisma.TransactionClient
export interface ContextReceipt { id: string; at: string; by: string; reads: string[] }

export const MAX_RECEIPTS = 5

/** A receipt id: `ctx-` and ten hex of the ticket id and time, so one call is one id. */
export function receiptId(ticketId: string, at: string): string {
  return 'ctx-' + createHash('sha1').update(`${ticketId}@${at}`).digest('hex').slice(0, 10)
}

export function receiptsOf(basis: unknown): ContextReceipt[] {
  const r = (basis as { contextReceipts?: unknown } | null)?.contextReceipts
  return Array.isArray(r) ? r.filter((x): x is ContextReceipt => !!x && typeof (x as ContextReceipt).id === 'string') : []
}

/** Pure: what a done move's `context` list proves. `ok` means it cites a receipt this server wrote on this ticket. */
export function contextFinding(basis: unknown, cited: string[]) {
  const receipts = receiptsOf(basis)
  const matched = receipts.filter(r => cited.includes(r.id)).map(r => r.id)
  return { receipts: receipts.length, cited, matched, ok: matched.length > 0 }
}

/**
 * Whether a worker's `done` is refused without a context receipt. Wendell, 2026-12-12: "Tickets close should be refused
 * when it doesn't cite context". On by default for the Claude lane, where claude_context is the tool; a `stale:` close
 * (the worker found the work already done before reading anything) is exempt, and CONTEXT_RECEIPT=shadow turns the
 * refusal off for a rollback. Other lanes are recorded, not refused, until they have a context tool of their own.
 */
export function contextRequired(lane: string, result: string | null, env: Record<string, string | undefined> = process.env): boolean {
  if (env.CONTEXT_RECEIPT === 'shadow') return false
  if (env.CONTEXT_RECEIPT !== 'require' && lane !== 'claude') return false
  return !/^\s*stale:/i.test(result ?? '')
}

export const NEEDS_CONTEXT = 'done needs context: the receipt id (ctx-...) that claude_context returned for this ticket. Call claude_context with the ticket id, read it, then close with --context <id>.'

export async function writeReceipt(db: Db, ticketId: string, by: string, reads: string[], now = new Date()): Promise<ContextReceipt | null> {
  const t = await db.workTicket.findUnique({ where: { id: ticketId } })
  if (!t || t.lane === EXECUTION_LANE) return null
  const at = now.toISOString()
  const receipt: ContextReceipt = { id: receiptId(ticketId, at), at, by, reads: reads.slice(0, 60) }
  const basis = { ...((t.basis ?? {}) as object), contextReceipts: [...receiptsOf(t.basis), receipt].slice(-MAX_RECEIPTS) }
  await db.workTicket.update({ where: { id: ticketId }, data: { basis: basis as unknown as Prisma.InputJsonValue } })
  return receipt
}

export interface ContextDeps {
  answers: (ids: string[]) => Promise<unknown[]>
  neighbours: (node: string, o: { limit: number }) => Promise<unknown[]>
  frontier: (goal: string, limit: number) => Promise<unknown>
  records: (query: string, kind: string | undefined, limit: number) => Promise<{ doc_id?: string; docId?: string; title?: string }[]>
  canon: (name: string) => Promise<{ block: unknown | null; error: string | null }>
}

const str = (v: unknown, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const idOf = (h: { doc_id?: string; docId?: string }) => h.doc_id ?? h.docId ?? ''

/** One call: everything a Claude-lane thread should read before it works a ticket or a topic. Never throws on one failed read. */
export async function claudeContext(db: Db, args: Record<string, unknown>, deps: ContextDeps, by: string, now = new Date()) {
  const ticketId = str(args.ticketId, 60)
  const t = ticketId ? await db.workTicket.findUnique({ where: { id: ticketId } }) : null
  if (ticketId && (!t || t.lane === EXECUTION_LANE)) return { error: `No ticket ${ticketId}` }
  const topic = str(args.topic, 200) || t?.title || ''
  if (!t && !topic) return { error: 'claude_context needs ticketId or topic' }
  const failed: { read: string; detail: string }[] = []
  const safe = async <R>(read: string, f: () => Promise<R>, fallback: R): Promise<R> => {
    try { return await f() } catch (e) { failed.push({ read, detail: (e instanceof Error ? e.message : String(e)).slice(0, 200) }); return fallback }
  }
  const basis = (t?.basis ?? {}) as Record<string, unknown>
  const rows = Array.isArray(basis.rows) ? basis.rows.filter((r): r is string => typeof r === 'string').slice(0, 8) : []
  const contract = t ? contractOf(t.basis, t.brief) : null
  const canonNames = str(args.canon, 400).split(',').map(s => s.trim()).filter(Boolean).slice(0, 6)
  const [answers, links, frontier, recs, looks, canon] = await Promise.all([
    rows.length ? safe('answers', () => deps.answers(rows), []) : Promise.resolve([]),
    t ? safe('graph', () => deps.neighbours(`ticket:${t.id}`, { limit: 30 }), []) : Promise.resolve([]),
    contract?.goal ? safe('frontier', () => deps.frontier(contract.goal as string, 8), null) : Promise.resolve(null),
    topic ? safe('records', () => deps.records(topic, undefined, 10), []) : Promise.resolve([]),
    topic ? safe('looks', () => deps.records(topic, 'look', 6), []) : Promise.resolve([]),
    Promise.all(canonNames.map(n => safe('canon:' + n, () => deps.canon(n), { block: null, error: 'unread' }))),
  ])
  const children = ((basis.split as { children?: string[] } | undefined)?.children) ?? []
  const reads = [...rows.map(r => `row:${r}`), ...recs.map(h => `record:${idOf(h)}`), ...looks.map(h => `look:${idOf(h)}`),
    ...canonNames.map(n => `canon:${n}`), ...(contract?.goal ? [`goal:${contract.goal}`] : [])].filter(r => !r.endsWith(':'))
  const receipt = t ? await writeReceipt(db, t.id, by, reads, now) : null
  return {
    board: 'council',
    ...(receipt ? { receipt: { id: receipt.id, at: receipt.at, cite: `Close with context: ["${receipt.id}"] (work.py done <id> "<result>" --context ${receipt.id})` } } : { receipt: null, note: 'No ticket id, so no receipt: a topic read cannot be cited at close.' }),
    ticket: t ? {
      id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes, attempts: t.attempts, brief: t.brief.slice(0, 2500),
      contract, lacks: contract ? contractGaps(contract) : [],
      // Where it sits in the campaign and quest model: its parent quest, its basic move, its siblings.
      quest: basis.quest ?? null, move: basis.move ?? null, parent: basis.parent ?? null, part: basis.part ?? null, of: basis.of ?? null, children,
      // Why earlier workers bounced off it, kept by the release disposition (src/lib/work/disposition.ts).
      bounces: Array.isArray(basis.releases) ? basis.releases : [], hold: basis.hold ?? null, steered: basis.steered ?? null,
    } : null,
    rulings: answers, graph: links, goalFrontier: frontier,
    records: recs, looks, canon: canon.map((c, i) => ({ name: canonNames[i], ...c })),
    read: reads,
    ...(failed.length ? { failed } : {}),
    next: ['Hole in what you read? post_ticket it and stop, do not improvise (his rule, 2026-12-08).',
      'Name the canon you used: canon_lookup <ids>; pass them as `canon` here next time so the receipt lists them.'],
  }
}
