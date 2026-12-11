/**
 * @file Review evidence receiver (Mostra Council Integration 001, council record mostra-council-integration-001).
 * @description The operator opens a review round (versioned rubric, pinned publication, assigned reviewers) and imports
 * finalized reviewer submissions as candidate evidence records. Evidence is written once under a deterministic id:
 * an identical replay writes nothing, a different payload under a used submission id is refused and the first record
 * stays. The check and the write run inside one `Store.transaction` keyed by the evidence id (Postgres: advisory
 * lock in the same DB transaction), so concurrent duplicates cannot both write. Nothing here promotes a board row,
 * files a WorkTicket or writes a qualification: transport provenance, reviewer attribution and owner qualification
 * are separate fields, and `qualification` is always null on import.
 */
import { createHash } from 'crypto'
import { canonical } from './session-write'

export const OUTCOMES = ['PASS', 'FAIL', 'UNCLEAR', 'UNTESTED'] as const
export type Outcome = (typeof OUTCOMES)[number]
export const MAX_NOTE = 1000
export const MAX_CRITERIA = 50
export const MAX_ASSIGNMENTS = 20

export type Json = Record<string, unknown>
/** One transaction scope: reads and writes of records by docId, serialised on `key`. */
export interface Tx {
  get(docId: string): Promise<Json | null>
  put(docId: string, data: Json, source: string): Promise<void>
}
export interface Store { transaction<T>(key: string, fn: (tx: Tx) => Promise<T>): Promise<T> }

export type Receipt = {
  ok: boolean
  result: 'written' | 'already_present' | 'rejected'
  code?: string
  detail?: string
  roundId?: string
  artifact?: string
  artifactVersion?: string
  submissionId?: string
  evidenceId?: string
  digest?: string
  rowsWritten: number
  promoted: false
  workTicketCreated: false
  postedAs?: string
  redactions?: number
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const REV = /^[A-Za-z0-9._-]{7,128}$/
const SHA = /^[0-9a-f]{64}$/
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
export const sha256 = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex')
const slug = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '-')
export const roundDocId = (roundId: string) => `review-round-${slug(roundId)}`
export const evidenceDocId = (submissionId: string) => `review-ev-${slug(submissionId)}`

const reject = (code: string, detail: string, extra: Partial<Receipt> = {}): Receipt =>
  ({ ok: false, result: 'rejected', code, detail, rowsWritten: 0, promoted: false, workTicketCreated: false, ...extra })

/** Provider tokens and capability URLs never reach a record or receipt. */
export function redact(text: string): { text: string; count: number } {
  let count = 0
  const sub = (re: RegExp, to: string) => { text = text.replace(re, () => { count++; return to }) }
  sub(/https?:\/\/[^\s"'<>]+/gi, '[redacted-url]')
  sub(/\b(?:Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '[redacted-token]')
  sub(/\b(?:gh[pousr]_|sk-|xox[abprs]-)[A-Za-z0-9_-]{8,}/g, '[redacted-token]')
  return { text, count }
}

function record(id: string, title: string, body: Json) {
  return { kind: 'research', path: `council/research/${id}.md`, title, status: 'candidate', body: JSON.stringify(body) }
}
const bodyOf = (d: Json | null): Json | null => {
  if (!d) return null
  try { const b = JSON.parse(str(d.body)); return isObj(b) ? b : null } catch { return null }
}

/** Open (register) a round. Identical reopen is `already_present`; a different binding under the same id is refused. */
export async function openRound(store: Store, input: unknown, source: string): Promise<Receipt> {
  if (!isObj(input)) return reject('BAD_INPUT', 'round must be an object')
  const roundId = str(input.roundId), specimenId = str(input.specimenId), artifact = str(input.artifact)
  const artifactVersion = str(input.artifactVersion), revision = str(input.revision), entrypoint = str(input.entrypoint)
  if (![roundId, specimenId, artifact, artifactVersion].every(s => ID.test(s))) return reject('BAD_INPUT', 'roundId, specimenId, artifact, artifactVersion are ids [A-Za-z0-9._-]')
  if (!REV.test(revision)) return reject('BAD_INPUT', 'revision must be an immutable digest or commit id (7-128 chars)', { roundId })
  if (!entrypoint || entrypoint.length > 300 || /^https?:\/\//i.test(entrypoint) && /[?#]/.test(entrypoint)) return reject('BAD_INPUT', 'entrypoint is a path or plain url, without query or fragment (capability urls stay out of records)', { roundId })
  if (!isObj(input.publicationReceipt) || !Object.keys(input.publicationReceipt).length) return reject('BAD_INPUT', 'publicationReceipt object required', { roundId })
  const rub = input.rubric
  if (!isObj(rub) || !ID.test(str(rub.id)) || !ID.test(str(rub.version)) || !Array.isArray(rub.criteria) || !rub.criteria.length || rub.criteria.length > MAX_CRITERIA)
    return reject('BAD_RUBRIC', 'rubric needs id, version and 1-50 criteria', { roundId })
  const criteria: { id: string; required: boolean }[] = []
  for (const c of rub.criteria) {
    if (!isObj(c) || !ID.test(str(c.id)) || criteria.some(x => x.id === c.id)) return reject('BAD_RUBRIC', 'criteria need unique ids', { roundId })
    criteria.push({ id: str(c.id), required: c.required !== false })
  }
  const asg = input.assignments
  if (!Array.isArray(asg) || !asg.length || asg.length > MAX_ASSIGNMENTS) return reject('BAD_ASSIGNMENTS', '1-20 assignments required', { roundId })
  const assignments: { assignmentRef: string; reviewerRef: string; role: string }[] = []
  for (const a of asg) {
    if (!isObj(a) || !ID.test(str(a.assignmentRef)) || !ID.test(str(a.reviewerRef)) || a.role !== 'reviewer' || assignments.some(x => x.assignmentRef === a.assignmentRef))
      return reject('BAD_ASSIGNMENTS', 'each assignment: unique opaque assignmentRef, reviewerRef, role "reviewer" (no invite urls)', { roundId })
    assignments.push({ assignmentRef: str(a.assignmentRef), reviewerRef: str(a.reviewerRef), role: 'reviewer' })
  }
  const approved = Array.isArray(input.approvedEvidence) ? input.approvedEvidence : []
  if (!approved.every(h => typeof h === 'string' && SHA.test(h))) return reject('BAD_INPUT', 'approvedEvidence are sha256 hex digests', { roundId })
  const binding: Json = { roundId, specimenId, artifact, artifactVersion, revision, entrypoint,
    publicationReceipt: input.publicationReceipt, rubric: { id: str(rub.id), version: str(rub.version), criteria },
    assignments, approvedEvidence: [...approved].sort() }
  const digest = sha256(binding)
  const docId = roundDocId(roundId)
  const base = { roundId, artifact, artifactVersion }
  return store.transaction(docId, async tx => {
    const prev = bodyOf(await tx.get(docId))
    if (prev) return prev.digest === digest
      ? { ok: true, result: 'already_present', digest, ...base, rowsWritten: 0, promoted: false, workTicketCreated: false } as Receipt
      : reject('ROUND_CONFLICT', 'round id already bound to a different binding; open a new round', { ...base, digest: str(prev.digest) })
    await tx.put(docId, record(docId, `Review round ${roundId}`, { type: 'review-round', ...binding, digest, status: 'open', qualification: null }), source)
    return { ok: true, result: 'written', digest, ...base, postedAs: source, rowsWritten: 1, promoted: false, workTicketCreated: false } as Receipt
  })
}

/** Import one finalized submission. Role is never taken from the client; a declared role or reviewer must match the assignment. */
export async function importSubmission(store: Store, input: unknown, source: string): Promise<Receipt> {
  if (!isObj(input)) return reject('BAD_INPUT', 'submission must be an object')
  const roundId = str(input.roundId), submissionId = str(input.submissionId)
  if (!ID.test(roundId) || !ID.test(submissionId)) return reject('BAD_INPUT', 'roundId and submissionId are ids [A-Za-z0-9._-]', { submissionId: submissionId || undefined })
  const evId = evidenceDocId(submissionId)
  const ctx = { roundId, submissionId, artifact: str(input.artifact) || undefined, artifactVersion: str(input.artifactVersion) || undefined }
  return store.transaction(evId, async tx => {
    const round = bodyOf(await tx.get(roundDocId(roundId)))
    if (!round || round.type !== 'review-round') return reject('ROUND_MISMATCH', 'no such round', ctx)
    if (input.finalized !== true) return reject('NOT_FINALIZED', 'only finalized submissions are imported', ctx)
    if (input.artifact !== round.artifact || input.artifactVersion !== round.artifactVersion) return reject('ARTIFACT_MISMATCH', 'artifact or version differs from the round binding', ctx)
    if (input.revision !== round.revision) return reject('REVISION_MISMATCH', 'tested revision differs from the pinned revision; open a new round', ctx)
    const rb = round.rubric as { id: string; version: string; criteria: { id: string; required: boolean }[] }
    const rubric = input.rubric
    if (!isObj(rubric) || rubric.id !== rb.id || rubric.version !== rb.version) return reject('RUBRIC_MISMATCH', 'rubric id/version differs from the round', ctx)
    const assignment = (round.assignments as { assignmentRef: string; reviewerRef: string; role: string }[]).find(a => a.assignmentRef === input.assignmentRef)
    if (!assignment) return reject('REVIEWER_NOT_ASSIGNED', 'assignmentRef is not assigned in this round', ctx)
    if (input.reviewerRef !== undefined && input.reviewerRef !== assignment.reviewerRef) return reject('REVIEWER_MISMATCH', 'reviewer does not match the assignment', ctx)
    if (input.role !== undefined && input.role !== assignment.role) return reject('ROLE_MISMATCH', 'declared role differs from the assignment role; role is taken from the round only', ctx)
    const capturedAt = str(input.capturedAt)
    if (!capturedAt || Number.isNaN(Date.parse(capturedAt))) return reject('BAD_INPUT', 'capturedAt must be a timestamp', ctx)
    const outcomes = input.outcomes
    if (!isObj(outcomes)) return reject('BAD_INPUT', 'outcomes must map criterion id to outcome', ctx)
    for (const k of Object.keys(outcomes)) {
      if (!rb.criteria.some(c => c.id === k)) return reject('UNKNOWN_CRITERION', `criterion ${k.slice(0, 60)} is not in the rubric`, ctx)
      if (!OUTCOMES.includes(outcomes[k] as Outcome)) return reject('BAD_OUTCOME', `outcome for ${k} must be one of ${OUTCOMES.join(', ')}`, ctx)
    }
    for (const c of rb.criteria) if (c.required && !(c.id in outcomes)) return reject('MISSING_CRITERION', `required criterion ${c.id} has no outcome (a missing check is never PASS)`, ctx)
    let redactions = 0
    const notes: Record<string, string> = {}
    if (input.notes !== undefined) {
      if (!isObj(input.notes)) return reject('BAD_INPUT', 'notes must map criterion id to text', ctx)
      for (const [k, v] of Object.entries(input.notes)) {
        if (!rb.criteria.some(c => c.id === k)) return reject('UNKNOWN_CRITERION', `note for unknown criterion ${k.slice(0, 60)}`, ctx)
        if (typeof v !== 'string' || v.length > MAX_NOTE) return reject('BAD_NOTE', `notes are text up to ${MAX_NOTE} characters`, ctx)
        const r = redact(v); redactions += r.count; notes[k] = r.text
      }
    }
    const refs = input.evidenceRefs === undefined ? [] : input.evidenceRefs
    if (!Array.isArray(refs) || refs.length > 20 || !refs.every(h => typeof h === 'string' && (round.approvedEvidence as string[]).includes(h)))
      return reject('EVIDENCE_REF_NOT_APPROVED', 'evidenceRefs must be hashes the round lists as approved', ctx)
    let device = ''
    if (input.device !== undefined) { device = redact(str(input.device).slice(0, 100)).text }
    const content: Json = { roundId, submissionId, artifact: round.artifact, artifactVersion: round.artifactVersion, revision: round.revision,
      rubric: { id: rb.id, version: rb.version }, assignmentRef: assignment.assignmentRef, capturedAt,
      outcomes: Object.fromEntries(Object.keys(outcomes).sort().map(k => [k, outcomes[k]])), notes, evidenceRefs: [...(refs as string[])].sort(), device }
    const digest = sha256(content)
    const done = { roundId, artifact: str(round.artifact), artifactVersion: str(round.artifactVersion), submissionId, evidenceId: evId, digest, redactions }
    const prev = await tx.get(evId)
    if (prev) {
      const pb = bodyOf(prev)
      return pb && pb.digest === digest
        ? { ok: true, result: 'already_present', ...done, rowsWritten: 0, promoted: false, workTicketCreated: false } as Receipt
        : reject('SUBMISSION_CONFLICT', 'submission id already holds different evidence; the first record is preserved', { ...ctx, evidenceId: evId, digest: pb ? str(pb.digest) : undefined })
    }
    const body: Json = { type: 'review-evidence', content, digest,
      provenance: { transport: source, reviewerAttribution: { reviewerRef: assignment.reviewerRef, role: assignment.role, basis: 'assignment-link possession; not a verified identity' },
        qualification: null }, status: 'candidate' }
    await tx.put(evId, record(evId, `Review evidence ${submissionId}`, body), source)
    return { ok: true, result: 'written', ...done, postedAs: source, rowsWritten: 1, promoted: false, workTicketCreated: false } as Receipt
  })
}

/** Read evidence back and re-derive its digest, so a reader need not trust the stored one. */
export async function readEvidence(store: Store, submissionId: string): Promise<{ found: boolean; evidenceId: string; digestMatches?: boolean; evidence?: Json }> {
  const evidenceId = evidenceDocId(submissionId)
  return store.transaction(evidenceId, async tx => {
    const b = bodyOf(await tx.get(evidenceId))
    if (!b) return { found: false, evidenceId }
    return { found: true, evidenceId, digestMatches: sha256(b.content) === b.digest, evidence: b }
  })
}
