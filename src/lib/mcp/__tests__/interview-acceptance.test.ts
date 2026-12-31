import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { auditFrame, checkMove, InterviewSchema, ChatInterviewSchema, OuroborosInterviewSchema, nextMove, parseMoveRecord, type MoveRecord } from '@/lib/board/move-rules'
import { buildMoveLog } from '@/lib/board/move-log'
import { verifiedInterviewsForAudit, verifyInterview, verifyRetainedInterview } from '../interview-acceptance'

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
const seedChat = ChatInterviewSchema.parse({ source: 'chat', sessionId: SEED_SESSION,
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

describe('audit of retained interview receipts', () => {
  const kitReaders = {
    readKitFile: async (_path: string) => ({ entry: { sha: w.stateSha, size: state.byteLength },
      body: new Response(state).body! }),
    latestDoc: async (_board: string, _collection: string, _id: string) => approval,
  }
  const chatReaders = {
    readKitFile: async (_path: string) => null,
    latestDoc: async (_board: string, collection: string, id: string) =>
      collection === 'questions' && id === 'bar-to-seed-open-up-charge-1' ? seedCharge :
      id === 'bar-to-seed-open-up-answers-001' ? seedAnswers :
      id === 'bar-to-seed-goal-line-ruling-001' ? seedGoal : null,
  }
  it('passes an Ouroboros receipt only with exact retained witness verification', async () => {
    const records = [...ledger, rec]
    expect(auditFrame(records).gaps).toHaveLength(1)
    expect(await verifyRetainedInterview(w, 'abc', kitReaders)).toBeNull()
    const verified = await verifiedInterviewsForAudit(records, 'root', 'abc', kitReaders)
    expect(auditFrame(records, 'root', verified).gaps).toEqual([])
  })
  it('re-audits the Batch 14 verbatim goal assent against the final retained user answer', async () => {
    const assent = 'Yes, I approve this goal'
    const approvedDoc = { body: `${w.goal}\n${assent}`, links: approval.links }
    const witnessFor = (final: string) => {
      const bytes = new TextEncoder().encode(JSON.stringify({ interview_id: w.sessionId, status: 'completed',
        ambiguity_score: 0.1435, requirement_input_revision: 2, completion_candidate_streak: 2,
        rounds: [
          { round_number: 1, question: 'Goal?', user_response: w.goal, provenance: 'user' },
          { round_number: 2, question: 'Approve?', user_response: `[from-user] ${final}`, provenance: 'user' },
        ] }))
      const interview = { ...w, revision: 2, assent, stateSha: hash(bytes), approvalBodySha: hash(approvedDoc.body) }
      const record: MoveRecord = { move: 'openUp', interview }
      const readers = {
        readKitFile: async () => ({ entry: { sha: interview.stateSha, size: bytes.byteLength }, body: new Response(bytes).body! }),
        latestDoc: async () => approvedDoc,
      }
      return { records: [...ledger, record], readers }
    }
    for (const final of [assent, 'No']) {
      const { records, readers } = witnessFor(final)
      const verified = await verifiedInterviewsForAudit(records, 'root', 'abc', readers)
      expect(auditFrame(records, 'root', verified).gaps).toHaveLength(final === assent ? 0 : 1)
    }
  })
  it('passes the retained chat receipt using its real answers, approval and charge', async () => {
    const records = [{ move: 'wakeUp', cites: [`ticket:${SEED_TICKET}`] } as MoveRecord, seedRec]
    const verified = await verifiedInterviewsForAudit(records, 'root', SEED_TICKET, chatReaders)
    expect(auditFrame(records, 'root', verified).gaps).toEqual([])
  })
  it('keeps the gap on wrong ticket, missing state, changed approval or failed read', async () => {
    const records = [...ledger, rec]
    for (const [ticket, readers] of [
      ['another', kitReaders],
      ['abc', { ...kitReaders, readKitFile: async () => null }],
      ['abc', { ...kitReaders, latestDoc: async () => ({ ...approval, body: 'changed' }) }],
      ['abc', { ...kitReaders, readKitFile: async () => { throw new Error('unavailable') } }],
    ] as const) {
      const verified = await verifiedInterviewsForAudit(records, 'root', ticket, readers)
      expect(auditFrame(records, 'root', verified).gaps).toHaveLength(1)
    }
  })
  it('does not let one verified receipt bless a different record or a mixed Open Up', async () => {
    const other = { ...rec, interview: { ...w, goal: 'changed' } }
    const mixed = { ...rec, rolls: [] }
    const records = [...ledger, rec, other, mixed]
    const verified = await verifiedInterviewsForAudit(records, 'root', 'abc', kitReaders)
    expect(auditFrame(records, 'root', verified).gaps).toHaveLength(2)
    expect(auditFrame([{ ...rec }], 'root', verified).gaps).toHaveLength(1)
  })
  it('does not read out-of-frame interviews and does not trust caller verification flags', async () => {
    const forged = { ...rec, frame: 'bar:abc', interviewVerified: true }
    let reads = 0
    const readers = { ...kitReaders, readKitFile: async (path: string) => { reads++; return kitReaders.readKitFile(path) } }
    const verified = await verifiedInterviewsForAudit([forged], 'root', 'abc', readers)
    expect(reads).toBe(0)
    expect(auditFrame([forged], 'bar:abc', verified).gaps).toHaveLength(1)
    const poisoned = { ...rec, interviewVerified: true }
    const noRetainedState = { ...kitReaders, readKitFile: async () => null }
    const unverified = await verifiedInterviewsForAudit([poisoned], 'root', 'abc', noRetainedState)
    expect(auditFrame([poisoned], 'root', unverified).gaps).toHaveLength(1)
  })
  it('does not substitute owner evidence or caller flags for a named agent decision', async () => {
    const interview = InterviewSchema.parse({
      source: 'agent-ouroboros', sessionId: w.sessionId, statePath: w.statePath,
      stateSha: w.stateSha, revision: w.revision, sourceRecord: 'source-record',
      actorPlayerId: 'actor-player', goal: w.goal, decision: 'choose',
    })
    const record = { move: 'openUp' as const, interview, interviewVerified: true }
    expect(await verifyRetainedInterview(interview, 'abc', kitReaders)).not.toBeNull()
    const verified = await verifiedInterviewsForAudit([record], 'root', 'abc', kitReaders)
    expect(auditFrame([record], 'root', verified).gaps).toHaveLength(1)
  })
})
