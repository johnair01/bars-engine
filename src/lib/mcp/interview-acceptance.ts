/** Pure check for the retained witness. Owner authorization is checked in the receiving route, never in caller data. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { isChatInterview, type Interview } from '@/lib/board/move-rules'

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
    provenance: z.literal('user'),
  })).min(1),
})

const digest = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex')
const APPROVED_GOAL = /^yes,\s*i approve this goal[.!]?$/i
const AFFIRMATIVE = /^(yes(?:\s+i)?\s+approve|yes|approved|i approve|that's it|that’s it)[.!]?$/i
const affirms = (assent: string): boolean => AFFIRMATIVE.test(assent) || APPROVED_GOAL.test(assent)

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
  if (isChatInterview(witness)) return verifyChat(witness, ticket, source, approval, charge)
  // Refuse negative or ambiguous quotes; if wording is not explicit, obtain a real approval.
  if (!affirms(witness.assent.trim())) return 'explicit affirmative author assent required'
  const state = source instanceof Uint8Array ? source : null
  if (!state || state.byteLength > 1_000_000 || digest(state) !== witness.stateSha) return 'interview state hash mismatch or too large'
  let raw: unknown
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(state)) } catch { return 'interview state is not valid UTF-8 JSON' }
  const parsed = StoredInterview.safeParse(raw)
  if (!parsed.success) return 'interview is incomplete, invalid or above ambiguity threshold'
  const v = parsed.data
  if (v.interview_id !== witness.sessionId || v.requirement_input_revision !== witness.revision
      || v.rounds.some((r, i) => r.round_number !== i + 1)) return 'interview session, revision or round order mismatch'
  if (APPROVED_GOAL.test(witness.assent.trim())
      && v.rounds.at(-1)?.user_response !== `[from-user] ${witness.assent}`)
    return 'goal approval does not match the final retained user answer'
  const doc = approval as Doc
  if (typeof doc?.body !== 'string' || digest(doc.body) !== witness.approvalBodySha
      || !doc.body.includes(witness.goal) || !doc.body.includes(witness.assent)
      || !Array.isArray(doc.links) || !doc.links.some(link => link?.to === `ticket:${ticket}` && link.kind === 'cites'))
    return 'approval record does not match retained goal, assent and ticket'
  return null
}
