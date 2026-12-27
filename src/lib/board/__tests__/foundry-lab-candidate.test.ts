import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { APPROVED_CANDIDATE, CANDIDATE, fetchCandidate, newCandidatePending, verifyClosure, verifyCandidateRequest } from '../foundry-lab-bridge'

// SYNTHETIC bytes with the real fixture's length; the real sha is refused unless the bytes are the real file.
const win = {}; const ORIGIN = 'null'
const ref = { fileId: CANDIDATE.fileId, sha: CANDIDATE.sha, bytes: CANDIDATE.bytes }
const req = (p: { nonce: string }, over: Record<string, unknown> = {}, source: unknown = win, origin = ORIGIN) => ({ source, origin, data: { type: 'request-package', nonce: p.nonce, ref, ...over } })

describe('candidate request gate (read-only)', () => {
  it('accepts exact frame, origin, nonce, ref once; refuses replay', () => {
    const p = newCandidatePending(win, ORIGIN)
    expect(verifyCandidateRequest(p, req(p))).toEqual({ ok: true })
    expect(verifyCandidateRequest(p, req(p))).toEqual({ ok: false, gate: 'replayed-request' })
  })
  it('refuses wrong frame, origin, nonce, ref, type, expiry', () => {
    const p = () => newCandidatePending(win, ORIGIN, 0)
    let q = p(); expect(verifyCandidateRequest(q, req(q, {}, {}), 1)).toEqual({ ok: false, gate: 'wrong-source-frame' })
    expect(verifyCandidateRequest(q, req(q, {}, win, 'https://evil.example'), 1)).toEqual({ ok: false, gate: 'wrong-origin' })
    expect(verifyCandidateRequest(q, req(q, { nonce: 'x' }), 1)).toEqual({ ok: false, gate: 'wrong-nonce' })
    expect(verifyCandidateRequest(q, req(q, { ref: { ...ref, fileId: 'foundry-file-other' } }), 1)).toEqual({ ok: false, gate: 'wrong-ref' })
    expect(verifyCandidateRequest(q, req(q, { ref: { ...ref, bytes: 1 } }), 1)).toEqual({ ok: false, gate: 'wrong-ref' })
    expect(verifyCandidateRequest(q, req(q, { type: 'other' }), 1)).toEqual({ ok: false, gate: 'malformed-message' })
    expect(verifyCandidateRequest(q, req(q), 61_000)).toEqual({ ok: false, gate: 'expired-request' })
    expect(q.used).toBe(false)
    q = newCandidatePending(null, ORIGIN); expect(verifyCandidateRequest(q, { source: null, origin: ORIGIN, data: {} })).toEqual({ ok: false, gate: 'wrong-source-frame' })
  })
})

describe('closure pin', () => {
  const pin = { pageUrl: 'x', transformedHtmlSha: 'h', files: [{ path: 'a.js', sha: '1' }, { path: 'b.json', sha: '2' }] }
  it('holds while unpinned (no owner approval implied)', () => {
    expect(APPROVED_CANDIDATE).toBeNull()
    expect(verifyClosure(null, pin.files)).toEqual({ ok: false, gate: 'closure-not-pinned' })
  })
  it('refuses unknown, changed, missing, extra files', () => {
    expect(verifyClosure(pin, pin.files)).toEqual({ ok: true })
    expect(verifyClosure(pin, [pin.files[0], { path: 'b.json', sha: '3' }])).toEqual({ ok: false, gate: 'closure-sha-mismatch' })
    expect(verifyClosure(pin, [pin.files[0], { path: 'c.js', sha: '2' }])).toEqual({ ok: false, gate: 'closure-unknown-file' })
    expect(verifyClosure(pin, [pin.files[0]])).toEqual({ ok: false, gate: 'closure-file-set-mismatch' })
  })
})

describe('fetchCandidate via existing foundry-files route', () => {
  const body = Buffer.alloc(CANDIDATE.bytes, 'a')
  const mk = (status: number, bytes: Buffer) => (async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url); expect(init?.credentials).toBe('same-origin'); expect(u).toContain(CANDIDATE.fileId)
    if (status !== 200) return new Response('{}', { status })
    if (!u.includes('part=')) return new Response(JSON.stringify({ chunks: [{ sha: createHash('sha256').update(bytes).digest('hex') }] }))
    return new Response(new Uint8Array(bytes))
  }) as typeof fetch
  it('unauthorized and corrupt bytes refuse (sha is the real fixture sha)', async () => {
    expect(await fetchCandidate(mk(401, body))).toEqual({ ok: false, gate: 'unauthorized' })
    expect(await fetchCandidate(mk(404, body))).toEqual({ ok: false, gate: 'record-missing' })
    expect(await fetchCandidate(mk(200, body))).toEqual({ ok: false, gate: 'readback-sha-mismatch' })
    expect(await fetchCandidate(mk(200, body.subarray(1)))).toEqual({ ok: false, gate: 'readback-size-mismatch' })
  })
})
