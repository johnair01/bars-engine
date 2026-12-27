// Pure checks for the Foundry lab artifact bridge (spec foundry-lab-artifact-bridge-001, FR-001/FR-002).
// The trusted host page owns the nonce and the exact iframe window; the opaque-origin lab only hands over bytes.
// Nothing here talks to a store: the host uses the existing /api/board/foundry-files chunk/finalize/read routes.
export const FIXTURE = {
  researchId: 'character-package-foundry-001b-owner-receipt',
  sha: 'f00436fa8ccd49ac2e6eb793ee85e59e9374cef1efbff08f07bcfa9eda00702f',
  bytes: 879555,
} as const
export const MAX_RECEIPT_BYTES = 8192
export const MAX_ARTIFACT_BYTES = FIXTURE.bytes
// The lab revisions to embed. Null = not pinned: the host holds. The 001B pins (d825a37e, 9f258298) are no longer served and the
// live revisions (manufacture.js 1e311ec4, index.html cd0146e7) are unreviewed, so nothing is embedded until Wendell approves one.
export const APPROVED_LAB: { url: string; indexSha: string; scriptSha: string } | null = null

export type Refusal = { ok: false; gate: string }
export type Accepted = { ok: true; sha: string; size: number; json: unknown }
const refuse = (gate: string): Refusal => ({ ok: false, gate })

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export type Message = { source: unknown; data: unknown }
export type Pending = { nonce: string; frameWindow: unknown; researchId: string; used: boolean; expiresAt: number }

export function newPending(frameWindow: unknown, now = Date.now(), ttlMs = 5 * 60_000): Pending {
  const raw = crypto.getRandomValues(new Uint8Array(16))
  const nonce = Array.from(raw, b => b.toString(16).padStart(2, '0')).join('')
  return { nonce, frameWindow, researchId: FIXTURE.researchId, used: false, expiresAt: now + ttlMs }
}

/** Gate order: source frame, expiry/replay, nonce, shape, size, hash, JSON. Research ID/destination are never read from the message. */
export async function verifyArtifactMessage(
  pending: Pending, message: Message, now = Date.now(), expected: { sha: string; bytes: number } = FIXTURE,
): Promise<Accepted | Refusal> {
  if (!pending.frameWindow || message.source !== pending.frameWindow) return refuse('wrong-source-frame')
  if (pending.used) return refuse('replayed-request')
  if (now > pending.expiresAt) return refuse('expired-request')
  const data = message.data as { nonce?: unknown; artifact?: unknown } | null
  if (!data || typeof data !== 'object') return refuse('malformed-message')
  if (typeof data.nonce !== 'string' || data.nonce !== pending.nonce) return refuse('wrong-nonce')
  if (!(data.artifact instanceof ArrayBuffer)) return refuse('malformed-message')
  const bytes = data.artifact
  if (bytes.byteLength > MAX_ARTIFACT_BYTES) return refuse('oversized-input')
  if (bytes.byteLength !== expected.bytes) return refuse('size-mismatch')
  const sha = await sha256Hex(bytes)
  if (sha !== expected.sha) return refuse('sha-mismatch')
  let json: unknown
  try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { return refuse('malformed-package') }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return refuse('malformed-package')
  pending.used = true
  return { ok: true, sha, size: bytes.byteLength, json }
}

export type StoredReceipt = { fileId: string; sha: string; size: number; verified: boolean; associationAlreadyStored: boolean }

/** Independent readback: refetched chunks must concatenate to the expected whole file, whatever the server declared. */
export async function verifyReadback(chunks: ArrayBuffer[], expected: { sha: string; bytes: number } = FIXTURE): Promise<Refusal | { ok: true; sha: string; size: number }> {
  const size = chunks.reduce((n, c) => n + c.byteLength, 0)
  if (size !== expected.bytes) return refuse('readback-size-mismatch')
  const whole = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { whole.set(new Uint8Array(c), at); at += c.byteLength }
  const sha = await sha256Hex(whole.buffer)
  if (sha !== expected.sha) return refuse('readback-sha-mismatch')
  return { ok: true, sha, size }
}

/** The compact, non-secret receipt posted back to the exact frame window; at most 8192 UTF-8 bytes. */
export function compactReceipt(r: StoredReceipt, readbackVerified: boolean): string {
  const text = JSON.stringify({ fileId: r.fileId, sha: r.sha, size: r.size, verified: r.verified && readbackVerified, associationAlreadyStored: r.associationAlreadyStored })
  if (new TextEncoder().encode(text).length > MAX_RECEIPT_BYTES) throw new Error('receipt too large')
  return text
}

export const chunkPlan = (size: number, chunk = 4 * 1024 * 1024) => Array.from({ length: Math.ceil(size / chunk) }, (_, i) => [i * chunk, Math.min(size, (i + 1) * chunk)] as const)

// ---- 002 trusted host: read-only persistent-candidate playtest (spec foundry-lab-artifact-bridge-002). No upload, no write. ----
export const CANDIDATE = {
  fileId: 'foundry-file-2c83550c4c141f896b164fca32d15cf5c82d284f774b5a3d86e50e7a884a80e7',
  sha: 'fc078e4b3c539c87ac61de52ecb201937a611a7777373b3cf7e7d03d55795c0a',
  bytes: 879555,
} as const
export type CandidateFile = { path: string; sha: string }
/** Immutable reviewed closure: the page, every executable import, map/model, and the served-HTML transformation (the host-origin line). Null = unpinned, host holds. Pins are not owner approval. */
export type CandidateClosure = { pageUrl: string; files: readonly CandidateFile[]; transformedHtmlSha: string }
export const APPROVED_CANDIDATE: CandidateClosure | null = null

/** Refuse any served file set that is not exactly the pinned closure (unknown revision, missing, extra, or changed file). */
export function verifyClosure(pin: CandidateClosure | null, served: readonly CandidateFile[]): Refusal | { ok: true } {
  if (!pin) return refuse('closure-not-pinned')
  if (served.length !== pin.files.length) return refuse('closure-file-set-mismatch')
  const want = new Map(pin.files.map(f => [f.path, f.sha]))
  for (const f of served) {
    if (!want.has(f.path)) return refuse('closure-unknown-file')
    if (want.get(f.path) !== f.sha) return refuse('closure-sha-mismatch')
  }
  return { ok: true }
}

export type CandidateRequest = { source: unknown; origin: string; data: unknown }
export type CandidatePending = { nonce: string; frameWindow: unknown; expectedOrigin: string; used: boolean; expiresAt: number }
export const newCandidatePending = (frameWindow: unknown, expectedOrigin: string, now = Date.now(), ttlMs = 60_000): CandidatePending =>
  ({ ...newPending(frameWindow, now, ttlMs), expectedOrigin })

/** Child asks for bytes: {type:'request-package', nonce, ref:{fileId,sha,bytes}}. Authority is the exact window AND nonce AND exact ref; the origin must match the policy (opaque 'null' sandboxed frames are allowed only if the policy says so), never alone. */
export function verifyCandidateRequest(p: CandidatePending, m: CandidateRequest, now = Date.now()): Refusal | { ok: true } {
  if (!p.frameWindow || m.source !== p.frameWindow) return refuse('wrong-source-frame')
  if (m.origin !== p.expectedOrigin) return refuse('wrong-origin')
  if (p.used) return refuse('replayed-request')
  if (now > p.expiresAt) return refuse('expired-request')
  const d = m.data as { type?: unknown; nonce?: unknown; ref?: { fileId?: unknown; sha?: unknown; bytes?: unknown } } | null
  if (!d || typeof d !== 'object' || d.type !== 'request-package') return refuse('malformed-message')
  if (d.nonce !== p.nonce) return refuse('wrong-nonce')
  const r = d.ref
  if (!r || r.fileId !== CANDIDATE.fileId || r.sha !== CANDIDATE.sha || r.bytes !== CANDIDATE.bytes) return refuse('wrong-ref')
  p.used = true
  return { ok: true }
}

/** Reads the fixture through the existing owner-auth route, one fixed id, credentials stay in the parent. Bytes are re-verified before they go anywhere. */
export async function fetchCandidate(fetchFn: typeof fetch = fetch): Promise<Refusal | { ok: true; bytes: ArrayBuffer }> {
  const base = `/api/board/foundry-files?file=${encodeURIComponent(CANDIDATE.fileId)}`
  const meta = await fetchFn(base, { credentials: 'same-origin', cache: 'no-store' })
  if (meta.status === 401) return refuse('unauthorized')
  if (!meta.ok) return refuse('record-missing')
  const rec = (await meta.json()) as { chunks?: Array<{ sha: string }>; sha?: string }
  const n = rec.chunks?.length ?? 0
  if (!n || n > 4) return refuse('bad-chunk-list')
  const parts: ArrayBuffer[] = []
  for (let i = 0; i < n; i++) {
    const r = await fetchFn(`${base}&part=${i}`, { credentials: 'same-origin', cache: 'no-store' })
    if (!r.ok) return refuse('chunk-missing')
    parts.push(await r.arrayBuffer())
  }
  const rb = await verifyReadback(parts, CANDIDATE)
  if (!rb.ok) return rb
  const whole = new Uint8Array(rb.size); let at = 0
  for (const c of parts) { whole.set(new Uint8Array(c), at); at += c.byteLength }
  return { ok: true, bytes: whole.buffer }
}
