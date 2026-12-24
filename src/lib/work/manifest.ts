/**
 * Inheritance manifest for a work ticket: the typed list of existing artifacts a worker must receive before it
 * manufactures the residual work (Communion 002A/005, Strand Braiding 005). The ticket is the binding: the manifest and its
 * digest live in basis, written only by a council caller at creation or by the ready/held-only attach in PATCH
 * /api/work/tickets. A receiving worker re-derives the digest and resolves each entry itself
 * (scripts/box/dispatch_resolver.py, scripts/box/inherit_dispatch.py).
 *
 * Digest profiles are explicit because whole-record and body-only digests differ (throughput-recovery-communion-active-
 * boundary-review-001 finding 2):
 *   record-json-v1  sha256 of the whole stored doc as sorted-key compact JSON (what mcp_native reads)
 *   body-utf8-v1    sha256 of the doc's `body` string as UTF-8
 *   live-text-v1    sha256 of a live game file's `text` as UTF-8 (ref live/<game>/<file>, read_live_file); only this profile may name a live ref
 * manifestDigest() must equal dispatch_resolver.manifest_digest() byte for byte, so manifest strings are ASCII only.
 */
import { createHash } from 'node:crypto'

export const MANIFEST_PROFILES = ['record-json-v1', 'body-utf8-v1', 'live-text-v1'] as const
export type ManifestProfile = (typeof MANIFEST_PROFILES)[number]
export type ManifestEntry = {
  ref: string; digest: string; profile: ManifestProfile; maxBytes: number; required: boolean; scope: string[]
}
export const MAX_MANIFEST_ENTRIES = 24
const ASCII = /^[\x20-\x7e]+$/
const REF = /^((records|rows|questions|resolved|positions)\/[A-Za-z0-9._-]{1,160}|live\/[A-Za-z0-9._-]{1,80}\/[A-Za-z0-9._\/-]{1,160})$/
const HEX64 = /^[0-9a-f]{64}$/

function canon(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']'
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}'
  }
  return JSON.stringify(v)
}

export function manifestDigest(m: ManifestEntry[]): string {
  return createHash('sha256').update(canon(m)).digest('hex')
}

export function validateManifest(raw: unknown): { ok: true; manifest: ManifestEntry[]; digest: string } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'manifest must be a non-empty array of {ref, digest, profile, maxBytes, required, scope}' }
  if (raw.length > MAX_MANIFEST_ENTRIES) return { ok: false, error: `manifest holds at most ${MAX_MANIFEST_ENTRIES} entries` }
  const out: ManifestEntry[] = [], seen = new Set<string>()
  for (const [i, x] of raw.entries()) {
    const e = (x ?? {}) as Record<string, unknown>
    const at = `manifest[${i}]`
    if (typeof e.ref !== 'string' || !REF.test(e.ref)) return { ok: false, error: `${at}.ref must be <collection>/<id> with collection records, rows, questions, resolved or positions` }
    if (seen.has(e.ref)) return { ok: false, error: `${at}.ref repeats ${e.ref}` }
    seen.add(e.ref)
    if (typeof e.digest !== 'string' || !HEX64.test(e.digest)) return { ok: false, error: `${at}.digest must be 64 lowercase hex characters` }
    if (!(MANIFEST_PROFILES as readonly string[]).includes(e.profile as string)) return { ok: false, error: `${at}.profile must be one of ${MANIFEST_PROFILES.join(', ')}: a digest without its byte profile is ambiguous` }
    if ((e.ref as string).startsWith('live/') !== (e.profile === 'live-text-v1')) return { ok: false, error: `${at}: a live/ ref takes profile live-text-v1 and no other ref does` }
    if (!Number.isInteger(e.maxBytes) || (e.maxBytes as number) < 1 || (e.maxBytes as number) > 1_048_576) return { ok: false, error: `${at}.maxBytes must be an integer from 1 to 1048576` }
    if (typeof e.required !== 'boolean') return { ok: false, error: `${at}.required must be true or false` }
    if (!Array.isArray(e.scope) || e.scope.length === 0 || e.scope.some((s) => typeof s !== 'string' || !ASCII.test(s) || s === '*'))
      return { ok: false, error: `${at}.scope must name the receiving workers (non-empty ASCII strings, no wildcard)` }
    out.push({ ref: e.ref, digest: e.digest, profile: e.profile as ManifestProfile, maxBytes: e.maxBytes as number, required: e.required, scope: [...(e.scope as string[])] })
  }
  return { ok: true, manifest: out, digest: manifestDigest(out) }
}
