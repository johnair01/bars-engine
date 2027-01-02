import type { PrismaClient } from '@prisma/client'
import { verifiedInterviewsForAudit } from '@/lib/mcp/interview-acceptance'
import { advanceLoopWork, beginLoopWork, finishLoopWork, releaseLoopWork, type LoopWho } from '@/lib/work/loop'
import { ledgerEntry, ledgerPrefix, readLedgerWitnesses, projectWorkFrame, readOpenChargeBars, type LedgerDb } from '@/lib/board/move-log'
import { auditFrame, frameOf, framesOf, lateMoves, LEGACY_FRAME, moveKey, nextMove, handForCharge, ROOT_FRAME, SIMULATED_OPEN_UP, type Move, type NextMove } from '@/lib/board/move-rules'
import { linkBlockers, resolveWaits } from '@/lib/work/waits-on'
import { contractOf } from '@/lib/work/contract'
import { qualifyRequirementClaims, WORK_FINISH_EVIDENCE, type RequirementClaim } from '@/lib/board/requirement-source'
import { parseLeftovers, withLeftovers } from '@/lib/work/leftovers'
import { claimPosition, openLoops, velocity } from '@/lib/work/loop-position'
import { equipFor, EXITS, putDown } from '@/lib/work/equip'
import { gateDays } from '@/lib/work/gate-days'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { goalOwners, reconcileTerminalAttribution } from '@/lib/board/context-reconcile-db'
import { recall } from '@/lib/board/recall'
import { findResearch } from '@/lib/board/store'
import { LANE_SLOT_RULE } from '@/lib/work/lanes'
import { fittingWorkers, readWorkerCard, workerHref, workerRequired } from '@/lib/work/worker'
import type { Proposed } from '@/lib/board/closing-read'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (v: unknown, isError = false): Result => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }], isError })
const loopSchema = {
  sessionKey: { type: 'string', description: 'The private key work_begin returned. Keep it for this chat only.' },
  claimId: { type: 'string', description: 'The claim id from work_begin.' },
  fencingToken: { type: 'integer', description: 'The fence from work_begin. It changes when a new claimant takes the ticket.' },
}
const reasonMove = {
  type: 'object',
  properties: { move: { type: 'string', enum: ['cleanUp', 'growUp'] }, reason: { type: 'string' } },
  required: ['move', 'reason'],
}

/**
 * next_move (NPG-15): what comes next on a ticket and what that move must carry, answered by the one rule module
 * (src/lib/board/move-rules.ts) from the ticket's ledger. Read only; it claims nothing and writes nothing. Python tools
 * call it instead of keeping ordering logic of their own; the record shapes are in schemas/moves/.
 */
export const NEXT_MOVE_TOOL = {
  name: 'next_move',
  title: 'The next basic move on a ticket',
  description: 'Answer the move that comes next in a frame of a ticket and what it must carry, from the board\'s one rule '
    + 'module and the ticket\'s move ledger. Moves nest in frames: root, a BAR as bar:<id>, and legacy (moves logged before the '
    + 'rules, composted). `next` is wakeUp, openUp, cleanUp, growUp, showUp, returned (the frame\'s Show Up is picked: open a '
    + 'child frame) or composted; `needs` names the fields and `call` names the tools to call, in order. `frames` lists every frame with its parent and status. '
    + '`log_move` and `create_custom_bar` refuse a record out of order. `late` names moves logged after building began, `audit` each move whose receipt has gaps, and `simulated` an Open Up no person took part in. `workFrame` is the latest receipt and grants nothing. Optional `claims` checks exact proposed must-statements against the move, ticket or work source without making a new gate. Read only. Shapes: schemas/moves/.',
  inputSchema: {
    type: 'object',
    properties: {
      ticket: { type: 'string', description: 'The ticket id.' },
      frame: { type: 'string', description: 'The frame to answer for: root (the default), legacy, or bar:<id>.' },
      claims: { type: 'array', description: 'Optional proposed must-statements to source-check, each copied exactly from its own scope. Unsupported text is a proposal, never a move gate.', items: { type: 'object', properties: { scope: { type: 'string', enum: ['move', 'ticket', 'work'] }, text: { type: 'string' } }, required: ['scope', 'text'] } },
    },
    required: ['ticket'],
  },
  annotations: { readOnlyHint: true },
}

/**
 * Terminal attribution reconciliation: the historical read of a done or failed ticket. It joins the tools list beside
 * next_move through withMoveBarTools, and is dispatched by loop-tools.ts. It writes only a context receipt.
 */
export const RECONCILE_TERMINAL_TOOL = {
  name: 'reconcile_terminal_attribution',
  title: 'Reconcile a finished ticket',
  description: 'Reconcile a done or failed ticket\'s campaign and goal attribution and write one repeat-safe receipt. It claims, '
    + 'reopens and awards nothing.',
  inputSchema: {
    type: 'object',
    properties: {
      ticketId: { type: 'string', description: 'The done or failed ticket to reconcile.' },
    },
    required: ['ticketId'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

/**
 * The practice witness ties a claim's move to the move record its worker logged, so next_move answers one state for both.
 * projectWorkFrame (move-log.ts) reads it from the work_advance receipt and the claim's move; this is its only writer.
 * The server writes it: the newest record of the same move on the ticket that log_move signed with this claim. A witness a
 * client sends is dropped, and a move with no signed record gets none. It informs; it grants nothing (authority stays none).
 */
export type PracticeWitness = {
  version: 1; policy: 'practice'; intent: 'same-move'; ticket: string; frame: string; docId: string; saveId: string
}
export type SignedSave = { docId: string; saveId: string; data: unknown }

export function practiceWitnessFor(ticket: string, claimId: string, move: Move, saves: SignedSave[]): PracticeWitness | null {
  const own = ticket.trim().replace(/^ticket:/, '')
  for (const s of [...saves].reverse()) {
    const p = (s.data && typeof s.data === 'object' ? (s.data as { provenance?: Record<string, unknown> }).provenance : null) ?? null
    const record = ledgerEntry(s.data)
    if (!p || !record || record.legacy || p.claimId !== claimId || record.move !== move) continue
    if (String(p.ticket ?? '').replace(/^ticket:/, '').toLowerCase() !== own.toLowerCase()) continue
    const frame = frameOf(record)
    if (frame === LEGACY_FRAME) continue
    return { version: 1, policy: 'practice', intent: 'same-move', ticket: own, frame, docId: s.docId, saveId: s.saveId }
  }
  return null
}

/** Read the ticket's move records, oldest first, with their saves, and answer the witness for this claim's open move. */
export async function readPracticeWitness(db: PrismaClient, claimId: string): Promise<PracticeWitness | null> {
  const open = await db.workLoopMove.findFirst({ where: { claimId, status: 'open' }, select: { ticketId: true, move: true } })
  const move = open ? moveKey(open.move) : null
  if (!open || !move) return null
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { startsWith: ledgerPrefix(open.ticketId) } },
    orderBy: { receivedAt: 'asc' }, select: { docId: true, saveId: true }, take: 500,
  })
  if (!heads.length) return null
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  return practiceWitnessFor(open.ticketId, claimId, move, heads.map(h => ({ ...h, data: byId.get(h.saveId) })))
}

/** A client's evidence with any practiceWitness it sent taken out, and the server's witness put in when there is one. */
export function withPracticeWitness(evidence: unknown, witness: PracticeWitness | null): Record<string, unknown> | undefined {
  const sent = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? { ...(evidence as Record<string, unknown>) } : {}
  delete sent.practiceWitness
  if (witness) sent.practiceWitness = witness
  return Object.keys(sent).length ? sent : (evidence === undefined ? undefined : sent)
}

/**
 * The calls that make the next move, in order: its BAR, then its record. The engine names the tool when it is needed, so
 * a client does not search the whole tool list for it. A client keeps the list it read when it connected, so a tool
 * named in the answer reaches a running chat; a list that changed by stage would not.
 */
/** An agent's Open Up as log_move takes it. The list publishes this shape in words only (move-bar-tools.ts), so the chat gets it here. */
export const OPEN_UP_EXAMPLE = {
  how: 'Call log_move with dry: true first. It rolls, and names the q2 and q4 feelings under `rolled` even when it refuses the placeholders. Put those two in q5, then call with dry: false. With roll: true, leave q2 and q4 out. The campaign is a ticket, record, BAR or goal the board holds. Where a person answered or chose, say by: person with the source.',
  args: {
    roll: true,
    unpacking: {
      q1: { answer: 'What to create.', sources: ['ticket:<id>'] },
      q3: { answer: 'What is true now.', sources: ['<file or record>'] },
      q5: [
        { feeling: '<q2 rolled>', logic: 'What would have to be true to feel this.', simulated: true },
        { feeling: '<q4 rolled>', logic: 'What would have to be true to feel this.', simulated: true },
      ],
      q6: { answer: 'Reservations.', simulated: true },
    },
    plot: { domain: 'SKILLFUL_ORGANIZING', campaign: '<campaign id>' },
    options: [{ option: 'One way to do it.', state: 'chosen', why: 'Why this one.' }, { option: 'Another way.', state: 'folded', why: 'Why not.' }],
    chosenBy: { by: 'agent' },
    answeredBy: { q1: { by: 'agent' }, q3: { by: 'record' } },
  },
}

export function callsFor(ticket: string, answer: NextMove): { tool: string; args: Record<string, string> }[] {
  if (answer.next === 'returned' || answer.next === 'composted') return []
  const frame: Record<string, string> = answer.frame === ROOT_FRAME ? {} : { frame: answer.frame }
  return [
    { tool: 'create_custom_bar', args: { moveType: answer.next, ticket, ...frame } },
    { tool: 'log_move', args: { move: answer.next, ticket, ...frame } },
  ]
}

export const LOOP_TOOLS = [
  {
    name: 'work_begin',
    title: 'Begin a chat session and claim a ticket',
    description: 'Start a per-chat work session, take one lane slot, claim one ready ticket, and open Wake Up. A lane token works only its own lane; a council token or signed-in operator session works lanes it already has rights in; the ChatGPT and Claude Team lanes keep their own allowlists. Freebuff and FreeMilk are attended pull lanes: always open, no heartbeat needed. ' + LANE_SLOT_RULE + ' A chat holds one live claim. A lane at its ceiling or a reported usage limit refuses with no_slots_available and says why, who holds claims and when a slot frees. Returns the private sessionKey, claim id, fencing token, context, ticket contract, open move and live slots. Call again with sessionKey within the 30-minute lease to resume and renew the claim.',
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'string', description: "The ready ticket to claim; the lane's oldest if omitted." },
        lane: { type: 'string', description: 'The lane to claim from, e.g. claude. Optional with ticketId.' },
        by: { type: 'string', description: 'A short name for this chat or agent, kept on the session and receipts.' },
        worker: { type: 'string', description: 'Required: the named worker, e.g. Tiller; a used name brings him back. Log his moves as agent.' },
        summoner: { type: 'string', description: 'Who called him; by if omitted.' },
        sessionKey: { type: 'string', description: 'Resume this chat session and return its live claim.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'work_advance',
    title: 'Finish the open move and open the next stage',
    description: 'Record what the open move found or did and open the next basic move. Clean Up and Grow Up can be skipped with a reason in skips, only ahead of the open move and never past a stage still open; Wake Up, Open Up and Show Up are never skipped. Show Up stays open and closes only through work_finish. Advancing renews the claim heartbeat; a lapsed heartbeat frees the lane slot.',
    inputSchema: {
      type: 'object',
      properties: {
        ...loopSchema,
        summary: { type: 'string', description: 'What this move found or did.' },
        exemptions: {
          type: 'array',
          description: 'On Wake Up or Open Up only: exempt Clean Up or Grow Up with a reason.',
          items: {
            type: 'object',
            properties: { move: { type: 'string', enum: ['cleanUp', 'growUp'] }, reason: { type: 'string' } },
            required: ['move', 'reason'],
          },
        },
        skips: { type: 'array', description: 'Clean Up or Grow Up moves to skip now, each with its reason. An exemption Wake Up or Open Up recorded is kept beside it.', items: reasonMove },
        evidence: { type: 'object', description: 'Optional. `made: [{ title, href }]` lists what it handed over.' },
      },
      required: ['sessionKey', 'claimId', 'fencingToken', 'summary'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'work_finish',
    title: 'Show Up and close the ticket',
    description: 'Close the claimed ticket through Show Up: a summary and a check (command, exit) or https link; frees the lane slot. Then call show_look with `closingRead.id`. A repeat returns the first receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        ...loopSchema,
        summary: { type: 'string', description: 'What the aligned action did.' },
        read: { type: 'object', description: '{feeling, strength 0-5, why}' },
        leftovers: { type: 'array', items: { type: 'object' }, description: 'What is not done (unchecked, unmerged, undeployed too): {ticket: id}, {question: row id}, or one {none: reason}.' },
        evidence: {
          type: 'object',
          description: 'A check result or an https link.',
          properties: {
            check: {
              type: 'object',
              properties: { command: { type: 'string' }, exit: { type: 'integer' } },
              required: ['command', 'exit'],
            },
            url: { type: 'string' },
          },
        },
      },
      required: ['sessionKey', 'claimId', 'fencingToken', 'summary', 'evidence', 'leftovers'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'work_release',
    title: 'Release the claim and free the slot',
    description: 'Give the claimed ticket back to its lane and free its lane slot. The fence must hold. A ticket released after repeated claims rests held. A repeat returns the first receipt. Needs an `exit`; without one, do the next move.',
    inputSchema: {
      type: 'object',
      properties: {
        ...loopSchema,
        exit: { type: 'string', enum: [...EXITS], description: 'no-energy (say why in reason), next-move (it is not yours; needs waitsOn) or no-plots (no ready ticket beside this work).' },
        reason: { type: 'string', description: 'Kept on the ticket and receipt.' },
        waitsOn: { type: 'array', items: { type: 'string' }, description: 'What the ticket waits on, as ticket:, record:, row: or goal: ids.' },
      },
      required: ['sessionKey', 'claimId', 'fencingToken', 'exit'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const

export const LOOP_READ_TOOLS = [
  {
    name: 'loop_status',
    title: 'Where each open loop stands',
    description: 'Open work loops, one line each: stage, stages done, minutes. `by` (your work_begin name) finds yours; with none, `equip` names the ticket to pick up. Say the line. Read only.',
    inputSchema: { type: 'object', properties: { by: { type: 'string' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'loop_velocity',
    title: 'How fast loops are moving',
    description: 'Loops started, finished, dropped and open over `days` (default 14), with minutes to close and per stage. `gate`: chats refused or sent back, by day. Read only.',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 90 }, lane: { type: 'string' } } },
    annotations: { readOnlyHint: true },
  },
] as const

const LOOP_TOOL_NAMES = new Set<string>([...LOOP_TOOLS.map(t => t.name), ...LOOP_READ_TOOLS.map(t => t.name), NEXT_MOVE_TOOL.name, RECONCILE_TERMINAL_TOOL.name])

export async function callLoopMcpTool(
  name: string, args: Record<string, unknown>, who: LoopWho, db: PrismaClient,
): Promise<Result | null> {
  if (!LOOP_TOOL_NAMES.has(name)) return null
  // Research titles go only to callers who may search the research themselves: a member or newcomer connection gets no recall.
  const mayRecall = who.via !== 'oauth' || who.access === 'admin'
  const recallFor = async (title?: string | null) => (mayRecall && title
    ? recall(title, (q, limit, offset) => findResearch(q, limit, offset, db)) : null)
  if (name === 'reconcile_terminal_attribution') {
    const ticketId = typeof args.ticketId === 'string' ? args.ticketId.trim().replace(/^ticket:/, '') : ''
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(ticketId))
      return out({ board: 'council', ok: false, error: 'reconcile_terminal_attribution needs ticketId: the ticket id' }, true)
    const r = await reconcileTerminalAttribution(db, { ticketId, now: new Date(), owners: goalOwners(), tool: name })
    return out(r, !r.ok)
  }
  if (name === 'loop_status') {
    const by = typeof args.by === 'string' && args.by.trim() ? args.by.trim() : undefined
    const loops = await openLoops(db, by)
    const equip = by && !loops.length ? await equipFor(db, by) : null
    return out({ board: 'council', loops, ...(equip ? { equip } : {}), ...(loops.length ? {} : { line: by ? `No open loop for ${by}.` : 'No loop is open.' }) })
  }
  if (name === 'loop_velocity') {
    const speed = await velocity(db, { days: typeof args.days === 'number' ? args.days : undefined,
      lane: typeof args.lane === 'string' && args.lane.trim() ? args.lane.trim() : undefined })
    return out({ board: 'council', ...speed, gate: await gateDays(db, speed.days) })
  }
  if (name === 'next_move') {
    const ticket = typeof args.ticket === 'string' ? args.ticket.trim().replace(/^ticket:/, '') : ''
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(ticket)) return out({ board: 'council', ok: false, error: 'next_move needs ticket: the ticket id' }, true)
    const t = await db.workTicket.findUnique({ where: { id: ticket }, select: { id: true, lane: true, basis: true, brief: true, title: true } })
    if (!t || t.lane === EXECUTION_LANE) return out({ board: 'council', ok: false, error: `next_move: ${ticket} is not a ticket the store holds` }, true)
    const witnesses = await readLedgerWitnesses(db as unknown as LedgerDb, ticket)
    const ledger = witnesses.map(w => w.record)
    // Only the latest completed native receipt is projected; it does not assert current claim ownership.
    const receipt = await db.workLoopReceipt.findFirst({
      where: { ticketId: ticket, kind: { in: ['move', 'finish'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, ticketId: true, claimId: true, sessionId: true, moveId: true, kind: true, tool: true, evidence: true },
    })
    const native = receipt?.moveId ? await db.workLoopMove.findUnique({
      where: { id: receipt.moveId },
      select: { id: true, ticketId: true, claimId: true, move: true, status: true, evidence: true },
    }) : null
    const claim = receipt ? await db.workLoopClaim.findUnique({
      where: { id: receipt.claimId }, select: { id: true, ticketId: true, sessionId: true },
    }) : null
    const frame = typeof args.frame === 'string' && args.frame.trim() ? args.frame.trim() : ROOT_FRAME
    const answer = nextMove(ledger, frame)
    const done = contractOf(t.basis, t.brief ?? '').done ?? ''
    if (args.claims !== undefined && (!Array.isArray(args.claims) || args.claims.some(c => !c || typeof c !== 'object' || !['move', 'ticket', 'work'].includes((c as { scope?: unknown }).scope as string) || typeof (c as { text?: unknown }).text !== 'string'))) return out({ board: 'council', ok: false, error: 'claims need { scope: move | ticket | work, text: exact source wording }' }, true)
    const requirementSources = { move: { source: 'next_move.needs', needs: answer.needs }, ticket: { source: 'ticket.contract.done', applies: 'ticket acceptance', done }, work: { source: 'work_finish.evidence', applies: 'claim closure', alternative: WORK_FINISH_EVIDENCE[0] } }
    const claimQualification = args.claims === undefined ? undefined : qualifyRequirementClaims({ moveNeeds: answer.needs, ticketDone: done }, args.claims as RequirementClaim[])
    const late = lateMoves(ledger, frame)
    const verifiedInterviews = await verifiedInterviewsForAudit(ledger, frame, ticket, {
      // Read the retained witness from this invocation's database, not the process-global board store.
      latestDoc: async (board, collection, docId) => {
        const row = await db.boardSave.findFirst({
          where: { board, collection, docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true },
        })
        return row?.data ?? null
      },
      // Only a retained kit witness needs server-only live storage.
      readKitFile: async path => (await import('@/lib/live/store')).readKitFile(path),
    })
    const audit = auditFrame(ledger, frame, verifiedInterviews)
    const charges = await readOpenChargeBars(db as unknown as LedgerDb, ticket).catch(() => [])
    const dealt = charges.map(c => ({ chargeBar: c.id, charge: c.charge, hand: handForCharge(c.charge) })).filter(c => c.hand)
    const hand = dealt[0]?.hand ?? null
    const known = answer.next === 'wakeUp' ? await recallFor(t.title) : null
    return out({ board: 'council', ticket, ...answer, requirementSources, ...(claimQualification ? { claimQualification } : {}), call: callsFor(ticket, answer), ...(answer.next === 'openUp' ? { example: OPEN_UP_EXAMPLE } : {}), frames: framesOf(ledger), ...(late.length ? { late } : {}),
      ...(audit.gaps.length ? { audit: audit.gaps } : {}), ...(audit.simulated ? { simulated: SIMULATED_OPEN_UP } : {}),
      ...(hand ? { hand, handMoves: hand.moves, charges: dealt.map(c => ({ chargeBar: c.chargeBar, vector: c.charge.vector, emotion: c.charge.emotion ?? null, element: c.hand!.element })) } : {}),
      ...(known ? { recall: known } : {}),
      workFrame: projectWorkFrame(ticket, frame, witnesses, receipt, native, claim) })
  }
  const common = { claimId: String(args.claimId ?? ''), fencingToken: typeof args.fencingToken === 'number' ? args.fencingToken : Number.NaN }
  // A release may name what the ticket waits on; the link is stored once the release lands (waits-on.ts).
  const waits = name === 'work_release' ? await resolveWaits(db, '', args.waitsOn) : { nodes: [] as string[] }
  if ('error' in waits) return out({ board: 'council', ok: false, status: 400, code: 'bad-waits-on', error: waits.error }, true)
  // A tool is put down only in one of the three exits.
  const down = name === 'work_release' ? await putDown(db, { exit: args.exit, reason: args.reason, waits: waits.nodes, claimId: common.claimId }) : null
  if (down && !down.ok) return out({ board: 'council', ok: false, status: 400, code: 'exit-required', error: down.error }, true)
  const r = await (async () => {
    try {
    if (name === 'work_begin') {
      // The named-worker gate: a new claim names its worker. A resumed session keeps the worker its claim already has.
      const named = typeof args.worker === 'string' && args.worker.trim()
      if (!named && typeof args.sessionKey !== 'string') {
        const ticketId = typeof args.ticketId === 'string' ? args.ticketId.trim() : undefined
        const fitting = await fittingWorkers(db, ticketId)
        return { ok: false as const, status: 400, code: 'worker-required', error: workerRequired(fitting), details: { fitting } }
      }
      return beginLoopWork(db, {
        who,
        ticketId: typeof args.ticketId === 'string' ? args.ticketId : undefined,
        lane: typeof args.lane === 'string' ? args.lane : undefined,
        by: typeof args.by === 'string' ? args.by : undefined,
        worker: typeof args.worker === 'string' ? args.worker : undefined,
        summoner: typeof args.summoner === 'string' ? args.summoner : undefined,
        sessionKey: typeof args.sessionKey === 'string' ? args.sessionKey : undefined,
      })
    }
    if (name === 'work_advance') {
      // The witness is read before the advance and written with it, onto the claim's move and the receipt, in one transaction.
      const witness = common.claimId ? await readPracticeWitness(db, common.claimId).catch(() => null) : null
      return advanceLoopWork(db, {
        ...common, who, sessionKey: String(args.sessionKey ?? ''), summary: String(args.summary ?? ''),
        exemptions: args.exemptions, skips: args.skips, evidence: withPracticeWitness(args.evidence, witness),
      })
    }
    if (name === 'work_finish') {
      // The claim names the ticket; a claim that is not there is refused by finishLoopWork in its own words.
      const claim = await db.workLoopClaim.findUnique({ where: { id: common.claimId }, select: { ticketId: true } })
      const left = claim ? await parseLeftovers(db, claim.ticketId, args.leftovers) : null
      if (left && 'error' in left) return { ok: false as const, status: 400, code: 'leftovers-required', error: left.error, details: undefined }
      const summary = String(args.summary ?? '').trim()
      return finishLoopWork(db, {
        ...common, who, sessionKey: String(args.sessionKey ?? ''), evidence: args.evidence,
        summary: left && summary ? withLeftovers(summary, left.line, 1500) : summary,
      })
    }
    return releaseLoopWork(db, {
      ...common, who, sessionKey: String(args.sessionKey ?? ''), reason: typeof args.reason === 'string' ? args.reason : undefined,
      exit: down?.ok ? down.exit : undefined,
    })
    } catch (e) {
      const code = (e as { code?: string } | null)?.code
      if (code === 'P2002' || code === 'P2034')
        return { ok: false as const, status: 409, code: 'conflict', error: 'another write changed the same claim or receipt; read the claim state and retry' }
      throw e
    }
  })()
  if (r.ok && waits.nodes.length && 'ticket' in r && r.ticket) {
    const id = (r.ticket as { id: string }).id
    await linkBlockers(db, id, waits.nodes.filter(n => n !== `ticket:${id}`))
  }
  if (!r.ok) return out({ board: 'council', ok: false, code: r.code, status: r.status, error: r.error, ...(r.details ?? {}) }, true)
  // Every answer says where the chat is now; a close also runs the doctor. Neither can fail the call that just landed.
  const claimId = (r as { claim?: { id?: string } }).claim?.id ?? common.claimId
  const loop = claimId ? await claimPosition(db, claimId).catch(() => null) : null
  const doctor = name === 'work_finish' && !(r as { alreadyDone?: boolean }).alreadyDone && loop
    ? await (await import('@/lib/board/doctor')).doctorAfterClose(db, loop.ticketId) : null
  // Every finished loop asks him how it landed, and the words come back here so the chat shows them.
  const closingRead = name === 'work_finish' && !(r as { alreadyDone?: boolean }).alreadyDone && loop
    ? await (await import('@/lib/board/closing-read-db')).askClosingRead(db, loop.ticketId, String(args.summary ?? ''), 'closing-read',
      args.read as Proposed | undefined) : null
  // A returning worker is handed his own earlier work, so he can build on it. The claim has landed: a failed read cannot undo it.
  const called = (r as { worker?: { name: string } }).worker
  const card = called ? await readWorkerCard(db, called.name).catch(() => null) : null
  const earlier = card?.visits.filter(v => v.claimId !== claimId).slice(0, 5)
    .map(v => ({ ticket: v.ticketId, title: v.title, at: v.at.toISOString(), moves: v.moves }))
  const begun = name === 'work_begin' ? (r as { ticket?: { title?: string } }).ticket?.title : undefined
  const known = await recallFor(begun)
  return out({ ...r, ...(known ? { recall: known } : {}), ...(called ? { card: workerHref(called.name), earlier: earlier ?? 'could not be read; open his card', ...(card ? { lines: card.lines } : {}) } : {}), ...(loop ? { loop } : {}), ...(doctor ? { doctor } : {}), ...(closingRead ? { closingRead } : {}) })
}
