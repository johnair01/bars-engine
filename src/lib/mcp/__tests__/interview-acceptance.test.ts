import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { checkMove, InterviewSchema, OuroborosInterviewSchema, nextMove, parseMoveRecord, type MoveRecord } from '@/lib/board/move-rules'
import { buildMoveLog } from '@/lib/board/move-log'
import { verifyInterview } from '../interview-acceptance'

const hash = (s: Uint8Array | string) => createHash('sha256').update(s).digest('hex')
const state = new TextEncoder().encode(JSON.stringify({ interview_id: 'interview_test', status: 'completed',
  ambiguity_score: 0.12, requirement_input_revision: 1, completion_candidate_streak: 2,
  rounds: [{ round_number: 1, question: 'Goal?', user_response: 'A portable goal', provenance: 'user' }] }))
const approval = { body: 'A portable goal\nYes', links: [{ to: 'ticket:abc', kind: 'cites' }] }
const w = OuroborosInterviewSchema.parse({ sessionId: 'interview_test', statePath: 'ouroboros-intake/test/state.json',
  stateSha: hash(state), revision: 1, approvalRecord: 'record-test', approvalBodySha: hash(approval.body),
  goal: 'A portable goal', assent: 'Yes', decision: 'approve', artifactShown: true })
const rec: MoveRecord = { move: 'openUp', interview: w }
const ledger: MoveRecord[] = [{ move: 'wakeUp', cites: ['ticket:abc'] }]

const SEED_TICKET = 'cmy4otwcr0u5z9o99v0ww3tqb'
const SEED_SESSION = 'session_016kffph7tXijbCPaUdt91sz'
const SEED_GOAL = 'A player is given two seeds, plants them on their own farm with a few taps, tends them with attention and moves, meets whatever grows over them, harvests something the story and a campaign can use, and then makes seeds of their own.'
const SEED_FEELINGS = [
  { feeling: 'Bliss', strength: 4 }, { feeling: 'Triumph', strength: 2 }, { feeling: 'Peace', strength: 1 },
  { feeling: 'Excitement', strength: 2 }, { feeling: 'Poignance', strength: 1 }, { feeling: 'Frustration', strength: 2 },
  { feeling: 'Apathy', strength: 2 },
]
const seedAnswersBody = `---
id: bar-to-seed-open-up-answers-001
inherits:
  - record:bar-to-seed-goal-line-ruling-001
---

For ticket:cmy4otwcr0u5z9o99v0ww3tqb.

His feelings, saved by him on the charge card bar-to-seed-open-up-charge-1 (2026-12-26 18:10 UTC): Bliss 4, Triumph 2, Peace 1, Excitement 2, Poignance 1, Frustration 2, Apathy 2. No reservation added.

Desired creation: the approved goal line. Current reality: an anonymous radish then a typed box, scored 1 out of 10.

log_move openUp refused this: a move logged by an agent must carry rolled feelings, never reported ones, and the server roll is not unlocked for this sign-in. Nothing was rolled or relabelled to get round it. ticket:cmy4oi4j30u419o99ikb9l9wp (log an Open Up from an interview) is the place to fix it: an interview's reported feelings are the person's own.`
const seedGoalBody = `---
id: bar-to-seed-goal-line-ruling-001
inherits:
  - record:orientation-gives-both-seed-kinds-ruling-001
---

Approved by Wendell, chat session_016kffph7tXijbCPaUdt91sz, 2026-12-26: "Yes I approve".

The line, drafted by the agent: "A player is given two seeds, plants them on their own farm with a few taps, tends them with attention and moves, meets whatever grows over them, harvests something the story and a campaign can use, and then makes seeds of their own."

The interview was held in chat by claude/gifted-tesla, not by the Ouroboros engine, so it has no engine score or session id. His answers are quoted in the records this one inherits from, back to record:bar-to-seed-wake-up-001.

Open Up on ticket:cmy4otwcr0u5z9o99v0ww3tqb.`
const seedAnswers = { body: seedAnswersBody }
const seedGoal = { body: seedGoalBody }
const seedCharge = { charges: SEED_FEELINGS }
const seedChat = InterviewSchema.parse({ source: 'chat', sessionId: SEED_SESSION,
  answersRecord: 'bar-to-seed-open-up-answers-001', answersBodySha: hash(seedAnswersBody),
  chargeRow: 'bar-to-seed-open-up-charge-1', reportedFeelings: SEED_FEELINGS,
  approvalRecord: 'bar-to-seed-goal-line-ruling-001', approvalBodySha: hash(seedGoalBody),
  goal: SEED_GOAL, assent: 'Yes I approve', decision: 'approve', artifactShown: true })
const seedRec: MoveRecord = { move: 'openUp', interview: seedChat }

describe('interview acceptance alternative', () => {
  it('exposes optional routes without replacing the six questions', () => {
    const n = nextMove(ledger)
    expect(n.needs).toContain('unpacking.q2')
    expect(n.alternatives?.map(a => a.mode)).toEqual(['ouroboros', 'chat'])
  })
  it('validates the retained bytes, scope and approval', () => expect(verifyInterview(w,'abc',state,approval)).toBeNull())
  it('accepts the owner’s exact goal approval only when the retained final answer agrees', () => {
    const assent = 'Yes, I approve this goal'
    const approvedState = new TextEncoder().encode(JSON.stringify({ interview_id: 'interview_test', status: 'completed',
      ambiguity_score: 0.1435, requirement_input_revision: 2, completion_candidate_streak: 2,
      rounds: [
        { round_number: 1, question: 'What is the goal?', user_response: 'Plant the original BAR', provenance: 'user' },
        { round_number: 2, question: 'Approve this goal?', user_response: `[from-user] ${assent}`, provenance: 'user' },
      ] }))
    const approvedDoc = { body: `Plant the original BAR\n${assent}`, links: [{ to: 'ticket:abc', kind: 'cites' }] }
    const approvedWitness = { ...w, stateSha: hash(approvedState), revision: 2, goal: 'Plant the original BAR',
      assent, approvalBodySha: hash(approvedDoc.body) }
    expect(verifyInterview(approvedWitness, 'abc', approvedState, approvedDoc)).toBeNull()
    const changedState = new TextEncoder().encode(new TextDecoder().decode(approvedState).replace(assent, 'No'))
    expect(verifyInterview({ ...approvedWitness, stateSha: hash(changedState) }, 'abc', changedState, approvedDoc))
      .toBe('goal approval does not match the final retained user answer')
  })
  it('accepts the seed chat interview and its real reported feelings', () => {
    expect(verifyInterview(seedChat, SEED_TICKET, seedAnswers, seedGoal, seedCharge)).toBeNull()
    expect(checkMove([{ move: 'wakeUp', cites: [`ticket:${SEED_TICKET}`] }], seedRec, { actor: 'agent', interviewVerified: true })).toEqual({ ok: true })
  })
  it('refuses chat provenance with changed answers, feelings, goal, assent or ticket', () => {
    expect(verifyInterview({ ...seedChat, source: 'chat', reportedFeelings: [{ ...SEED_FEELINGS[0], strength: 5 }, ...SEED_FEELINGS.slice(1)] }, SEED_TICKET, seedAnswers, seedGoal, seedCharge)).not.toBeNull()
    expect(verifyInterview(seedChat, SEED_TICKET, { body: seedAnswersBody + ' changed' }, seedGoal, seedCharge)).not.toBeNull()
    expect(verifyInterview({ ...seedChat, source: 'chat', assent: 'No' }, SEED_TICKET, seedAnswers, seedGoal, seedCharge)).not.toBeNull()
    expect(verifyInterview({ ...seedChat, source: 'chat', goal: 'A different goal' }, SEED_TICKET, seedAnswers, seedGoal, seedCharge)).not.toBeNull()
    expect(verifyInterview(seedChat, 'cmy4otwcr0u5z9o99v0ww3tqa', seedAnswers, seedGoal, seedCharge)).not.toBeNull()
    expect(verifyInterview(seedChat, SEED_TICKET, seedAnswers, seedGoal, { charges: [] })).not.toBeNull()
  })
  it('requires actual receiver verification, not caller fields', () => {
    expect(checkMove(ledger,rec,{actor:'agent'}).ok).toBe(false)
    expect(checkMove(ledger,rec,{actor:'agent',interviewVerified:true}).ok).toBe(true)
    expect(checkMove([],rec,{actor:'agent',interviewVerified:true}).ok).toBe(false)
  })
  it('rejects unapproved or changed source and wrong ticket', () => {
    expect(verifyInterview({...w,assent:'No'},'abc',state,approval)).not.toBeNull()
    expect(verifyInterview({...w,goal:'different'},'abc',state,approval)).not.toBeNull()
    expect(verifyInterview(w,'different',state,approval)).not.toBeNull()
    expect(verifyInterview(w,'abc',new Uint8Array([...state,32]),approval)).not.toBeNull()
    expect(verifyInterview({...w,revision:2},'abc',state,approval)).not.toBeNull()
    expect(OuroborosInterviewSchema.safeParse({...w,artifactShown:false}).success).toBe(false)
    expect(OuroborosInterviewSchema.safeParse({...w,statePath:'../../secret.json'}).success).toBe(false)
  })
  it('keeps interview receipt identity across date, host and result wording', () => {
    const a = buildMoveLog({ ticket: 'abc', move: 'openUp', result: 'Accepted', agent: 'claude', at: '2026-12-26T00:00:00Z', record: rec })
    const b = buildMoveLog({ ticket: 'abc', move: 'openUp', result: 'Replayed', agent: 'chatgpt', at: '2026-12-27T00:00:00Z', record: rec })
    const c = buildMoveLog({ ticket: 'abc', move: 'openUp', result: 'Accepted', at: '2026-12-26T00:00:00Z', record: { ...rec, frame: 'bar:abc' } })
    expect(a.ok && b.ok && c.ok).toBe(true)
    if (a.ok && b.ok && c.ok) {
      expect(a.docId).toBe(b.docId)
      expect(c.docId).not.toBe(a.docId)
      expect(a.data.links).toContainEqual({ to: 'record:record-test', kind: 'cites' })
    }
  })
  it('writes his reported feelings and cites the chat answers, charge card and goal', () => {
    const built = buildMoveLog({ ticket: SEED_TICKET, move: 'openUp', result: 'Open Up from his chat interview', agent: 'claude', at: '2026-12-27T21:00:00Z', record: seedRec })
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.data.body).toContain('His reported feelings: Bliss 4, Triumph 2, Peace 1, Excitement 2, Poignance 1, Frustration 2, Apathy 2.')
      expect(built.data.links).toContainEqual({ to: 'record:bar-to-seed-open-up-answers-001', kind: 'cites' })
      expect(built.data.links).toContainEqual({ to: 'record:bar-to-seed-goal-line-ruling-001', kind: 'cites' })
      expect(built.data.links).toContainEqual({ to: 'row:bar-to-seed-open-up-charge-1', kind: 'cites' })
    }
  })
  it('rejects mixing award or roll paths and leaves EA gap explicit', () => {
    expect(checkMove(ledger,{...rec,rolls:[]},{actor:'agent',interviewVerified:true}).ok).toBe(false)
    expect(checkMove(ledger,{...rec,proposedVibeulons:[{origin:'rolled'}]},{actor:'agent',interviewVerified:true}).ok).toBe(false)
    expect(nextMove([...ledger,rec]).needs.join(' ')).toContain('EA pairing unknown')
    expect(parseMoveRecord(rec).ok).toBe(true)
  })
})
