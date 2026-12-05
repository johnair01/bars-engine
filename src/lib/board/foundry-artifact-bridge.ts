import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { db } from '@/lib/db'
import { storeRefObject } from './content-store'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, MODEL_TYPE, publishFoundryEvidence, verifiedReference } from './foundry-images'
import { readGlbGeometry } from './foundry-models'
import { MAX_FOUNDRY_CHUNKS, MAX_FOUNDRY_FILE_BYTES, readFoundryChunk } from './foundry-files'
import { canonical, sessionWrite } from './session-write'
import { latestDoc, listResearchReferences } from './store'
import { EntitlementError, requireEntitlement, type ArtifactAction } from './foundry-artifact-authority'

// VRP-001B / Artifact Registration 001B. The ordered, tenant-bound manifest over the Foundry chunk store: an artifact
// is a list of chunk hashes in order, a whole-file hash and a size; a manifest lists up to MAX_ARTIFACTS of them (the
// originals, and any derivative named beside the original it came from). Nothing is fetched from outside, nothing new
// is stored but one manifest record, and the chunks stay in the private refs namespace that foundry-files already uses.
//
// Every act on the manifest carries its own signed grant (foundry-artifact-authority): deposit for writing the
// manifest, associate for attaching its originals to research, retrieve for reading an original back. Possession of a
// manifest ID, a chunk hash or a caller-supplied tenant string is never authority.
export const MAX_ARTIFACTS = 12
/** One manifest's whole weight: declared bytes and part reads are bounded before any chunk is read. */
export const MAX_MANIFEST_BYTES = 64 * 1024 * 1024
export const MAX_MANIFEST_PARTS = 48
/** The approvals a bridge caller may state. Approval authority stays with the board owner's review path, never this route. */
export const BRIDGE_APPROVALS = ['unapproved', 'candidate'] as const
/** The association inventory is read in pages; the same bound the reviewed stored-registration adapter uses. */
const REFERENCE_PAGE = 50
const REFERENCE_SCAN_LIMIT = 5000
const SHARP_FORMAT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp', 'image/gif': 'gif' }
const SHA = /^[a-f0-9]{64}$/
const TENANT = /^[a-z0-9][a-z0-9:_-]{0,63}$/
const NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const ARTIFACT_TYPES = new Set([...IMAGE_TYPES, 'model/gltf-binary', 'application/zip', 'application/pdf', 'application/octet-stream'])
const REGISTRABLE_TYPES = new Set([...IMAGE_TYPES, MODEL_TYPE])
const MANIFEST_PREFIX = 'foundry-manifest-'
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

export type ArtifactInput = {
  name: string; type: string; sha: string; size: number; parts: string[]
  /** Optional: this artifact is a derivative of the original with this name. It is hashed on its own. */
  derivativeOf?: string
}
export type ManifestInput = { researchId: string; title: string; artifacts: ArtifactInput[] }
type PartRow = { sha: string; size: number }
type ArtifactRow = { name: string; type: string; sha: string; size: number; role: 'original' | 'derivative'; derivativeOf?: string; parts: PartRow[] }

/** A presented grant ID. The grant itself lives in the store and is verified there; this is only its name. */
export type BridgeAuthority = {
  grantId: string
  /** The individual identity the channel can prove, when it can. Checked against the grant's principal. */
  principal?: string | null
  audience?: string
  at?: Date
}

export type RegisteredArtifact = {
  name: string
  status: string
  sha: string
  referenceId?: string
  referenceIds?: string[]
  detail?: string
  receipt?: unknown
}

const bad = (m: string): never => { throw new FoundryInputError(m) }

/** A tenant is the caller's identity as the route resolved it, never a value from the request body. */
export function tenantOf(value: string): string {
  if (!TENANT.test(value)) bad('Invalid tenant.')
  return value
}

/** The digest a manifest ID names, so a grant can be bound before the manifest is read. */
export function manifestDigest(manifestId: string): string {
  return manifestId.startsWith(MANIFEST_PREFIX) ? manifestId.slice(MANIFEST_PREFIX.length) : ''
}

/**
 * Ask the store for one act's entitlement. A missing, unknown, expired or revoked grant throws; there is no
 * fallback to the shared tenant, and a dry run is authorised the same way a write is.
 */
async function authorize(authority: BridgeAuthority | undefined, action: ArtifactAction,
                         researchId: string, manifestSha: string | null): Promise<{ grantId: string; principal: string }> {
  if (!authority || typeof authority.grantId !== 'string' || !authority.grantId) {
    throw new EntitlementError('unknown', `no ${action} grant was presented; this route does not infer authority from a hash, a manifest or a caller-supplied identity`)
  }
  const entitlement = await requireEntitlement({
    grantId: authority.grantId,
    action,
    researchId,
    manifestSha,
    principal: authority.principal ?? null,
    audience: authority.audience,
    at: authority.at,
  })
  return { grantId: entitlement.grantId, principal: entitlement.principal }
}

async function readVerified(a: ArtifactInput): Promise<ArtifactRow & { bytes?: never }> {
  const whole = createHash('sha256')
  const parts: PartRow[] = []
  let total = 0
  for (const p of a.parts) {
    const bytes = await readFoundryChunk(p)
    if (!bytes) bad(`Part ${p} of ${a.name} has not been deposited.`)
    whole.update(bytes!)
    parts.push({ sha: p, size: bytes!.length })
    total += bytes!.length
    if (total > MAX_FOUNDRY_FILE_BYTES) bad(`${a.name} exceeds 32 MiB.`)
  }
  if (total !== a.size) bad(`${a.name} size mismatch.`)
  if (whole.digest('hex') !== a.sha) bad(`${a.name} whole-file SHA-256 mismatch.`)
  return { name: a.name, type: a.type, sha: a.sha, size: total, role: a.derivativeOf ? 'derivative' : 'original',
    ...(a.derivativeOf ? { derivativeOf: a.derivativeOf } : {}), parts }
}

function shape(input: ManifestInput) {
  const researchId = typeof input.researchId === 'string' ? input.researchId.trim() : ''
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (!researchId || !title || title.length > 250) bad('Provide a research ID and a title.')
  const list = Array.isArray(input.artifacts) ? input.artifacts : []
  if (!list.length || list.length > MAX_ARTIFACTS) bad(`List between 1 and ${MAX_ARTIFACTS} artifacts.`)
  const names = new Set<string>()
  const out: ArtifactInput[] = []
  let declaredBytes = 0
  let declaredParts = 0
  for (const raw of list) {
    const a = raw as ArtifactInput
    if (!a || typeof a !== 'object' || typeof a.name !== 'string' || !NAME.test(a.name)) return bad('Each artifact needs a plain name.')
    if (names.has(a.name)) bad(`Duplicate artifact name ${a.name}.`)
    names.add(a.name)
    if (!ARTIFACT_TYPES.has(a.type)) bad(`${a.name}: unsupported type.`)
    if (typeof a.sha !== 'string' || !SHA.test(a.sha)) bad(`${a.name}: supply the whole-file SHA-256.`)
    if (!Number.isSafeInteger(a.size) || a.size < 1 || a.size > MAX_FOUNDRY_FILE_BYTES) bad(`${a.name}: size must be 1 byte to 32 MiB.`)
    if (!Array.isArray(a.parts) || !a.parts.length || a.parts.length > MAX_FOUNDRY_CHUNKS ||
        !a.parts.every(p => typeof p === 'string' && SHA.test(p))) bad(`${a.name}: list 1 to ${MAX_FOUNDRY_CHUNKS} part SHA-256 values in order.`)
    if (a.derivativeOf !== undefined && (typeof a.derivativeOf !== 'string' || !NAME.test(a.derivativeOf))) bad(`${a.name}: derivativeOf must be an artifact name.`)
    declaredBytes += a.size; declaredParts += a.parts.length
    if (declaredBytes > MAX_MANIFEST_BYTES) bad('A manifest may declare at most 64 MiB in all.')
    if (declaredParts > MAX_MANIFEST_PARTS) bad(`A manifest may list at most ${MAX_MANIFEST_PARTS} parts in all.`)
    out.push({ name: a.name, type: a.type, sha: a.sha, size: a.size, parts: a.parts, ...(a.derivativeOf ? { derivativeOf: a.derivativeOf } : {}) })
  }
  for (const a of out) {
    if (!a.derivativeOf) continue
    const parent = out.find(o => o.name === a.derivativeOf)
    if (!parent || parent.derivativeOf) bad(`${a.name}: derivativeOf must name an original in this manifest.`)
    if (parent!.sha === a.sha) bad(`${a.name}: a derivative must hash differently from its original.`)
  }
  if (!out.some(a => !a.derivativeOf)) bad('A manifest needs at least one original.')
  return { researchId, title, artifacts: out }
}

/** Verifies every part and whole hash, then writes one tenant-bound manifest. The same input from the same tenant
 * returns the same manifest ID with `duplicate` true; another tenant gets its own manifest, never this one. */
export async function ingestArtifactManifest(tenantId: string, input: ManifestInput, authority?: BridgeAuthority) {
  const tenant = tenantOf(tenantId)
  const { researchId, title, artifacts } = shape(input)
  const auth = await authorize(authority, 'deposit', researchId, null)
  const research = await latestDoc('council', 'records', researchId)
  if (research?.kind !== 'research' || research.recordType === 'visual-reference' || research.recordType === 'foundry-file') {
    bad('The research ID must name an existing Council research record.')
  }
  const rows: ArtifactRow[] = []
  for (const a of artifacts) rows.push(await readVerified(a))
  const data = { kind: 'research', recordType: 'foundry-artifact-manifest', status: 'reference', path: String(research!.path),
    body: `Artifact manifest for ${researchId}`, title, researchId, tenant, artifacts: rows }
  const manifestId = `${MANIFEST_PREFIX}${sha(Buffer.from(canonical(data)))}"
  const result = await sessionWrite(db, [{ collection: 'records', docId: manifestId, data }])
  if (result.refused.length) throw new Error(result.refused.join(' '))
  return { manifestId, tenant, principal: auth.principal, grantId: auth.grantId, action: 'deposit' as const,
    artifacts: rows, verified: true, duplicate: result.same > 0 }
}

/** Internal manifest read. The store's tenant check only: callers must hold retrieval authority first. */
async function loadArtifactManifest(tenantId: string, manifestId: string) {
  const tenant = tenantOf(tenantId)
  if (!manifestId.startsWith(MANIFEST_PREFIX)) return null
  const doc = await latestDoc('council', 'records', manifestId)
  if (!doc || doc.recordType !== 'foundry-artifact-manifest' || doc.tenant !== tenant) return null
  return { manifestId, ...doc } as { manifestId: string; tenant: string; researchId: string; title: string; artifacts: ArtifactRow[] }
}

/** Readback. A manifest another tenant wrote is reported as absent, the same as one that does not exist. */
export async function readArtifactManifest(tenantId: string, manifestId: string, authority?: BridgeAuthority) {
  const manifest = await loadArtifactManifest(tenantId, manifestId)
  if (!manifest) return null
  await authorize(authority, 'retrieve', manifest.researchId, manifestDigest(manifestId))
  return manifest
}

/** Re-reads one artifact's bytes and re-checks both hashes. Internal: no authority of its own. */
async function readVerifiedRow(manifest: { artifacts: ArtifactRow[] }, name: string) {
  const row = manifest.artifacts.find(a => a.name === name)
  if (!row) return null
  const chunks: Buffer[] = []
  for (const p of row.parts) {
    const b = await readFoundryChunk(p.sha)
    if (!b || b.length !== p.size) throw new Error(`Part ${p.sha} is missing or changed.`)
    chunks.push(b)
  }
  const bytes = Buffer.concat(chunks)
  if (bytes.length !== row.size || sha(bytes) !== row.sha) throw new Error('Stored artifact failed whole-file verification.')
  return { row, bytes }
}

/** Re-verifies one artifact's bytes from the store and returns them (only with retrieval authority for this manifest). */
export async function readArtifactBytes(tenantId: string, manifestId: string, name: string, authority?: BridgeAuthority) {
  const manifest = await loadArtifactManifest(tenantId, manifestId)
  if (!manifest) return null
  await authorize(authority, 'retrieve', manifest.researchId, manifestDigest(manifestId))
  return readVerifiedRow(manifest, name)
}

export type RegisterInput = { approval?: unknown; classification: unknown; decisions?: unknown }

/**
 * The declared type must match what the bytes actually are, and the bytes must be usable, not merely labelled. An
 * image is decoded to its pixels; a GLB's geometry is resolved out of its BIN chunk (positions, indices and the
 * triangles that follow), so a container that declares a mesh with no readable vertices is refused here.
 */
async function bytesMatchDeclared(type: string, bytes: Buffer) {
  if (type === MODEL_TYPE) {
    try {
      const geometry = readGlbGeometry(bytes)
      return geometry.version === 2 && geometry.triangles >= 1 && geometry.vertices >= 3
    } catch { return false }
  }
  try {
    const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'error' })
    if ((await image.metadata()).format !== SHARP_FORMAT[type]) return false
    // Full pixel decode, every frame: metadata alone would pass a truncated image.
    await sharp(bytes, { animated: true, limitInputPixels: 24_000_000, failOn: 'error' }).stats()
    return true
  } catch { return false }
}

/** Every verified reference already attached to this research for this original hash. */
async function existingAssociations(researchId: string, originalSha: string): Promise<string[]> {
  const found: string[] = []
  for (let offset = 0; ; offset += REFERENCE_PAGE) {
    const page = await listResearchReferences(researchId, REFERENCE_PAGE, offset)
    for (const row of page) {
      const original = row.data.original as { sha?: string } | undefined
      if (original?.sha === originalSha) found.push(row.id)
    }
    if (page.length < REFERENCE_PAGE) return found
    if (offset >= REFERENCE_SCAN_LIMIT) throw new Error('Reference inventory exceeds the review bound.')
  }
}

/** Registers each original image or GLB model of the caller's manifest (4 MiB or less) as a private visual or model
 * reference, unapproved or candidate only: this route holds no approval authority. Statuses are honest. A dry run
 * re-reads every eligible original from the store, re-checks both hashes, decodes the image or resolves the model's
 * geometry, and reports `verified-eligible` (it writes nothing, so it never says `registered`); an association that
 * already exists reports `existing` with its reference IDs, so a replay adds nothing. `registered` comes only from a
 * receipt. Larger originals and non-images are `skipped`, since the reference store holds one request's worth of bytes.
 * Derivatives are never registered here. */
export async function registerManifestReferences(tenantId: string, manifestId: string, input: RegisterInput,
                                                 dryRun = true, authority?: BridgeAuthority) {
  const manifest = await loadArtifactManifest(tenantId, manifestId)
  if (!manifest) bad('No manifest with that ID for this tenant.')
  const auth = await authorize(authority, 'associate', manifest!.researchId, manifestDigest(manifestId))
  if (input.approval !== undefined && typeof input.approval !== 'string') bad('approval must be text.')
  if (input.decisions !== undefined && typeof input.decisions !== 'string') bad('decisions must be text.')
  if (typeof input.classification !== 'string' || !input.classification.trim() || input.classification.length > 250) bad('Provide a classification (text, 250 characters or fewer).')
  const approval = String(input.approval ?? 'unapproved').toLowerCase().trim()
  if (!(BRIDGE_APPROVALS as readonly string[]).includes(approval)) bad(`The bridge registers references as ${BRIDGE_APPROVALS.join(' or ')} only; approval is the board owner's review.`)
  const decisions = typeof input.decisions === 'string' ? input.decisions.slice(0, 1000) : ''
  const classification = String(input.classification).trim()
  const results: RegisteredArtifact[] = []
  for (const row of manifest!.artifacts) {
    if (row.role !== 'original') { results.push({ name: row.name, status: 'skipped', sha: row.sha, detail: 'derivative' }); continue }
    if (!REGISTRABLE_TYPES.has(row.type) || row.size > MAX_FOUNDRY_SOURCE_BYTES) {
      results.push({ name: row.name, status: 'skipped', sha: row.sha, detail: REGISTRABLE_TYPES.has(row.type) ? 'over 4 MiB' : 'not an image or GLB model' })
      continue
    }
    // Re-read and re-hash the original from the store on every call, replay included. Association authority covers
    // this read; the grant does not have to carry a separate retrieval action.
    const found = await readVerifiedRow(manifest!, row.name)
    if (!found) { results.push({ name: row.name, status: 'failed', sha: row.sha, detail: 'not in the store' }); continue }
    if (!(await bytesMatchDeclared(row.type, found.bytes))) {
      results.push({ name: row.name, status: 'rejected', sha: row.sha, detail: `bytes do not decode as usable ${row.type}` })
      continue
    }
    const existing = await existingAssociations(manifest!.researchId, row.sha)
    if (existing.length) {
      if (!(await verifiedReference(row.sha))) throw new Error('An existing association has missing original bytes.')
      results.push({ name: row.name, status: 'existing', sha: row.sha, referenceId: existing[0],
        referenceIds: existing, detail: 'verified association already attached; nothing written' })
      continue
    }
    if (dryRun) { results.push({ name: row.name, status: 'verified-eligible', sha: row.sha, detail: 'hashes re-checked and bytes decoded; nothing written' }); continue }
    // A one-part original is stored under its own hash as a chunk (octet-stream); relabel it with its media type,
    // same bytes, so the reference store accepts it. Chunk reads ignore the type.
    if (row.parts.length === 1) await storeRefObject(row.sha, found.bytes, row.type)
    const receipt = await publishFoundryEvidence(found.bytes, {
      researchId: manifest!.researchId, title: `${manifest!.title}: ${row.name}`, classification,
      approval, decisions, role: 'reference', expectedOriginalSha: row.sha,
      source: `Foundry artifact manifest ${manifestId}; original ${row.name}; grant ${auth.grantId} (${auth.principal})`,
    })
    results.push({ name: row.name, status: 'registered', sha: row.sha, referenceId: String(receipt.referenceId),
      referenceIds: [String(receipt.referenceId)], receipt })
  }
  return { manifestId, principal: auth.principal, grantId: auth.grantId, action: 'associate' as const, dryRun, results }
}
