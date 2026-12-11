import { describe, expect, it, vi } from 'vitest'
import { importSubmission, openRound, readEvidence, redact, type Json, type Store } from '../review-receiver'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { callReviewTool } from '../../mcp/review-tools'


/** In-memory store: per-key promise-chain lock stands in for pg_advisory_xact_lock; the awaited get/put yield between check and write. */
function memStore() {
  const rows = new Map<string, Json>(); const locks = new Map<string, Promise<unknown>>(); let writes = 0
  const store: Store = {
    async transaction(key, fn) {
      const prev = locks.get(key) ?? Promise.resolve()
      const run = prev.then(() => fn({
        async get(id) { await new Promise(r => setTimeout(r, 2)); return rows.get(id) ?? null },
        async put(id, d) { await new Promise(r => setTimeout(r, 2)); rows.set(id, d); writes++ },
      }))
      locks.set(key, run.catch(() => undefined)); return run
    },
  }
  return { store, rows, writes: () => writes }
}
/** Same store without the lock: proves the concurrency test can detect a race. */
function racyStore() {
  const m = memStore(); const s: Store = { transaction: (_k, fn) => m.store.transaction(Math.random().toString(), fn) }
  return { ...m, store: s }
}

const SRC = 'mcp:council-token'
const round = {
  roundId: 'r1', specimenId: 'integrated-homestead-inventory-001', artifact: 'fixture-desk', artifactVersion: 'fixture-v1',
  revision: 'abcdef1234567', entrypoint: 'play/index.html', publicationReceipt: { receipt: 'integrated-homestead-inventory-001-receipt' },
  rubric: { id: 'homestead-rubric', version: '1', criteria: [{ id: 'inventory-toggle' }, { id: 'visual-integration' }] },
  assignments: [{ assignmentRef: 'asg-phone', reviewerRef: 'fixture-phone', role: 'reviewer' }, { assignmentRef: 'asg-desktop', reviewerRef: 'fixture-desktop', role: 'reviewer' }],
}
const sub = (o: Json = {}): Json => ({
  roundId: 'r1', submissionId: 'fixture-a', artifact: 'fixture-desk', artifactVersion: 'fixture-v1', revision: 'abcdef1234567',
  rubric: { id: 'homestead-rubric', version: '1' }, assignmentRef: 'asg-phone', finalized: true, capturedAt: '2026-12-11T10:00:00Z',
  device: 'phone fixture', outcomes: { 'inventory-toggle': 'PASS', 'visual-integration': 'UNCLEAR' }, ...o,
})
async function opened() { const m = memStore(); await openRound(m.store, round, SRC); return m }

describe('openRound', () => {
  it('writes once, replays same, refuses a different binding', async () => {
    const m = memStore()
    expect((await openRound(m.store, round, SRC)).result).toBe('written')
    expect((await openRound(m.store, round, SRC)).result).toBe('already_present')
    const r = await openRound(m.store, { ...round, revision: 'fffffff9999' }, SRC)
    expect(r.code).toBe('ROUND_CONFLICT'); expect(m.writes()).toBe(1)
  })
  it('refuses capability-url entrypoints and role other than reviewer', async () => {
    const m = memStore()
    expect((await openRound(m.store, { ...round, entrypoint: 'https://x.example/p?invite=abc' }, SRC)).code).toBe('BAD_INPUT')
    expect((await openRound(m.store, { ...round, assignments: [{ assignmentRef: 'a', reviewerRef: 'b', role: 'owner' }] }, SRC)).code).toBe('BAD_ASSIGNMENTS')
  })
})

describe('importSubmission', () => {
  it('imports two reviewers, all four outcomes preserved, read back', async () => {
    const m = await opened()
    const a = await importSubmission(m.store, sub(), SRC)
    const b = await importSubmission(m.store, sub({ submissionId: 'fixture-b', assignmentRef: 'asg-desktop', device: 'desktop fixture', outcomes: { 'inventory-toggle': 'FAIL', 'visual-integration': 'UNTESTED' } }), SRC)
    expect([a.result, b.result]).toEqual(['written', 'written'])
    expect(a.evidenceId).toBe('review-ev-fixture-a'); expect(a.promoted).toBe(false); expect(a.workTicketCreated).toBe(false)
    const seen: string[] = []
    for (const id of ['fixture-a', 'fixture-b']) {
      const r = await readEvidence(m.store, id)
      expect(r.digestMatches).toBe(true)
      seen.push(...Object.values(((r.evidence!.content as Json).outcomes) as Json) as string[])
      expect((r.evidence!.provenance as Json).qualification).toBeNull()
    }
    expect(seen.sort()).toEqual(['FAIL', 'PASS', 'UNCLEAR', 'UNTESTED'])
  })
  it('retry is already_present with zero writes and same id/digest', async () => {
    const m = await opened(); const a = await importSubmission(m.store, sub(), SRC); const w = m.writes()
    const b = await importSubmission(m.store, sub(), SRC)
    expect(b.result).toBe('already_present'); expect(b.rowsWritten).toBe(0)
    expect(b.evidenceId).toBe(a.evidenceId); expect(b.digest).toBe(a.digest); expect(m.writes()).toBe(w)
  })
  it('concurrent duplicates write exactly one row', async () => {
    const m = await opened(); const w = m.writes()
    const rs = await Promise.all(Array.from({ length: 8 }, () => importSubmission(m.store, sub(), SRC)))
    expect(rs.filter(r => r.result === 'written')).toHaveLength(1)
    expect(rs.filter(r => r.result === 'already_present')).toHaveLength(7); expect(m.writes() - w).toBe(1)
  })
  it('concurrent conflicting payloads: one wins, the rest refuse, first preserved', async () => {
    const m = await opened()
    const rs = await Promise.all([sub(), sub({ outcomes: { 'inventory-toggle': 'FAIL', 'visual-integration': 'PASS' } }), sub({ outcomes: { 'inventory-toggle': 'UNCLEAR', 'visual-integration': 'PASS' } })].map(s => importSubmission(m.store, s, SRC)))
    expect(rs.filter(r => r.result === 'written')).toHaveLength(1)
    expect(rs.filter(r => r.code === 'SUBMISSION_CONFLICT')).toHaveLength(2)
  })
  it('the race test can detect a missing lock', async () => {
    const m = racyStore(); await openRound(m.store, round, SRC)
    await Promise.all(Array.from({ length: 4 }, () => importSubmission(m.store, sub(), SRC)))
    expect(m.writes()).toBeGreaterThan(2) // round + more than one evidence write without the lock
  })
  it('conflicting reuse refuses and preserves the first', async () => {
    const m = await opened(); const a = await importSubmission(m.store, sub(), SRC)
    const c = await importSubmission(m.store, sub({ outcomes: { 'inventory-toggle': 'FAIL', 'visual-integration': 'PASS' } }), SRC)
    expect(c.code).toBe('SUBMISSION_CONFLICT'); expect(c.digest).toBe(a.digest)
    expect((await readEvidence(m.store, 'fixture-a')).evidence!.digest).toBe(a.digest)
  })
  it.each([
    ['ROUND_MISMATCH', { roundId: 'other' }],
    ['ARTIFACT_MISMATCH', { artifactVersion: 'fixture-v2' }],
    ['REVISION_MISMATCH', { revision: 'deadbeef0000' }],
    ['RUBRIC_MISMATCH', { rubric: { id: 'homestead-rubric', version: '2' } }],
    ['REVIEWER_NOT_ASSIGNED', { assignmentRef: 'asg-stranger' }],
    ['REVIEWER_MISMATCH', { reviewerRef: 'fixture-desktop' }],
    ['ROLE_MISMATCH', { role: 'owner' }],
    ['MISSING_CRITERION', { outcomes: { 'inventory-toggle': 'PASS' } }],
    ['UNKNOWN_CRITERION', { outcomes: { 'inventory-toggle': 'PASS', 'visual-integration': 'PASS', extra: 'PASS' } }],
    ['BAD_OUTCOME', { outcomes: { 'inventory-toggle': 'pass', 'visual-integration': 'PASS' } }],
    ['NOT_FINALIZED', { finalized: false }],
    ['EVIDENCE_REF_NOT_APPROVED', { evidenceRefs: ['a'.repeat(64)] }],
  ])('rejects %s with no write', async (code, over) => {
    const m = await opened(); const w = m.writes()
    const r = await importSubmission(m.store, sub(over as Json), SRC)
    expect(r.code).toBe(code); expect(r.ok).toBe(false); expect(r.rowsWritten).toBe(0); expect(m.writes()).toBe(w)
    expect(r.promoted).toBe(false); expect(r.workTicketCreated).toBe(false)
  })
  it('wrong-round reuse of a submission id is a conflict, never a second row', async () => {
    const m = await opened(); await openRound(m.store, { ...round, roundId: 'r2' }, SRC)
    await importSubmission(m.store, sub(), SRC)
    const r = await importSubmission(m.store, sub({ roundId: 'r2' }), SRC)
    expect(r.code).toBe('SUBMISSION_CONFLICT')
  })
  it('redacts capability urls and tokens in notes', async () => {
    const m = await opened()
    const r = await importSubmission(m.store, sub({ notes: { 'inventory-toggle': 'see https://mostra.example/s/abc?k=1 Bearer abcdefghijkl' } }), SRC)
    expect(r.redactions).toBe(2)
    const body = JSON.stringify((await readEvidence(m.store, 'fixture-a')).evidence)
    expect(body).not.toContain('mostra.example'); expect(body).not.toContain('abcdefghijkl')
    expect(redact('plain').count).toBe(0)
  })
})

describe('callReviewTool boundary', () => {
  it('refuses OAuth identities and passes the operator, stamping provenance', async () => {
    const m = memStore()
    const denied = await callReviewTool('review_round_open', { round }, { via: 'oauth', playerId: 'p', clientId: 'c' }, m.store)
    expect(denied!.isError).toBe(true); expect(JSON.parse(denied!.content[0].text).code).toBe('OPERATOR_ONLY'); expect(m.writes()).toBe(0)
    const ok = await callReviewTool('review_round_open', { round, by: 'op' }, { via: 'council-token' }, m.store)
    expect(JSON.parse(ok!.content[0].text).postedAs).toContain('mcp:council-token')
    expect(await callReviewTool('post_rows', {}, { via: 'council-token' }, m.store)).toBeNull()
  })
})
