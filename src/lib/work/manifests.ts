/**
 * The inheritance manifest (Pavilion 002; strand-braiding-005-native-manifest-replay): what a ticket inherits, bound to the
 * ticket when it is authored and before a worker may take it, read and consumed by the worker that took it, and checked by a
 * receiver that is not the reader. The manifest names one capability record, the exact bytes it has, and their digest under
 * one of two profiles: `record` is the whole stored document, `body` is the document's own body. The same bytes carry two
 * digests under the two profiles and neither is reused for the other (strand-braiding-005: the 614-byte body and the 1452-byte
 * record are different artifacts, so one digest never stands for both).
 *
 * A required manifest gates the ticket's `done`: the worker does not finish work it never read. Every reading is the
 * worker's own — it names the values it read, never the sender's publication — and the receiver's verdict is recorded after
 * it, so `consumed` proves a read and `verified` proves a second, separate session read the same bytes. A reading that
 * cannot be reproduced blocks the move instead of being assumed, which is what the recurring blocker was: a worker was handed
 * a ticket and then hunted for what it inherited, three attempts at a time, 140 ticket-days in five.
 */
import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'

type Db = PrismaClient | Prisma.TransactionClient

export type ManifestProfile = 'record' | 'body'

/** What a ticket inherits: one capability record, its exact bytes, and their digest under one profile. */
export interface InheritanceManifest {
  /** The capability record's ref, e.g. `records/capability-export-resident-activity-v1`. */
  ref: string
  /** The artifact's sha256, 64 hex, under `profile`. */
  sha256: string
  /** The artifact's exact size in bytes. */
  bytes: number
  profile: ManifestProfile
  /** A required manifest gates the ticket's done; an optional one is evidence only. */
  required: boolean
}

/** What a session read: the same four values the binding holds, named by the session that read them. */
export type ManifestReading = Pick<InheritanceManifest, 'ref' | 'sha256' | 'bytes' | 'profile'>

export interface BoundManifest extends InheritanceManifest {
  bound: { at: string; by: string; digest: string }
  consumed?: ManifestReading & { at: string; by: string }
  verified?: { at: string; by: string }
}

export type ManifestResult =
  | { ok: true; manifest: BoundManifest; unchanged: boolean }
  | { ok: false; status: number; error: string }

const REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,200}$/
const SHA = /^[0-9a-f]{64}$/
/** A capability record is a document, not a bundle of them: the largest record read here is 5.7MB. */
export const MAX_BYTES = 32 * 1024 * 1024

/** A manifest as a ticket carries it, or the reason it cannot be bound. `required` defaults true. */
export function manifestOf(raw: unknown): { ok: true; manifest: InheritanceManifest } | { ok: false; error: string } {
  const o = (raw ?? {}) as Record<string, unknown>
  const ref = typeof o.ref === 'string' ? o.ref.trim() : ''
  if (!REF.test(ref))
    return { ok: false, error: 'manifest.ref must name the capability record, e.g. records/capability-export-resident-activity-v1' }
  const sha256 = typeof o.sha256 === 'string' ? o.sha256.trim().toLowerCase() : ''
  if (!SHA.test(sha256))
    return { ok: false, error: "manifest.sha256 must be the artifact's 64-character sha256 under its profile" }
  const bytes = o.bytes
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0 || bytes > MAX_BYTES)
    return { ok: false, error: `manifest.bytes must be the artifact's exact size, a whole number of bytes up to ${MAX_BYTES}` }
  const profile = o.profile === undefined ? 'record' : o.profile
  if (profile !== 'record' && profile !== 'body')
    return { ok: false, error: 'manifest.profile must be record (the whole stored document) or body (its own body), never both' }
  return { ok: true, manifest: { ref, sha256, bytes, profile, required: o.required !== false } }
}

/** What a consuming session reports it read: the four bound values and nothing about who wrote them. */
export function readingOf(raw: unknown): { ok: true; reading: ManifestReading } | { ok: false; error: string } {
  const p = manifestOf(raw)
  if (!p.ok) return p
  const { ref, sha256, bytes, profile } = p.manifest
  return { ok: true, reading: { ref, sha256, bytes, profile } }
}

/** The values a binding stands on, one per line, so a digest moves when any of them does. */
export function canonical(m: InheritanceManifest): string {
  return [m.ref, m.profile, m.sha256, String(m.bytes), m.required ? 'required' : 'optional'].join('\n')
}

/** The binding's own digest: the manifest's values, so two tickets that inherit the same artifact share it. */
export function manifestDigest(m: InheritanceManifest): string {
  return createHash('sha256').update(canonical(m)).digest('hex')
}

function receiptOf(v: unknown): (ManifestReading & { at: string; by: string }) | undefined {
  const o = (v ?? {}) as Record<string, unknown>
  const p = manifestOf(o)
  if (!p.ok) return undefined
  return { ref: p.manifest.ref, sha256: p.manifest.sha256, bytes: p.manifest.bytes, profile: p.manifest.profile,
    at: typeof o.at === 'string' ? o.at : '', by: typeof o.by === 'string' ? o.by : '' }
}

/** The manifest a ticket's basis carries, or null when it inherits nothing (or carries something unreadable). */
export function readManifest(basis: unknown): BoundManifest | null {
  const raw = (basis as { manifest?: unknown } | null)?.manifest
  if (raw === undefined || raw === null) return null
  const p = manifestOf(raw)
  if (!p.ok) return null
  const o = raw as Record<string, unknown>
  const b = (o.bound ?? {}) as Record<string, unknown>
  const digest = typeof b.digest === 'string' ? b.digest : ''
  if (!digest) return null
  return {
    ...p.manifest,
    bound: { at: typeof b.at === 'string' ? b.at : '', by: typeof b.by === 'string' ? b.by : '', digest },
    ...(receiptOf(o.consumed) ? { consumed: receiptOf(o.consumed)! } : {}),
    ...(o.verified && typeof o.verified === 'object'
      ? { verified: { at: String((o.verified as Record<string, unknown>).at ?? ''),
        by: String((o.verified as Record<string, unknown>).by ?? '') } } : {}),
  }
}

/** The first value a reading gets wrong, or null when it is the bound artifact. */
export function difference(m: InheritanceManifest, got: ManifestReading): 'ref' | 'profile' | 'bytes' | 'sha256' | null {
  if (got.ref !== m.ref) return 'ref'
  if (got.profile !== m.profile) return 'profile'
  if (got.bytes !== m.bytes) return 'bytes'
  if (got.sha256 !== m.sha256) return 'sha256'
  return null
}

/** Why a required manifest stops a ticket's done, or null when the worker may finish. */
export function doneRefusal(m: BoundManifest | null): string | null {
  if (!m || !m.required || m.consumed) return null
  return `done needs the manifest read first: read ${m.ref} (${m.profile} sha256 ${m.sha256}, ${m.bytes} bytes) and post the `
    + 'reading to POST /api/work/:id/manifest {"consume":{"ref","sha256","bytes","profile"}}; a steer or a new ticket is how a '
    + 'different artifact reaches the same work'
}

const digestOf = (m: InheritanceManifest) => manifestDigest(m)

/**
 * Bind a manifest to a ticket that was authored without one (PATCH /api/work/tickets), before any worker takes it. A bound
 * manifest is not replaced: a second, different manifest on the same ticket is refused, so the undertaking keeps the artifact it
 * was bound to and a new artifact needs a new ticket (a change is a steer, never a silent rebind).
 */
export async function bindManifest(db: Db, id: string, raw: unknown, by: string, now = new Date()): Promise<ManifestResult> {
  const parsed = manifestOf(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const t = await db.workTicket.findUnique({ where: { id }, select: { state: true, basis: true, lane: true } })
  if (!t || t.lane === EXECUTION_LANE) return { ok: false, status: 404, error: 'No such ticket' }
  const had = readManifest(t.basis)
  const digest = digestOf(parsed.manifest)
  if (had) {
    if (had.bound.digest === digest) return { ok: true, manifest: had, unchanged: true }
    return { ok: false, status: 409,
      error: `The ticket already inherits ${had.ref} (${had.profile} sha256 ${had.sha256}); a bound manifest is not replaced, so a `
        + 'different artifact needs its own ticket or a steer' }
  }
  if (t.state !== 'ready' && t.state !== 'held') {
    return { ok: false, status: 409,
      error: `The ticket is ${t.state}: a manifest is bound before a worker takes it, so write a new ticket for this work` }
  }
  const bound: BoundManifest = { ...parsed.manifest, bound: { at: now.toISOString(), by, digest } }
  // The guard is the write: two sessions binding at once cannot both win, and a manifest that lands first is never overwritten.
  const wrote = await db.$executeRaw`
    UPDATE "work_tickets"
    SET "basis" = jsonb_set("basis", '{manifest}', ${JSON.stringify(bound)}::jsonb), "updated_at" = ${now}
    WHERE "id" = ${id} AND ("basis"->'manifest') IS NULL`
  if (wrote) return { ok: true, manifest: bound, unchanged: false }
  const after = readManifest((await db.workTicket.findUnique({ where: { id }, select: { basis: true } }))?.basis)
  if (after && after.bound.digest === digest) return { ok: true, manifest: after, unchanged: true }
  return { ok: false, status: 409, error: `Another session bound ${after?.ref ?? 'a manifest'} first; read the ticket again` }
}

/**
 * Record what the worker read: the four bound values, named by the session that holds the claim. The reading is the worker's
 * own receipt, not the sender's word for it, and a ticket that inherits nothing has nothing to consume — it does not borrow a
 * manifest that was never bound.
 */
export async function consumeManifest(db: Db, id: string, raw: unknown, by: string, now = new Date()): Promise<ManifestResult> {
  const parsed = readingOf(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const t = await db.workTicket.findUnique({ where: { id }, select: { state: true, basis: true, claimedBy: true, lane: true } })
  if (!t || t.lane === EXECUTION_LANE) return { ok: false, status: 404, error: 'No such ticket' }
  const m = readManifest(t.basis)
  if (!m) return { ok: false, status: 409, error: 'The ticket inherits no manifest: there is nothing to read' }
  if (t.state !== 'claimed') {
    return { ok: false, status: 409,
      error: `The ticket is ${t.state}, not claimed: only the worker that holds it reads what it inherits` }
  }
  if (!t.claimedBy || t.claimedBy !== by) {
    return { ok: false, status: 403, error: 'The manifest is read by the worker that holds the ticket, never by another session' }
  }
  if (m.consumed) {
    if (!difference(m, m.consumed) && !difference(m, parsed.reading)) return { ok: true, manifest: m, unchanged: true }
    return { ok: false, status: 409,
      error: `The manifest was already read by ${m.consumed.by} at ${m.consumed.at}; a second, different reading needs its own ticket` }
  }
  const wrong = difference(m, parsed.reading)
  if (wrong) {
    return { ok: false, status: 409,
      error: `The reading differs from the bound manifest at ${wrong}: the artifact you read is not the one the ticket inherits `
        + `(${m.ref}, ${m.profile} sha256 ${m.sha256}, ${m.bytes} bytes)` }
  }
  const consumed = { ...parsed.reading, at: now.toISOString(), by }
  const wrote = await db.$executeRaw`
    UPDATE "work_tickets"
    SET "basis" = jsonb_set("basis", '{manifest,consumed}', ${JSON.stringify(consumed)}::jsonb), "updated_at" = ${now}
    WHERE "id" = ${id} AND "state" = 'claimed' AND "claimed_by" = ${by}
      AND ("basis"->'manifest'->'consumed') IS NULL`
  if (wrote) return { ok: true, manifest: { ...m, consumed }, unchanged: false }
  const after = readManifest((await db.workTicket.findUnique({ where: { id }, select: { basis: true } }))?.basis)
  if (after?.consumed && !difference(after, parsed.reading)) return { ok: true, manifest: after, unchanged: true }
  return { ok: false, status: 409, error: 'The claim moved while the reading was recorded; claim the ticket again' }
}

/**
 * A receiver's verdict, recorded after the work: it reads the same artifact for itself and its values must match the binding.
 * The receiver is not the reader (`consumed.by`), so a session cannot verify its own reading, and a ticket that inherits
 * nothing has no outcome to verify.
 */
export async function verifyManifest(db: Db, id: string, raw: unknown, by: string, now = new Date()): Promise<ManifestResult> {
  const parsed = readingOf(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const t = await db.workTicket.findUnique({ where: { id }, select: { state: true, basis: true, lane: true } })
  if (!t || t.lane === EXECUTION_LANE) return { ok: false, status: 404, error: 'No such ticket' }
  const m = readManifest(t.basis)
  if (!m) return { ok: false, status: 409, error: 'The ticket inherits no manifest: there is no outcome to verify' }
  if (!m.consumed) {
    return { ok: false, status: 409,
      error: 'The manifest is unread: the worker records what it read before a receiver verifies the outcome' }
  }
  if (m.consumed.by === by) {
    return { ok: false, status: 409, error: 'The receiver is not the reader: a session does not verify its own reading' }
  }
  if (m.verified) {
    if (m.verified.by === by) return { ok: true, manifest: m, unchanged: true }
    return { ok: false, status: 409, error: `The outcome was already verified by ${m.verified.by} at ${m.verified.at}` }
  }
  const wrong = difference(m, parsed.reading)
  if (wrong) {
    return { ok: false, status: 409,
      error: `The receiver read a different artifact at ${wrong}: the outcome does not match ${m.ref} (${m.profile} sha256 `
        + `${m.sha256}, ${m.bytes} bytes)` }
  }
  const verified = { at: now.toISOString(), by }
  const wrote = await db.$executeRaw`
    UPDATE "work_tickets"
    SET "basis" = jsonb_set("basis", '{manifest,verified}', ${JSON.stringify(verified)}::jsonb), "updated_at" = ${now}
    WHERE "id" = ${id} AND ("basis"->'manifest'->'verified') IS NULL`
  if (wrote) return { ok: true, manifest: { ...m, verified }, unchanged: false }
  const after = readManifest((await db.workTicket.findUnique({ where: { id }, select: { basis: true } }))?.basis)
  if (after?.verified?.by === by) return { ok: true, manifest: after, unchanged: true }
  return { ok: false, status: 409, error: `Another receiver verified first: ${after?.verified?.by ?? 'unknown'}` }
}
