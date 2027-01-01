/** Pure check for the retained witness. Owner authorization is checked in the receiving route, never in caller data. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { frameOf, InterviewSchema, isAgentInterview, isChatInterview, type Interview, type MoveRecord } from '@/lib/board/move-rules'

const StoredInterview = z.object({
  interview_id: z.string(),
  status: z.literal('completed'),
  ambiguity_score: z.number().min(0).max(0.20),
  requirement_input_revision: z.number().int().min(1),
  completion_candidate_streak: z.number().int().min(2),
  rounds: z.array(z.object({
    round_number: z.number().int().min(1),
    question: z.string().min(1),
    user_response: z.string().min(1),
    provenance: z.enum(['user', 'observation', 'assumption', 'requester', 'repo_fact']),
  })).min(1),
})

const digest = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex')
const APPROVED_GOAL = /^yes,\s*i approve this goal[.!]?$/i
const AFFIRMATIVE = /^(yes(?:\s+i)?\s+approve|yes|approved|i approve|that's it|that’s it)[.!]?$/i
const affirms = (assent: string): boolean => AFFIRMATIVE.test(assent) || APPROVED_GOAL.test(assent)

// An artifact-specific confirmation can be expressed as a complete instruction, not only "yes".
// The receiver still checks owner OAuth before calling this verifier. This alternate wording
// is accepted only when the completed user round and structured approval record agree exactly.
const CONTRACT_CONFIRMATION = /^(?:i\s+)?(?:confirm|approve|accept)\s+(?:the\s+)?(?:playable\s+)?(?:qualification\s+contract|goal)(?:[.!])?(?:\s+complete\s+ouroboros\s+and\s+have\s+the\s+surveyor\s+calculate\s+the\s+next\s+legal\s+move[.!])?$/i
const RetainedConfirmation = z.object({
  goal: z.string(), authorAssentVerbatim: z.string(), sessionId: z.string(),
  statePath: z.string(), stateSha: z.string(), revision: z.number().int(),
  interviewStatus: z.literal('completed'),
})

type Doc = { body?: unknown; links?: { to?: unknown; kind?: unknown }[] } | null
type ChargeAnswer = { charges?: unknown } | null

function verifyChat(witness: Extract<Interview, { source: 'chat' }>, ticket: string, answersRaw: unknown, approvalRaw: unknown, chargeRaw: unknown): string | null {
  if (!affirms(witness.assent.trim())) return 'explicit affirmative author assent required'
  const answers = answersRaw as Doc
  if (typeof answers?.body !== 'string' || digest(answers.body) !== witness.answersBodySha)
    return 'chat answers record hash mismatch'
  if (!answers.body.includes(`ticket:${ticket}`) || !answers.body.includes(witness.chargeRow)
      || !answers.body.includes(`record:${witness.approvalRecord}`))
    return 'chat answers record does not match ticket, charge card and approved goal'
  const charge = chargeRaw as ChargeAnswer
  const saved = Array.isArray(charge?.charges) ? charge.charges : null
  if (!saved || saved.length !== witness.reportedFeelings.length || saved.some((raw, i) => {
    const c = raw && typeof raw === 'object' ? raw as { feeling?: unknown; strength?: unknown } : null
    const w = witness.reportedFeelings[i]
    return !c || c.feeling !== w.feeling || c.strength !== w.strength
  })) return 'reported feelings do not match his saved charge card answers'
  const doc = approvalRaw as Doc
  if (typeof doc?.body !== 'string' || digest(doc.body) !== witness.approvalBodySha
      || !doc.body.includes(witness.goal) || !doc.body.includes(witness.assent)
      || !doc.body.includes(witness.sessionId) || !doc.body.includes(`ticket:${ticket}`))
    return 'approved goal record does not match session, goal, assent and ticket'
  return null
}

export function verifyInterview(witness: Interview, ticket: string, source: Uint8Array | unknown, approval: unknown, charge?: unknown): string | null {
  if (isAgentInterview(witness)) return 'agent decision requires authenticated work scope'
  if (isChatInterview(witness)) return verifyChat(witness, ticket, source, approval, charge)
  // Refuse negative or ambiguous quotes; if wording is not explicit, obtain a real approval.
  const shortAffirmative = affirms(witness.assent.trim())
  if (!shortAffirmative && !CONTRACT_CONFIRMATION.test(witness.assent.trim())) return 'explicit affirmative author assent required'
  const retained = readRetainedOuroboros(witness, source)
  if (!retained.ok) return retained.reason
  const v = retained.state
  if (APPROVED_GOAL.test(witness.assent.trim())
      && (v.rounds.at(-1)?.provenance !== 'user' || v.rounds.at(-1)?.user_response !== `[from-user] ${witness.assent}`))
    return 'goal approval does not match the final retained user answer'
  const doc = approval as Doc
  if (typeof doc?.body !== 'string' || digest(doc.body) !== witness.approvalBodySha
      || !doc.body.includes(witness.goal) || !doc.body.includes(witness.assent)
      || !Array.isArray(doc.links) || !doc.links.some(link => link?.to === `ticket:${ticket}` && link.kind === 'cites'))
    return 'approval record does not match retained goal, assent and ticket'
  if (!shortAffirmative) {
    let rawConfirmation: unknown
    try { rawConfirmation = JSON.parse(doc.body) } catch { return 'structured retained confirmation required' }
    const confirmed = RetainedConfirmation.safeParse(rawConfirmation)
    if (!confirmed.success || confirmed.data.authorAssentVerbatim !== witness.assent
      || confirmed.data.goal !== witness.goal || confirmed.data.sessionId !== witness.sessionId
      || confirmed.data.statePath !== witness.statePath || confirmed.data.stateSha !== witness.stateSha
      || confirmed.data.revision !== witness.revision || v.rounds.at(-1)?.provenance !== 'user'
      || v.rounds.at(-1)?.user_response !== witness.assent)
      return 'structured confirmation does not match the final retained user answer and exact approval'
  }
  return null
}

/** Content validation is not actor authorization. 'user' is the runner's response role, not a human identity. */
export type RetainedOuroboros = { sessionId: string; stateSha: string; revision: number }
type RetainedResult = { ok: true; state: z.infer<typeof StoredInterview> } | { ok: false; reason: string }
export function readRetainedOuroboros(witness: RetainedOuroboros, source: unknown): RetainedResult {
  const state = source instanceof Uint8Array ? source : null
  if (!state || state.byteLength > 1_000_000 || digest(state) !== witness.stateSha) return { ok: false, reason: 'interview state hash mismatch or too large' }
  let raw: unknown
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(state)) } catch { return { ok: false, reason: 'interview state is not valid UTF-8 JSON' } }
  const parsed = StoredInterview.safeParse(raw)
  if (!parsed.success) return { ok: false, reason: 'interview is incomplete, invalid or above ambiguity threshold' }
  const v = parsed.data
  if (v.interview_id !== witness.sessionId || v.requirement_input_revision !== witness.revision
      || v.rounds.some((r, i) => r.round_number !== i + 1)) return { ok: false, reason: 'interview session, revision or round order mismatch' }
  return { ok: true, state: v }
}

/** Candidate shared predicate. The second argument MUST be resolved by the receiver from
 * its existing authenticated player/work scope and immutable decision evidence, never from
 * request JSON, a display name, kit uploader, or a bare boolean. No new authority is issued.
 * Unbound historical sessions remain recoverable, not approved. */
export type AgentOpenUpIdentity = RetainedOuroboros & {
  actorPlayerId: string; ticket: string; frame: string; goal: string; statePath: string
}
export function verifyAgentOwnedOuroboros(
  requested: AgentOpenUpIdentity,
  trustedDecision: AgentOpenUpIdentity | null,
  authenticatedActor: string | null,
  source: unknown,
): string | null {
  const retained = readRetainedOuroboros(requested, source)
  if (!retained.ok) return retained.reason
  if (!authenticatedActor || !trustedDecision || authenticatedActor !== requested.actorPlayerId)
    return 'authenticated agent decision scope missing'
  const keys: (keyof AgentOpenUpIdentity)[] = ['actorPlayerId','ticket','frame','goal','statePath','sessionId','stateSha','revision']
  if (keys.some(key => !requested[key] || requested[key] !== trustedDecision[key]))
    return 'agent decision does not match actor, ticket, frame, state and goal'
  return null
}


/** Source binding is evidence of which adventure retained these bytes, not actor authorization.
 * It is loaded by the receiver from a board record and the kit, never from the request. */
const RetainedBinding = z.strictObject({
  ticket: z.string(), frame: z.string(), sessionId: z.string(), statePath: z.string(),
  stateSha: z.string(), revision: z.number().int(), goal: z.string(),
})
export function verifyNamedInterviewScope(
  requested: AgentOpenUpIdentity, source: unknown, doc: unknown,
  actor: {actorPlayerId: string} | null,
): string | null {
  const body = (doc as {body?: unknown} | null)?.body
  let parsed: unknown
  try { parsed = typeof body === 'string' ? JSON.parse(body) : null } catch { return 'retained interview binding is not structured' }
  const bindings = z.object({bindings: z.array(RetainedBinding)}).safeParse(parsed)
  if (!bindings.success || !actor) return 'retained interview binding or authenticated actor missing'
  const matches = bindings.data.bindings.filter(b => b.ticket === requested.ticket && b.frame === requested.frame && b.sessionId === requested.sessionId)
  if (matches.length !== 1) return 'retained interview must have exactly one binding to this frame'
  const found = matches[0]
  // The exact goal is chosen in the authenticated move, bound to retained source.
  return verifyAgentOwnedOuroboros(requested, {...found,actorPlayerId:actor.actorPlayerId}, actor.actorPlayerId, source)
}

/** Use the same retained-source reads for acceptance and later receipt audits. Never infer verification from a receipt field. */
interface InterviewReaders {
  latestDoc: (board: string, collection: string, id: string) => Promise<unknown>
  readKitFile: (path: string) => Promise<{ entry: { sha: string; size: number }; body: ReadableStream<Uint8Array> } | null>
}

export async function verifyRetainedInterview(witness: Interview, ticket: string, readers: InterviewReaders): Promise<string | null> {
  // A named move has a different authenticated claim path. No owner approval can substitute for it.
  if (isAgentInterview(witness)) return 'agent decision requires authenticated work scope'
  if (isChatInterview(witness)) {
    const [answers, approval, charge] = await Promise.all([
      readers.latestDoc('council', 'records', witness.answersRecord),
      readers.latestDoc('council', 'records', witness.approvalRecord),
      readers.latestDoc('council', 'questions', witness.chargeRow),
    ])
    return verifyInterview(witness, ticket, answers, approval, charge)
  }
  const got = await readers.readKitFile(witness.statePath)
  if (!got || got.entry.sha !== witness.stateSha || got.entry.size > 1_000_000)
    return 'exact retained interview state is missing, changed or too large'
  const bytes = new Uint8Array(await new Response(got.body).arrayBuffer())
  const approval = await readers.latestDoc('council', 'records', witness.approvalRecord)
  return verifyInterview(witness, ticket, bytes, approval)
}

/** Read-only verification for exactly the receipts being audited; missing/failed reads remain gaps. */
export async function verifiedInterviewsForAudit(ledger: MoveRecord[], frame: string, ticket: string, readers: InterviewReaders): Promise<ReadonlySet<MoveRecord>> {
  const verified = new Set<MoveRecord>()
  for (const record of ledger) {
    if (frameOf(record) !== frame || record.legacy || record.move !== 'openUp' || !record.interview) continue
    const witness = InterviewSchema.safeParse(record.interview)
    if (!witness.success) continue
    try {
      if (await verifyRetainedInterview(witness.data, ticket, readers) === null) verified.add(record)
    } catch { /* A failed retained-source read is not evidence of verification. */ }
  }
  return verified
}
