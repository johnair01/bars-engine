/**
 * The Emotional Alchemy d20, rolled on the server inside the native move operation (log_move with `roll: true`).
 *
 * Wendell, 2026-12-21 (record agent-first-ea-d20-native-roll-author-ruling-001): "We don't need a separate tool but the
 * MCP does need to make these rolls because this is something players will do when they unlock this feature agents
 * are using it first." Ticket cmxurggdp021r9o99fhcdax0h holds the contract:
 *
 * - Two rolls per Open Up frame, drawn with node:crypto.randomInt on the server and no seed. The first is the desired
 *   roll (its destination word is the simulated q2); the second is the present roll (its source word's dissatisfied
 *   state is the simulated q4). The mapping is charges-from-rolls.ts (board row ou-roll-to-vectors-1).
 * - The faces are the pinned file (dice/ea-d20-faces.ts, SHA-256 KNOWN_DICE.d20). A mismatch refuses every roll.
 * - Each roll is a stored receipt record, `ea-roll-<ticket>-<frame>-openup-<1|2>`, carrying die, faceId, dieSha, method,
 *   result, actor, move and ticket. A second request for the same ticket and frame replays the stored receipts; a third
 *   roll is refused; nothing is ever re-rolled or deleted. A transaction-scoped advisory lock makes two racing callers
 *   land on one pair of receipts.
 * - A roll mints nothing and awards nothing. Only the board owner awards a vibeulon (pendingAward).
 * - q4 is a felt dissatisfaction, never the conditions: q3 (current reality) keeps the conditions and is never rolled.
 */
import { createHash, randomInt } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { D20_FACES_JSON } from './dice/ea-d20-faces'
import { KNOWN_DICE, type Roll } from './move-rules'
import { chargesFromRolls, type DieWord, type RolledCharges } from './charges-from-rolls'
import { sessionWrite } from './session-write'

export const D20_SHA = createHash('sha256').update(D20_FACES_JSON, 'utf8').digest('hex')
export const ROLL_METHOD = 'server node:crypto.randomInt(0, 20); no seed; not replayable by design'
export const MAX_ROLLS = 2
const ROLE = { 1: 'desired', 2: 'present' } as const
type Ordinal = 1 | 2

interface Face { id: string; face: number; move: string; grammar: [DieWord, DieWord, DieWord]; title: string }
export const D20_FACES: Face[] = JSON.parse(D20_FACES_JSON)

export interface RollReceipt {
  receiptId: string
  die: 'd20'; faceId: string; face: number; dieSha: string; method: string
  result: { grammar: [DieWord, DieWord, DieWord] }
  ordinal: Ordinal; role: 'desired' | 'present'
  /** What the roll answers, read emotionally: q2 a satisfied feeling, q4 a dissatisfied feeling. Never q3's conditions. */
  interpretation: { question: 'q2' | 'q4'; feeling: string; channel: string; state: 'satisfied' | 'dissatisfied'; fromWord: DieWord }
  simulated: true
  actor: 'agent' | 'person'; roller: string; move: 'openUp'; ticket: string; frame: string; at: string
  award: 'none'
}

export type RollOutcome =
  | { ok: true; receipts: [RollReceipt, RollReceipt]; rolls: [Roll, Roll]; charges: RolledCharges; replayed: boolean }
  | { ok: false; error: string }

const frameSlug = (frame: string) => frame.replace(/[^A-Za-z0-9_-]/g, '-')
export const rollDocId = (ticket: string, frame: string, ordinal: number) => `ea-roll-${ticket}-${frameSlug(frame)}-openup-${ordinal}`

export function rollOf(r: Pick<RollReceipt, 'faceId' | 'dieSha' | 'method' | 'result'>): Roll {
  return { die: 'd20', faceId: r.faceId, dieSha: r.dieSha, method: r.method, result: { grammar: r.result.grammar } }
}

function interpret(face: Face, ordinal: Ordinal): RollReceipt['interpretation'] {
  const c = chargesFromRolls(face, face)
  return ordinal === 1
    ? { question: 'q2', feeling: c.q2.feeling, channel: c.q2.channel, state: 'satisfied', fromWord: c.q2.fromWord }
    : { question: 'q4', feeling: c.q4.feeling, channel: c.q4.channel, state: 'dissatisfied', fromWord: c.q4.fromWord }
}

export function buildReceipt(index: number, ordinal: Ordinal, ctx: { ticket: string; frame: string; actor: 'agent' | 'person'; roller: string; at: string }): RollReceipt {
  const face = D20_FACES[index]
  if (!face) throw new Error(`no d20 face at index ${index}`)
  return {
    receiptId: rollDocId(ctx.ticket, ctx.frame, ordinal), die: 'd20', faceId: face.id, face: face.face, dieSha: D20_SHA,
    method: ROLL_METHOD, result: { grammar: [...face.grammar] as Face['grammar'] }, ordinal, role: ROLE[ordinal],
    interpretation: interpret(face, ordinal), simulated: true,
    actor: ctx.actor, roller: ctx.roller, move: 'openUp', ticket: ctx.ticket, frame: ctx.frame, at: ctx.at, award: 'none',
  }
}

function receiptDoc(r: RollReceipt) {
  return {
    collection: 'records', docId: r.receiptId, data: {
      kind: 'research', status: 'rolled', path: `board/rolls/${r.receiptId}.json`,
      title: `EA d20 ${r.role} roll: ticket ${r.ticket}`, body: JSON.stringify(r, null, 2),
      links: [{ to: `ticket:${r.ticket}`, kind: 'cites' }], provenance: { ticket: `ticket:${r.ticket}`, roll: r },
    },
  }
}

/** The die is the pinned one, or nothing rolls. */
export function dieRefusal(): string | null {
  if (D20_SHA !== KNOWN_DICE.d20) return `the d20 faces file hashes to ${D20_SHA}, not the pinned ${KNOWN_DICE.d20}; no roll`
  if (D20_FACES.length !== 20) return `the d20 faces file holds ${D20_FACES.length} faces, not 20; no roll`
  return null
}

/**
 * Who may ask the server to roll. Agents first (the ruling's agent-first order); a person only once unlocked, by
 * player id in EA_ROLL_PLAYERS (comma-separated). DESIGN CHOICE: the unlock list is an environment allowlist until the
 * game names its own unlock; it is the same contract and the same receipts either way.
 */
export function rollGate(actor: 'agent' | 'person', playerId: string | undefined, env: Record<string, string | undefined> = process.env): string | null {
  if (actor === 'agent') return null
  const unlocked = (env.EA_ROLL_PLAYERS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (playerId && unlocked.includes(playerId)) return null
  return 'the EA d20 roll is not unlocked for this player yet; agents roll first, and a player rolls once unlocked'
}

type RollDb = Pick<PrismaClient, '$transaction'>
type TxDb = Pick<PrismaClient, 'boardSave' | '$executeRaw'>

async function stored(tx: TxDb, docId: string): Promise<RollReceipt | null> {
  // The first save is the roll. A later save under the same id never changes what was rolled.
  const first = await tx.boardSave.findFirst({
    where: { board: 'council', collection: 'records', docId }, orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], select: { data: true },
  })
  const r = (first?.data as { provenance?: { roll?: RollReceipt } } | null)?.provenance?.roll
  return r && r.receiptId === docId ? r : null
}

/**
 * Roll, or replay, the two Open Up rolls for one ticket and frame. `ordinals` beyond MAX_ROLLS are refused (the third
 * roll); `draw` is the secure source and is replaced only in tests.
 */
export async function rollOpenUp(db: RollDb, input: {
  ticket: string; frame: string; actor: 'agent' | 'person'; roller: string; source: string; now?: Date
  ordinal?: number; draw?: () => number
  /** Why this caller may not make a new draw (rollGate). Stored receipts still replay, so a person can answer over them. */
  locked?: string | null
}): Promise<RollOutcome> {
  const refused = dieRefusal()
  if (refused) return { ok: false, error: refused }
  if (input.ordinal !== undefined && (input.ordinal < 1 || input.ordinal > MAX_ROLLS))
    return { ok: false, error: `an Open Up takes ${MAX_ROLLS} rolls, desired then present; roll ${input.ordinal} is refused` }
  const draw = input.draw ?? (() => randomInt(0, 20))
  const at = (input.now ?? new Date()).toISOString()
  return await db.$transaction(async (raw) => {
    const tx = raw as unknown as TxDb
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ea-roll:${input.ticket}:${input.frame}`}, 0))`
    const receipts: RollReceipt[] = []
    let replayed = true
    for (const ordinal of [1, 2] as const) {
      const docId = rollDocId(input.ticket, input.frame, ordinal)
      const have = await stored(tx, docId)
      if (have) { receipts.push(have); continue }
      if (input.locked) return { ok: false as const, error: input.locked }
      replayed = false
      const r = buildReceipt(draw(), ordinal, { ticket: input.ticket, frame: input.frame, actor: input.actor, roller: input.roller, at })
      const w = await sessionWrite(tx, [receiptDoc(r)], false, undefined, undefined, input.source)
      if (w.refused.length) throw new Error(`roll receipt not stored: ${w.refused.join('; ')}`)
      receipts.push(r)
    }
    const pair = receipts as [RollReceipt, RollReceipt]
    return { ok: true as const, receipts: pair, rolls: [rollOf(pair[0]), rollOf(pair[1])], replayed,
      charges: chargesFromRolls(pair[0].result, pair[1].result) }
  })
}

export const receiptDocs = (receipts: RollReceipt[]) => receipts.map(receiptDoc)

/**
 * Put the server's rolls into a move record. The record's rolls are the receipts' rolls. A question with no charge gets
 * the rolled feeling, simulated. A person's own (reported) answer beside a rolled one keeps the rolled line, marked
 * superseded: it is struck through, kept and mints nothing.
 */
export function withServerRolls(args: Record<string, unknown>, outcome: Extract<RollOutcome, { ok: true }>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args, rolls: outcome.rolls }
  const u = args.unpacking
  if (!u || typeof u !== 'object') return out
  const unpacking = { ...(u as Record<string, unknown>) }
  for (const [q, charge] of [['q2', outcome.charges.q2], ['q4', outcome.charges.q4]] as const) {
    const list = Array.isArray(unpacking[q]) ? (unpacking[q] as Record<string, unknown>[]) : []
    const reported = list.some(c => c?.origin === 'reported')
    const hasRolled = list.some(c => c?.origin === 'rolled')
    const next = hasRolled ? list : [...list, { feeling: charge.feeling, origin: 'rolled' }]
    unpacking[q] = next.map(c => c?.origin === 'rolled' && reported ? { ...c, superseded: true } : c)
  }
  out.unpacking = unpacking
  if (Object.values(unpacking).some(v => Array.isArray(v) && v.some(c => (c as { superseded?: boolean })?.superseded)))
    delete out.proposedVibeulons
  return out
}

/**
 * The ids of the receipts already stored for a ticket's frame, in roll order: what an Open Up BAR carries and cites.
 * Read only; it never rolls.
 */
export async function storedReceiptIds(db: Pick<PrismaClient, 'boardDocHead'>, ticket: string, frame: string): Promise<string[]> {
  const ids = [1, 2].map(n => rollDocId(ticket, frame, n))
  const heads = await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records', docId: { in: ids } }, select: { docId: true } })
  return ids.filter(id => heads.some(h => h.docId === id))
}

/** What log_move shows of a roll, so an agent can write q5 for the rolled feelings before the live call. */
export function rollView(outcome: Extract<RollOutcome, { ok: true }>) {
  return {
    replayed: outcome.replayed,
    receipts: outcome.receipts.map(r => ({ receiptId: r.receiptId, role: r.role, faceId: r.faceId, grammar: r.result.grammar,
      question: r.interpretation.question, feeling: r.interpretation.feeling, state: r.interpretation.state })),
    q2: outcome.charges.q2.feeling, q4: outcome.charges.q4.feeling,
    note: 'Simulated charges from two server rolls. q3 keeps the conditions; the rolls name feelings only. A roll mints nothing.',
  }
}

