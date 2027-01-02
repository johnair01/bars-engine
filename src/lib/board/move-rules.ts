/**
 * @file The one rule module for the five basic moves (NPG-15). What each move record must carry, and the order the
 * moves keep, as plain functions: `checkMove(ledger, record, ctx)` and `nextMove(ledger)`. Pure: no database.
 *
 * Sources: docs/move-protocol.md; work packet records/new-player-graph-npg-15; Wendell's rulings on board rows
 * `ou-agent-minimum-1` (Open Up carries all six unpacking questions) and `ou-roll-to-vectors-1` (two rolls fill an
 * agent's q2 and q4), both 2026-12-18; position `npg15-no-wake-skip` (Wake Up is never skipped); position
 * `ou-1490-yields` (PR #1490's work-loop rules take their move order from this module).
 *
 * Two policies, one module:
 * - `practice` (log_move, create_custom_bar, next_move): a record may pass over Clean Up or Grow Up by giving a reason
 *   on the record itself, and may go back to an earlier move before Show Up (the loop repeats until action happens).
 * - `fenced` (work_advance in src/lib/work/loop.ts, through loop-rules.ts planAfter): the claim's stages only move
 *   forward. Clean Up or Grow Up is skipped with a validated reason on the advance (Wendell, 2026-12-20: "A claim work
 *   loop can accept a validated skip reason with the appropriate conditions"): only those two, only ahead of the move
 *   just finished, never past a stage still open, never Wake Up, Open Up or Show Up. An exemption Wake Up or Open Up
 *   recorded earlier is kept on the skipped stage. The lease and fencing stay apart from the practice ledger.
 *
 * Frames (NPG-15b, Wendell 2026-12-20, after records living-binding-move-as-recursive-creation-wake-001 and
 * living-binding-recursive-turns-wake-001): a move is logged inside the frame of the creation it serves. A ticket's
 * frames are `root`, any BAR as `bar:<id>`, and `legacy`. A Show Up returns its own frame to its parent; it never closes
 * the ticket, and a child frame returning never completes its parent. Further work after a Show Up opens a child frame
 * (`frame` and `parentFrame`). Move records written before these rules are read through an upcaster (move-log.ts
 * `ledgerEntry`) into the composted frame `legacy`: kept in the store as they are, never written to, never closing the
 * root, and cited by the root frame's first Wake Up (Wendell, 2026-12-14: worlds are composted, not destroyed).
 *
 * Mints nothing. `proposedVibeulons` on a rolled Open Up is kept on the record for the board owner; a dice-rolled charge
 * mints only after a verified simulation of an EA move (Wendell, 2026-12-14), and no worker awards vibeulons.
 */
import { z } from 'zod'
import { D20_FACES_JSON } from '@/lib/board/dice/ea-d20-faces'
import { chargesFromRolls, CHANNEL_OF_WORD, type DieWord } from '@/lib/board/charges-from-rolls'
import { ELEMENTS as EA_ELEMENTS, MOVES as EA_MOVES, elementOfFeeling, type Element as EAElement } from '@/lib/cultivation/contract'
import moveTable from '@/lib/quest-grammar/move-table.json'
import { MOVE_OUTPUTS_VERSION, outputOf } from '@/lib/allyship-deck/move-outputs'

export const MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
export type Move = (typeof MOVES)[number]
/** Never passed over: Wake Up (npg15-no-wake-skip), Open Up (ou-agent-minimum-1) and Show Up (it closes the work). */
export const MANDATORY_MOVES: readonly Move[] = ['wakeUp', 'openUp', 'showUp']
/** Passed over only with a reason (practice and fenced) or an exemption Wake Up or Open Up recorded (practice). */
export const PASSABLE_MOVES: readonly Move[] = ['cleanUp', 'growUp']
export const MOVE_LABEL: Record<Move, string> = {
  wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up',
}
/** Stamped on every record written under these rules. A move record without it predates them and is not in a ledger. */
export const MOVE_RULES_VERSION = 'npg-15/1'

/** The root frame of a ticket's moves, and the composted frame that old move records are read into. */
export const ROOT_FRAME = 'root'
export const LEGACY_FRAME = 'legacy'
/** What the root's first Wake Up cites when the ticket has composted moves. */
export const LEGACY_CITE = 'frame:legacy'

/** `wake_up`, `Wake Up`, `wake-up` and `wakeUp` all read as `wakeUp`. */
export function moveKey(raw: unknown): Move | null {
  const k = typeof raw === 'string' ? raw.replace(/[\s_-]+/g, '').toLowerCase() : ''
  return MOVES.find(m => m.toLowerCase() === k) ?? null
}

// ---- the die -------------------------------------------------------------------------------------------------------

/**
 * The Emotional Alchemy dice the record holds, by name, with the sha of their faces file. The d20 is PR #1323's
 * (src/lib/self-allyship/oracle/faces-001.json). No d12 exists yet; adding one is a new entry here, not a schema change.
 * A roll is checked by die sha and against the face it names: the id is on the die and the three words are that face's.
 * Replaying the face from the method's seed is not checked here.
 */
export const KNOWN_DICE: Record<string, string> = {
  d20: '21beb1168315f999fe8f01557b7ca579de31cd052278869b0a15d2e93f816adb',
}

const DIE_FACES: Record<string, Map<string, string>> = {
  d20: new Map((JSON.parse(D20_FACES_JSON) as { id: string; grammar: string[] }[]).map(f => [f.id, f.grammar.join(', ')])),
}

const DIE_WORDS = Object.keys(CHANNEL_OF_WORD) as [DieWord, ...DieWord[]]
const Text = (max: number) => z.string().trim().min(1).max(max)
const Sources = z.array(Text(300)).min(1).max(20)

export const RollSchema = z.object({
  die: Text(20).describe('Die, e.g. d20.'),
  faceId: Text(80).describe('Face ID.'),
  dieSha: z.string().regex(/^[a-f0-9]{64}$/).describe('Faces file SHA-256.'),
  method: Text(200).describe('Replay method, e.g. mulberry32 seed 5024ad43.'),
  result: z.object({
    grammar: z.tuple([z.enum(DIE_WORDS), z.enum(DIE_WORDS), z.enum(DIE_WORDS)])
      .describe('Grammar: source, mediator, destination.'),
  }),
})
export type Roll = z.infer<typeof RollSchema>

export const ChargeSchema = z.object({
  feeling: Text(60),
  origin: z.enum(['rolled', 'reported']).describe('rolled: dice; reported: person.'),
  superseded: z.boolean().optional()
    .describe('Person replaced rolled line: retain struck through; no q5 or mint.'),
})

export const UnpackingSchema = z.object({
  q1: z.object({ answer: Text(4000), sources: Sources }).describe('Desired experience?'),
  q2: z.array(ChargeSchema).min(1).max(5).describe('Desired satisfied feelings?'),
  q3: z.object({ answer: Text(4000), sources: Sources }).describe('Current reality?'),
  q4: z.array(ChargeSchema).min(1).max(5).describe('Present dissatisfied feelings?'),
  q5: z.array(z.object({ feeling: Text(60), logic: Text(2000), simulated: z.boolean().optional() })).min(1).max(10)
    .describe('Logic for every q2/q4 feeling: what must be true?'),
  q6: z.object({ answer: Text(4000), simulated: z.boolean().optional() })
    .describe('Reservations about the creation?'),
})

/** Alternative Open Up witness. The receiver verifies the owner attestation and exact interview provenance. */
export const OuroborosInterviewSchema = z.strictObject({
  sessionId: z.string().regex(/^interview_[A-Za-z0-9_-]{1,100}$/),
  statePath: z.string().regex(/^ouroboros-intake\/[A-Za-z0-9_-]{1,100}\/state\.json$/),
  stateSha: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int().min(1),
  approvalRecord: z.string().regex(/^[A-Za-z0-9_-]{3,200}$/),
  approvalBodySha: z.string().regex(/^[a-f0-9]{64}$/),
  goal: Text(4000),
  assent: Text(2000),
  decision: z.literal('approve'),
  artifactShown: z.literal(true),
})
/** A chat interview: his real answers record, saved charge-card feelings and approved goal record. */
export const ChatInterviewSchema = z.strictObject({
  source: z.literal('chat'),
  sessionId: z.string().regex(/^session_[A-Za-z0-9_-]{1,100}$/),
  answersRecord: z.string().regex(/^[A-Za-z0-9_-]{3,200}$/),
  answersBodySha: z.string().regex(/^[a-f0-9]{64}$/),
  chargeRow: z.string().regex(/^[A-Za-z0-9_-]{3,200}$/),
  reportedFeelings: z.array(z.object({ feeling: Text(60), strength: z.number().int().min(0).max(5) })).min(1).max(100),
  approvalRecord: z.string().regex(/^[A-Za-z0-9_-]{3,200}$/),
  approvalBodySha: z.string().regex(/^[a-f0-9]{64}$/),
  goal: Text(4000),
  assent: Text(2000),
  decision: z.literal('approve'),
  artifactShown: z.literal(true),
})
/** The agent chooses its own goal; the receiver verifies its existing authenticated claim. */
export const AgentOuroborosInterviewSchema = z.strictObject({
  source: z.literal('agent-ouroboros'),
  sessionId: z.string().regex(/^interview_[A-Za-z0-9_-]{1,100}$/),
  statePath: z.string().regex(/^ouroboros-intake\/[A-Za-z0-9_-]{1,100}\/state\.json$/),
  stateSha: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int().min(1),
  sourceRecord: z.string().regex(/^[A-Za-z0-9_-]{3,200}$/),
  actorPlayerId: z.string().regex(/^[A-Za-z0-9_-]{3,100}$/),
  goal: Text(4000),
  decision: z.literal('choose'),
})
export const InterviewSchema = z.union([OuroborosInterviewSchema, ChatInterviewSchema, AgentOuroborosInterviewSchema])
export const isAgentInterview = (w: z.infer<typeof InterviewSchema>): w is z.infer<typeof AgentOuroborosInterviewSchema> => 'source' in w && w.source === 'agent-ouroboros'
export type Interview = z.infer<typeof InterviewSchema>
export const isChatInterview = (w: Interview): w is z.infer<typeof ChatInterviewSchema> => 'source' in w && w.source === 'chat'

export const SkipSchema = z.object({ move: Text(20), reason: Text(500) })
export const ExemptionSchema = z.object({ move: Text(20), reason: Text(500) })

// ---- receipts: what a move leaves behind for the game to audit (ticket cmy4pqrjl0ug09o99bssmtcem) ------------------

/** The four allyship domains, as a BAR's allyshipDomain spells them. */
export const DOMAINS = ['GATHERING_RESOURCES', 'DIRECT_ACTION', 'RAISE_AWARENESS', 'SKILLFUL_ORGANIZING'] as const
export const FACES = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const
/** How far a Show Up reached, in order. A frame returns at the last one. */
export const STAGES = ['planted', 'watered', 'ripened', 'picked'] as const
export type Stage = (typeof STAGES)[number]
export const QUESTIONS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'] as const

/**
 * Who gave an answer. person: someone's own words, with `source` naming where they said it when an agent logs it for them.
 * record: the code or the store. roll: the dice. agent: the agent, simulated.
 */
export const GaveSchema = z.object({
  by: z.enum(['person', 'record', 'roll', 'agent']),
  source: Text(300).optional(),
})
export const PlotSchema = z.object({
  domain: z.enum(DOMAINS),
  campaign: Text(200).describe('A ticket, record, BAR or goal id the board holds.'),
})
export const OptionSchema = z.object({
  option: Text(500),
  state: z.enum(['offered', 'chosen', 'folded', 'parked']),
  why: Text(1000),
})
export const SocraticSchema = z.object({ question: Text(1000), answer: Text(4000), gave: GaveSchema })
export const FeedingSchema = z.object({
  face: z.enum(FACES),
  compost: Text(200).describe('The id of a Clean Up record or BAR.'),
  capability: Text(1000).describe('What can be done now that could not be done before.'),
  seen: Text(1000).optional().describe('How it worked on a case its maker had not used.'),
})

/** One move record: the move and what that move must carry. Fields a move does not use are ignored. */
/** A Clean Up clearance is evidence, never the obstruction's name. The trusted native receiver must attest the exact
 * four receipt IDs; caller-provided strings are only requests to verify, not authority. */
export const ClearanceSchema = z.object({
  blocked: Text(200),
  cleared: Text(200),
  compost: Text(200),
  recurrence: Text(200),
}).strict()
export type Clearance = z.infer<typeof ClearanceSchema>
export function clearanceErrors(record: Pick<MoveRecord, 'block' | 'clearance'>, verified?: Clearance): string[] {
  const proof = record.clearance
  if (!proof) return ['Clean Up requires clearance: the blocked action, its successful retry, owned usable compost, and recurrence check']
  if (new Set([proof.blocked, proof.cleared, proof.compost, proof.recurrence]).size !== 4)
    return ['Clean Up clearance references must be distinct']
  if (!verified || proof.blocked !== verified.blocked || proof.cleared !== verified.cleared ||
      proof.compost !== verified.compost || proof.recurrence !== verified.recurrence)
    return ['Clean Up clearance is not verified by the native action receiver; keep the move open']
  return []
}

export const MoveRecordSchema = z.object({
  move: z.enum(MOVES),
  cites: z.array(Text(200)).max(50).optional().describe('Wake Up: the ids it found (ticket, record, BAR or contract).'),
  newFact: Text(2000).optional().describe('A Wake Up straight after a Wake Up: the new fact it names.'),
  interview: InterviewSchema.optional().describe('Open Up alternative: verified player-owned Ouroboros or owner chat interview.'),
  unpacking: UnpackingSchema.optional().describe('Open Up: all six unpacking questions.'),
  plot: PlotSchema.optional().describe('Open Up: where it makes space for the seed.'),
  options: z.array(OptionSchema).min(1).max(20).optional().describe('Open Up: each option as its own entry, with what became of it and why.'),
  chosenBy: GaveSchema.optional().describe('Open Up: who chose, when an option is chosen.'),
  answeredBy: z.object(Object.fromEntries(QUESTIONS.map(q => [q, GaveSchema.optional()])) as Record<(typeof QUESTIONS)[number], z.ZodOptional<typeof GaveSchema>>)
    .optional().describe('Open Up: who gave each answer. An agent names q1 and q3; log_move fills in the rest. A person\'s answer logged by an agent has its source.'),
  socratic: z.array(SocraticSchema).max(20).optional().describe('Open Up: any Socratic question asked, its answer and who gave it.'),
  stillOpen: z.array(Text(1000)).max(20).optional().describe('Open Up: what is still open.'),
  simulated: z.boolean().optional().describe('Open Up: set by log_move. True when no person gave any answer or made the choice.'),
  rolls: z.array(RollSchema).optional().describe('Open Up with rolled charges: exactly two, [desired, present].'),
  proposedVibeulons: z.array(z.object({ origin: z.literal('rolled') }).passthrough()).max(10).optional()
    .describe('Rolled award proposal for owner; no mint.'),
  block: Text(2000).optional().describe('Clean Up block.'),
  clearance: ClearanceSchema.optional().describe('Clean Up: exact blocked action, successful retry, usable owned compost and recurrence receipts. Server verification required.'),
  card: Text(120).optional().describe('Clean Up: EA move ID, e.g. fire_earth.'),
  chargeBar: Text(120).optional().describe('Clean Up: open charge BAR.'),
  sources: z.array(z.object({}).passthrough()).max(30).optional()
    .describe('External Wake Up: bibliography record IDs and standards grades.'),
  findings: z.array(z.object({}).passthrough()).max(30).optional()
    .describe('Wake Up: findings, each its own BAR naming the source it came from.'),
  outside: z.boolean().optional().describe('Wake Up: true when it read outside the board; sources are then required.'),
  builds: z.array(Text(300)).max(20).optional().describe('Show Up: what it made or did, an artifact or an action.'),
  outputs: Text(40).optional().describe('Set by log_move: the list of move outputs this record was logged under.'),
  feedings: z.array(FeedingSchema).min(1).max(12).optional()
    .describe('Grow Up: each Game Master face it grew in, the composted weed that face was fed, and the capability that came out.'),
  reached: z.enum(STAGES).optional()
    .describe('Show Up: how far it got. planted: built. watered: tested and shown. ripened: live. picked: used where it lives, and how it landed is known.'),
  shows: z.array(Text(500)).max(20).optional().describe('Show Up: what it shows (a pull request link, a live page or a check command with its exit status).'),
  buildStarted: Text(40).optional().refine(v => v === undefined || !Number.isNaN(Date.parse(v)), 'buildStarted is an ISO date and time')
    .describe('ISO build start; flags later Wake/Open Up as late.'),
  skipped: z.array(SkipSchema).max(5).optional().describe('Reason per skipped Clean/Grow Up.'),
  exemptions: z.array(ExemptionSchema).max(2).optional().describe('Wake/Open Up: advance Clean/Grow Up exemptions.'),
  frame: z.string().regex(/^(root|legacy|bar:[A-Za-z0-9_-]{3,64})$/).optional()
    .describe('The frame this move works in: root (the default), or a BAR as bar:<id>. A Show Up that is picked returns its frame; further work opens a child frame.'),
  parentFrame: z.string().regex(/^(root|bar:[A-Za-z0-9_-]{3,64})$/).optional()
    .describe('New frame: root or existing open parent.'),
  legacy: z.boolean().optional().describe('Reader-only marker for pre-rule moves.'),
})
export type MoveRecord = z.infer<typeof MoveRecordSchema>

/** Who is moving. An agent's q2 and q4 are always rolled, and its q5 and q6 are simulated. */
export interface MoveContext {
  actor: 'agent' | 'person'; interviewVerified?: boolean
  /** Native write boundary sets this; historical readback remains unchanged. */
  requireClearance?: boolean
  /** Only set by a trusted native action receiver; never copied from MCP arguments. */
  verifiedClearance?: Clearance
}

export const NextMoveSchema = z.object({
  frame: z.string(),
  next: z.union([z.enum(MOVES), z.literal('returned'), z.literal('composted')]),
  needs: z.array(z.string()),
  alternatives: z.array(z.object({ mode: z.enum(['ouroboros', 'chat']), needs: z.array(z.string()) })).optional(),
})

export const FrameSchema = z.object({
  frame: z.string(),
  parent: z.string().nullable(),
  status: z.enum(['open', 'returned', 'composted']),
  moves: z.array(z.enum(MOVES)),
  reached: z.enum(STAGES).optional().describe('How far the frame\'s latest Show Up got.'),
})
export type Frame = z.infer<typeof FrameSchema>
export type NextMove = z.infer<typeof NextMoveSchema>

export type Check = { ok: true } | { ok: false; reasons: string[] }

// ---- passing over moves (both policies) ----------------------------------------------------------------------------

export interface PassOver {
  /** The moves strictly between the last move and this one, in order. */
  between: Move[]
  /** Reasons on this record. */
  skipped: { move: Move; reason: string }[]
  /** Exemptions recorded earlier by Wake Up or Open Up. */
  exempted: { move: Move; by: Move }[]
  /** Moves already done in this ledger (practice only: going back and forward again does not re-skip them). */
  done: Move[]
}

/**
 * Whether the moves between two positions may be passed over. Mandatory moves never are. In `practice` a passable move
 * is covered by a reason on the record, an earlier exemption, or having been done already; in `fenced` it needs a reason
 * on the advance itself (the skipped stage keeps that reason, and any earlier exemption beside it).
 */
export function passOverErrors(p: PassOver, policy: 'practice' | 'fenced'): string[] {
  const errors: string[] = []
  for (const s of p.skipped) {
    if (!PASSABLE_MOVES.includes(s.move)) errors.push(`${MOVE_LABEL[s.move]} cannot be passed over`)
    else if (!p.between.includes(s.move)) errors.push(`${MOVE_LABEL[s.move]} is not between the last move and this one`)
  }
  for (const m of p.between) {
    if (MANDATORY_MOVES.includes(m)) { errors.push(`${MOVE_LABEL[m]} cannot be passed over`); continue }
    const reason = p.skipped.some(s => s.move === m)
    const exempt = p.exempted.some(e => e.move === m)
    if (policy === 'fenced') {
      if (!reason) errors.push(`${MOVE_LABEL[m]} is still open; give a reason to skip it`)
    } else if (!reason && !exempt && !p.done.includes(m)) {
      errors.push(`moving past ${MOVE_LABEL[m]} needs a reason (skipped: [{ move: '${m}', reason }])`)
    }
  }
  return errors
}

// ---- checkMove -----------------------------------------------------------------------------------------------------

const lower = (s: string) => s.trim().toLowerCase()

function rollErrors(rolls: Roll[] | undefined): string[] {
  if (!rolls || rolls.length !== 2) return ['rolled charges need exactly two rolls, [desired, present]']
  const errors: string[] = []
  rolls.forEach((r, i) => {
    const which = i === 0 ? 'desired' : 'present'
    const sha = KNOWN_DICE[r.die]
    if (!sha) errors.push(`the ${which} roll names die ${r.die}, which the record does not hold (known: ${Object.keys(KNOWN_DICE).join(', ')})`)
    else if (r.dieSha !== sha) errors.push(`the ${which} roll's dieSha is not the ${r.die}'s faces file (${sha})`)
    else {
      const words = DIE_FACES[r.die].get(r.faceId)
      if (!words) errors.push(`the ${which} roll names face ${r.faceId}, which is not on the ${r.die}`)
      else if (words !== r.result.grammar.join(', ')) errors.push(`the ${which} roll's words are not face ${r.faceId}'s (${words})`)
    }
  })
  return errors
}

function unpackingErrors(record: MoveRecord, ctx: MoveContext): string[] {
  const u = record.unpacking
  if (!u) return ['Open Up carries all six unpacking questions: unpacking.q1 through unpacking.q6']
  const errors: string[] = []
  // Only a person's own answer supersedes a roll: a caller cannot mark a line superseded to escape its q5 logic.
  for (const q of ['q2', 'q4'] as const) {
    if (u[q].some(c => c.superseded && c.origin !== 'rolled')) errors.push(`${q}: only a rolled line is superseded, never a reported one`)
    if (u[q].some(c => c.superseded) && !u[q].some(c => c.origin === 'reported')) errors.push(`${q} is superseded only by a person's own reported answer beside it`)
  }
  const charges = [...u.q2.map(c => ({ ...c, q: 'q2' })), ...u.q4.map(c => ({ ...c, q: 'q4' }))]
  const rolled = charges.some(c => c.origin === 'rolled')
  if (ctx.actor === 'agent') {
    for (const c of charges) if (c.origin !== 'rolled') errors.push(`an agent's ${c.q} is rolled, never ${c.origin} (${c.feeling})`)
    if (u.q5.some(e => e.simulated !== true)) errors.push('an agent\'s q5 answers carry simulated: true')
    if (u.q6.simulated !== true) errors.push('an agent\'s q6 carries simulated: true')
  }
  if (rolled || ctx.actor === 'agent') {
    const re = rollErrors(record.rolls)
    errors.push(...re)
    if (!re.length && record.rolls) {
      const want = chargesFromRolls(record.rolls[0].result, record.rolls[1].result)
      const q2 = u.q2.filter(c => c.origin === 'rolled'), q4 = u.q4.filter(c => c.origin === 'rolled')
      if (q2.length && !q2.every(c => lower(c.feeling) === lower(want.q2.feeling)))
        errors.push(`q2 does not match its rolls: the desired roll gives ${want.q2.feeling}`)
      if (q4.length && !q4.every(c => lower(c.feeling) === lower(want.q4.feeling)))
        errors.push(`q4 does not match its rolls: the present roll gives ${want.q4.feeling}`)
    }
  }
  const named = new Set(u.q5.map(e => lower(e.feeling)))
  for (const c of charges) if (!c.superseded && !named.has(lower(c.feeling))) errors.push(`q5 holds no emotional logic for ${c.feeling}`)
  if (record.proposedVibeulons?.length && !record.rolls?.length) errors.push('proposedVibeulons come only from a rolled Open Up')
  return errors
}

/**
 * Wake Up research gate: each outside source names a Living Bibliography record and carries a grade from the standards
 * index; each finding names its own BAR and the source it came from. The bibliography record must exist on the board
 * when the caller can resolve it (log_move checks that); these are the record's own fields.
 */
export function wakeUpResearchErrors(record: MoveRecord): string[] {
  const errors: string[] = []
  const sources = Array.isArray(record.sources) ? record.sources as Record<string, unknown>[] : []
  if (record.outside === true && !sources.length) errors.push('Wake Up reading outside the board carries its sources (sources), each a Living Bibliography record with a grade')
  sources.forEach((s, i) => {
    const bib = s && typeof s === 'object' ? (s.bibliographyRecord ?? s.bibliography ?? s.sourceRecord ?? s.record ?? (typeof s.source === 'string' ? s.source : undefined)) : undefined
    if (typeof bib !== 'string' || !bib.trim()) errors.push(`Wake Up source ${i + 1} has no Living Bibliography record (bibliographyRecord)`)
    const grade = s && typeof s === 'object' ? (s.grade ?? s.standardGrade) : undefined
    if (typeof grade !== 'string' || !grade.trim()) errors.push(`Wake Up source ${i + 1} has no grade against the standards index (grade)`)
  })
  const findings = Array.isArray(record.findings) ? record.findings as Record<string, unknown>[] : []
  findings.forEach((f, i) => {
    const bar = f && typeof f === 'object' ? (f.bar ?? f.barId ?? f.record) : undefined
    const source = f && typeof f === 'object' ? (f.sourceRecord ?? f.source ?? f.bibliographyRecord ?? f.bibliography) : undefined
    if (typeof bar !== 'string' || !bar.trim()) errors.push(`Wake Up finding ${i + 1} is its own BAR naming its source (bar)`)
    if (typeof source !== 'string' || !source.trim()) errors.push(`Wake Up finding ${i + 1} names the source it came from (source)`)
  })
  return errors
}

/** Fill in who gave each answer where the record already shows it, mark an Open Up no person took part in, and stamp a Grow Up or Show Up with the outputs list it was logged under. */
export function withReceipt(record: MoveRecord, ctx: MoveContext): MoveRecord {
  const { simulated: _caller, ...rest } = record
  void _caller
  if (rest.move === 'growUp' || rest.move === 'showUp') return { ...rest, outputs: MOVE_OUTPUTS_VERSION }
  if (rest.move !== 'openUp' || !rest.unpacking) return rest
  const u = rest.unpacking, own: Gave = { by: 'person' }, agent: Gave = { by: 'agent' }
  const charge = (list: { origin: string; superseded?: boolean }[]): Gave => (list.some(c => c.origin === 'reported') ? own : { by: 'roll' })
  const plain = ctx.actor === 'person' ? own : undefined
  const shown: Partial<Record<(typeof QUESTIONS)[number], Gave>> = {
    q1: plain, q2: charge(u.q2), q3: plain, q4: charge(u.q4),
    q5: u.q5.every(e => e.simulated) ? agent : own, q6: u.q6.simulated ? agent : own,
  }
  const answeredBy = Object.fromEntries(QUESTIONS.flatMap(q => {
    const gave = rest.answeredBy?.[q] ?? shown[q]
    return gave ? [[q, gave]] : []
  }))
  const filled: MoveRecord = { ...rest, answeredBy }
  return personIn(filled) ? filled : { ...filled, simulated: true }
}
type Gave = z.infer<typeof GaveSchema>

/** Whether a person gave any answer in an Open Up, or made its choice. */
function personIn(r: MoveRecord): boolean {
  return [...Object.values(r.answeredBy ?? {}), r.chosenBy, ...(r.socratic ?? []).map(s => s.gave)].some(g => g?.by === 'person')
}

/** What an Open Up lacks as a receipt: its plot, its options, and who gave each answer. */
function openUpReceiptErrors(record: MoveRecord): string[] {
  const errors: string[] = []
  if (!record.plot) errors.push(`Open Up names its plot (plot: { domain, campaign }): the domain, one of ${DOMAINS.join(', ')}, and the campaign`)
  if (!record.options?.length) errors.push('Open Up lists its options (options: [{ option, state, why }]), each offered, chosen, folded or parked')
  if (record.options?.some(o => o.state === 'chosen') && !record.chosenBy) errors.push('a chosen option says who chose it (chosenBy: { by, source })')
  const u = record.unpacking, by = record.answeredBy ?? {}
  if (!u) return errors
  const missing = QUESTIONS.filter(q => !by[q])
  if (missing.length) errors.push(`Open Up says who gave ${missing.join(', ')} (answeredBy: { ${missing[0]}: { by: "person", "record", "roll" or "agent" } })`)
  // The record's own marks win: an answer marked simulated or rolled is not also a person's.
  for (const q of ['q2', 'q4'] as const) if (by[q]?.by === 'person' && !u[q].some(c => c.origin === 'reported')) errors.push(`answeredBy.${q} says person, and no ${q} feeling is reported`)
  if (by.q5?.by === 'person' && u.q5.every(e => e.simulated)) errors.push('answeredBy.q5 says person, and every q5 answer is marked simulated')
  if (by.q6?.by === 'person' && u.q6.simulated) errors.push('answeredBy.q6 says person, and q6 is marked simulated')
  return errors
}

/** An agent that logs a person's answer says where the person gave it. */
function gaveErrors(record: MoveRecord, ctx: MoveContext): string[] {
  if (ctx.actor !== 'agent') return []
  const all: [string, Gave | undefined][] = [...QUESTIONS.map((q): [string, Gave | undefined] => [`answeredBy.${q}`, record.answeredBy?.[q]]),
    ['chosenBy', record.chosenBy], ...(record.socratic ?? []).map((s, i): [string, Gave] => [`socratic[${i}].gave`, s.gave])]
  return all.flatMap(([at, g]) => (g?.by === 'person' && !g.source ? [`${at} says a person gave it: name where (source: a row, record or chat)`] : []))
}

/** What log_move and next_move say of an Open Up no person took part in. */
export const SIMULATED_OPEN_UP = 'No person gave an answer or made the choice in this Open Up. It is stored as simulated.'

const MADE_NOTHING = `Show Up names what it made or did (builds): ${outputOf('showUp').makes}`

export interface ReceiptAudit { move: Move; complete: boolean; gaps: string[] }

/**
 * Read a stored move back and name what its receipt lacks, by the rules log_move refused by when it was logged. A Show Up
 * from before move-outputs/1 was never asked what it made, so that is no gap; a Grow Up's stored `builds` stay as written.
 */
export function auditReceipt(record: MoveRecord): ReceiptAudit {
  return auditReceiptWithVerification(record, false)
}

function auditReceiptWithVerification(record: MoveRecord, interviewVerified: boolean): ReceiptAudit {
  const gaps = contentErrors(record, { actor: record.simulated ? 'agent' : 'person', interviewVerified })
    .filter(g => g !== MADE_NOTHING || record.outputs === MOVE_OUTPUTS_VERSION)
  return { move: record.move, complete: !gaps.length, gaps }
}

function contentErrors(record: MoveRecord, ctx: MoveContext): string[] {
  if (record.interview) {
    if (record.move !== 'openUp') return ['interview is only an Open Up witness']
    if (record.unpacking || record.rolls || record.proposedVibeulons?.length)
      return ['interview and six-question/roll Open Up are separate practices']
    return ctx.interviewVerified === true ? [] : ['interview requires verified acting-player decision and retained provenance']
  }
  switch (record.move) {
    case 'wakeUp': return [...(record.cites?.length ? [] : ['Wake Up cites at least one id it found (cites): a ticket, record, BAR or contract']), ...wakeUpResearchErrors(record)]
    case 'openUp': return [...unpackingErrors(record, ctx), ...openUpReceiptErrors(record), ...gaveErrors(record, ctx)]
    case 'cleanUp': return [
      ...(record.block ? [] : ['Clean Up names the block it clears (block)']),
      ...(ctx.requireClearance ? clearanceErrors(record, ctx.verifiedClearance) : []),
    ]
    case 'growUp': return [
      ...(record.feedings?.length ? [] : [`Grow Up makes ${outputOf('growUp').makes}, not a build. It names what it fed (feedings: [{ face, compost, capability }]): the Game Master face, the Clean Up record or BAR it was fed, and what can be done now that could not before. With no weed to feed, pass over Grow Up with a reason`]),
    ]
    case 'showUp': return [
      ...(record.builds?.length ? [] : [MADE_NOTHING]),
      ...(record.shows?.length ? [] : ['Show Up names what it shows (shows): a pull request link, a live page or a check command with its exit status']),
      ...(record.reached ? [] : [`Show Up says how far it reached (reached): ${STAGES.join(', ')}`]),
    ]
  }
}

/**
 * Whether a Show Up closes its frame: only one that is picked. One written before `reached` was asked for closed its
 * frame when it was logged, and still does.
 */
const returns = (r: MoveRecord): boolean => r.move === 'showUp' && (r.reached === undefined || r.reached === 'picked')

function orderErrors(ledger: MoveRecord[], record: MoveRecord, orderOnly = false): string[] {
  if (ledger.some(returns))
    return ['this frame has returned (its Show Up is picked): open a child frame for further work (frame: "bar:<id>", parentFrame)']
  const last = ledger[ledger.length - 1]
  if (!last) return record.move === 'wakeUp' ? [] : [`the first move in a frame is a Wake Up, not ${MOVE_LABEL[record.move]}`]
  const errors: string[] = []
  // newFact and a skip's reason are the move's content: log_move checks them, so an order-only check leaves them out.
  if (!orderOnly && record.move === 'wakeUp' && last.move === 'wakeUp' && !record.newFact)
    errors.push('a Wake Up straight after a Wake Up names its new fact (newFact)')
  if (!orderOnly && record.move === 'showUp' && last.move === 'showUp' && record.reached && STAGES.indexOf(record.reached) <= STAGES.indexOf(last.reached!))
    errors.push(`the last Show Up already reached ${last.reached}: the next one goes further (${STAGES.slice(STAGES.indexOf(last.reached!) + 1).join(', ')})`)
  if (record.move !== 'wakeUp' && record.move !== 'openUp' && !ledger.some(r => r.move === 'openUp'))
    errors.push('Open Up cannot be passed over: log the Open Up, with all six questions, first')
  const from = MOVES.indexOf(last.move), to = MOVES.indexOf(record.move)
  const skipped = (record.skipped ?? []).map(s => ({ move: moveKey(s.move), reason: s.reason }))
  for (const s of skipped) if (!s.move) errors.push('skipped names one of the five moves')
  if (to > from + 1) {
    // Open Up is reported once above; here only the passable moves are weighed.
    const between = MOVES.slice(from + 1, to).filter(m => m !== 'openUp' || !errors.some(e => e.startsWith('Open Up')))
    const exempted = ledger.flatMap(r => (r.move === 'wakeUp' || r.move === 'openUp')
      ? (r.exemptions ?? []).map(e => ({ move: moveKey(e.move), by: r.move })).filter((e): e is { move: Move; by: Move } => !!e.move) : [])
    errors.push(...passOverErrors({
      between, exempted, done: ledger.map(r => r.move),
      skipped: [...skipped.filter((s): s is { move: Move; reason: string } => !!s.move),
        ...(orderOnly ? between.filter(m => PASSABLE_MOVES.includes(m)).map(m => ({ move: m, reason: 'given on log_move' })) : [])],
    }, 'practice'))
  } else if (skipped.length) {
    errors.push('skipped is only for moving forward past Clean Up or Grow Up')
  }
  if (record.exemptions?.length && record.move !== 'wakeUp' && record.move !== 'openUp')
    errors.push(`${MOVE_LABEL[record.move]} cannot exempt a later move; only Wake Up or Open Up can`)
  for (const e of record.exemptions ?? []) {
    const m = moveKey(e.move)
    if (m !== 'cleanUp' && m !== 'growUp') errors.push('only Clean Up and Grow Up can be exempted')
  }
  return errors
}

/**
 * Whether `record` may be logged next on a ticket whose ledger (its earlier records under these rules, oldest first)
 * is `ledger`. `orderOnly` checks the order and not the move's content: create_custom_bar makes the move's BAR before
 * log_move records what the move carried, so the BAR is held to the order and the log to both.
 */
export function checkMove(ledger: MoveRecord[], record: MoveRecord, ctx: MoveContext, opts: { orderOnly?: boolean } = {}): Check {
  const frame = frameOf(record)
  const own = ledger.filter(r => frameOf(r) === frame)
  const reasons = [...frameErrors(ledger, own, record), ...orderErrors(own, record, opts.orderOnly),
    ...(opts.orderOnly ? [] : [...contentErrors(record, ctx), ...rootCiteErrors(ledger, own, record)])]
  return reasons.length ? { ok: false, reasons } : { ok: true }
}

export const frameOf = (r: MoveRecord): string => r.frame ?? ROOT_FRAME

/** The frame a record opens, and the rules for opening one. */
function frameErrors(ledger: MoveRecord[], own: MoveRecord[], record: MoveRecord): string[] {
  const frame = frameOf(record)
  if (record.legacy) return ['legacy is set by the ledger reader on old move records, never by a caller']
  if (frame === LEGACY_FRAME) return ['the legacy frame holds composted moves from before the rules and takes no new move; work in root or a child frame']
  if (frame === ROOT_FRAME) return record.parentFrame ? ['the root frame has no parent frame'] : []
  const opened = own.find(r => r.parentFrame)?.parentFrame
  if (own.length) return record.parentFrame && record.parentFrame !== opened
    ? [`${frame} already nests in ${opened}; its parentFrame does not change`] : []
  if (!record.parentFrame) return [`the first move in a new frame names the frame it nests in (parentFrame: root or an open frame)`]
  if (record.parentFrame === frame) return ['a frame cannot nest in itself']
  const known = record.parentFrame === ROOT_FRAME || ledger.some(r => frameOf(r) === record.parentFrame)
  return known ? [] : [`parentFrame ${record.parentFrame} is not a frame on this ticket yet`]
}

/** The root frame's first Wake Up cites the composted moves, so the old work feeds the new (compost, not destroy). */
function rootCiteErrors(ledger: MoveRecord[], own: MoveRecord[], record: MoveRecord): string[] {
  if (frameOf(record) !== ROOT_FRAME || own.length || record.move !== 'wakeUp') return []
  if (!ledger.some(r => r.legacy)) return []
  return record.cites?.includes(LEGACY_CITE) ? []
    : [`this ticket has composted moves from before the rules: the root frame's first Wake Up cites them (cites: ["${LEGACY_CITE}"])`]
}

/** Every frame on a ticket: its parent, whether it is open, returned or composted, and its moves in order. */
export function framesOf(ledger: MoveRecord[]): Frame[] {
  const order: string[] = []
  for (const r of ledger) if (!order.includes(frameOf(r))) order.push(frameOf(r))
  return order.map(frame => {
    const own = ledger.filter(r => frameOf(r) === frame)
    const status = frame === LEGACY_FRAME ? 'composted' : own.some(returns) ? 'returned' : 'open'
    const parent = frame === ROOT_FRAME ? null : frame === LEGACY_FRAME ? ROOT_FRAME : own.find(r => r.parentFrame)?.parentFrame ?? null
    const reached = own.filter(r => r.reached).at(-1)?.reached
    return { frame, parent, status, moves: own.map(r => r.move), ...(reached ? { reached } : {}) }
  })
}

/** Parse an unknown value as a move record; the issues are written as plain sentences. */
export function parseMoveRecord(raw: unknown): { ok: true; record: MoveRecord } | { ok: false; reasons: string[] } {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
  const move = moveKey(o.move)
  if (move) o.move = move
  const r = MoveRecordSchema.safeParse(o)
  if (r.success) return { ok: true, record: r.data }
  return { ok: false, reasons: r.error.issues.map(i => `${i.path.join('.') || 'record'}: ${i.message}`) }
}

// ---- nextMove ------------------------------------------------------------------------------------------------------

const SIX = ['unpacking.q1 (answer and sources)', 'unpacking.q2', 'unpacking.q3 (answer and sources)', 'unpacking.q4',
  'unpacking.q5 (logic for each feeling in q2 and q4)', 'unpacking.q6', 'rolls (two, for an agent)',
  'plot (domain and campaign)', 'options (each with state and why)', 'answeredBy (who gave q1 and q3, for an agent)', 'chosenBy, when an option is chosen']

/** What log_move asks of a Clean Up besides its block, naming the card that runs from the rolled present to the rolled desired. */
function cardNeed(rolls: Roll[] | undefined): string {
  let card = ''
  if (rolls?.length === 2) {
    const want: EAElement = CHANNEL_OF_WORD[rolls[0].result.grammar[2]]
    const at: EAElement = CHANNEL_OF_WORD[rolls[1].result.grammar[0]]
    const hand = handForElement(at)
    card = EA_MOVES.find(m => m.from === at && m.to === want)?.id ?? hand.paths.find(p => p.target === want)?.moves[0] ?? ''
  }
  return `card (an Emotional Alchemy move id${card ? `; the rolled Open Up points to ${card}` : ' such as fire_earth'}), or bar (the BAR this move made)`
}

/** What comes next in a frame of a ticket (the root unless named), and what that move must carry. */
export function nextMove(ledger: MoveRecord[], frame: string = ROOT_FRAME): NextMove {
  if (frame === LEGACY_FRAME) return { frame, next: 'composted', needs: [] }
  const own = ledger.filter(r => frameOf(r) === frame)
  if (!own.length) {
    const needs = ['cites']
    if (frame === ROOT_FRAME && ledger.some(r => r.legacy)) needs.push(`cites includes "${LEGACY_CITE}" (the composted moves)`)
    if (frame !== ROOT_FRAME) needs.push('parentFrame (root or an open frame)')
    return { frame, next: 'wakeUp', needs }
  }
  if (own.some(returns)) return { frame, next: 'returned', needs: ['open a child frame for further work: frame "bar:<id>" and parentFrame'] }
  const last = own[own.length - 1]
  if (!own.some(r => r.move === 'openUp') || last.move === 'wakeUp') return { frame, next: 'openUp', needs: SIX, alternatives: [
    { mode: 'ouroboros', needs: ['interview (retained completed state, exact goal, authenticated player decision; named agent uses its existing work claim)'] },
    { mode: 'chat', needs: ['interview (chat answers record, his reported feelings and approved goal, verified by server; owner sign-in required)'] },
  ] }
  switch (last.move) {
    case 'openUp': return { frame, next: 'cleanUp', needs: ['block', last.interview ? 'card or BAR; EA pairing unknown without a rolled Open Up, do not infer human charge' : cardNeed(last.rolls), 'clearance (blocked, cleared, compost, recurrence: verified native receipts)', 'or skipped: [{ move: "cleanUp", reason }] to move past it'] }
    case 'cleanUp': return { frame, next: 'growUp', needs: ['feedings (face, compost: the Clean Up record or BAR it was fed, capability; seen, how it worked on a case its maker had not used, is what qualifies it)', 'or skipped: [{ move: "growUp", reason }] to move past it'] }
    default: {
      const further = last.move === 'showUp' ? STAGES.slice(STAGES.indexOf(last.reached!) + 1) : STAGES
      return { frame, next: 'showUp', needs: ['builds (what it made or did)', 'shows', `reached (${further.join(', ')})`] }
    }
  }
}

/**
 * What the game finds when it audits a frame: whether its latest Open Up was simulated, and each move whose receipt has
 * gaps. A move logged before receipts were asked for shows its gaps here; it is not refused or rewritten.
 */
export function auditFrame(ledger: MoveRecord[], frame: string = ROOT_FRAME, verifiedInterviews: ReadonlySet<MoveRecord> = new Set()): { simulated: boolean; gaps: { move: Move; gaps: string[] }[] } {
  const own = ledger.filter(r => frameOf(r) === frame && !r.legacy)
  return {
    simulated: own.filter(r => r.move === 'openUp').at(-1)?.simulated === true,
    gaps: own.map(record => auditReceiptWithVerification(record, verifiedInterviews.has(record))).filter(a => !a.complete).map(({ move, gaps }) => ({ move, gaps })),
  }
}

// ---- a late log: recorded, never refused (ticket cmy38vw4r0si09o99assn721z) ----------------------------------------

/** A record as the ledger holds it: `loggedAt` is when the board wrote it, set by the ledger reader. */
export type LedgerRecord = MoveRecord & { loggedAt?: string }
export interface LateMove { move: Move; loggedAt: string; buildStarted: string }

/** The Wake Up and Open Up of a frame that were logged after its building began, by the earliest start any move gives. */
export function lateMoves(ledger: LedgerRecord[], frame: string = ROOT_FRAME): LateMove[] {
  const own = ledger.filter(r => frameOf(r) === frame)
  const starts = own.flatMap(r => (r.buildStarted ? [Date.parse(r.buildStarted)] : []))
  if (!starts.length) return []
  const began = Math.min(...starts)
  return own.filter(r => (r.move === 'wakeUp' || r.move === 'openUp') && r.loggedAt && Date.parse(r.loggedAt) > began)
    .map(r => ({ move: r.move, loggedAt: r.loggedAt!, buildStarted: new Date(began).toISOString() }))
}

// ---- the hand: an open charge dealt as Emotional Alchemy moves ------------------------------------------------------

export interface HandPath { target: EAElement; moves: string[] }
export interface Hand {
  element: EAElement
  singles: string[]
  paths: HandPath[]
  moves: string[]
}

/** The element of a channel id as the shared move table names it. */
function elementOfChannel(channel: string): EAElement | null {
  const id = channel.trim().toLowerCase()
  const hit = (moveTable.channels as { id: string; element: EAElement }[]).find(c => c.id.toLowerCase() === id)
  return hit?.element ?? null
}

/** The present element a charge names: by its emotion word first, then by the vector's from-channel. */
export function chargeElement(charge: { vector?: unknown; emotion?: unknown }): EAElement | null {
  if (typeof charge.emotion === 'string' && charge.emotion.trim()) {
    const byWord = elementOfFeeling(charge.emotion, 'dissatisfied')
    if (byWord) return byWord
  }
  if (typeof charge.vector === 'string') {
    const m = charge.vector.trim().match(/^([a-z]+):/i)
    if (m) return elementOfChannel(m[1])
  }
  return null
}

/**
 * Deal the hand for a charge in `element` from the shared cultivation contract: every single move out of the present
 * element, plus each generate/control path of two to four moves to every wanted element no single move reaches. The
 * moves and cycles come from the contract's move table; this module keeps no second table. The output is deterministic:
 * singles by move-table order, paths shortest first then by move id.
 */
export function handForElement(element: EAElement): Hand {
  const singles = EA_MOVES.filter(m => m.from === element).map(m => m.id)
  const direct = new Set(EA_MOVES.filter(m => m.from === element).map(m => m.to))
  const wanted = EA_ELEMENTS.filter(e => !direct.has(e))
  const out: HandPath[] = []
  for (const target of wanted) {
    const found: string[][] = []
    const walk = (at: EAElement, seen: EAElement[], moves: string[]) => {
      if (moves.length >= 4) return
      for (const m of EA_MOVES) {
        if (m.from !== at || (m.family !== 'generative' && m.family !== 'control')) continue
        if (seen.includes(m.to)) continue
        const next = [...moves, m.id]
        if (m.to === target) { if (next.length >= 2) found.push(next); continue }
        if (next.length < 4) walk(m.to, [...seen, m.to], next)
      }
    }
    walk(element, [element], [])
    found.sort((a, b) => a.length - b.length || a.join(',').localeCompare(b.join(',')))
    for (const moves of found) out.push({ target, moves })
  }
  return { element, singles, paths: out, moves: [...singles, ...out.flatMap(p => p.moves)] }
}

/** The hand an open charge BAR deals, or null when the charge names no element this table holds. */
export function handForCharge(charge: { vector?: unknown; emotion?: unknown }): Hand | null {
  const element = chargeElement(charge)
  return element ? handForElement(element) : null
}
