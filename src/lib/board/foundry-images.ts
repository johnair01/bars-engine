import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { db } from '@/lib/db'
import { readRefObject, storeRefObject } from './content-store'
import { MAX_PICTURE_BYTES, sha256Of } from './picture-store'
import { canonical, sessionWrite } from './session-write'
import { latestDoc } from './store'
import { FoundryModelError, isGlb, readGlbSummary, type GlbSummary } from './foundry-models'

// One binary upload per request, below the deployment's 4.5 MB request limit.
export const MAX_FOUNDRY_SOURCE_BYTES = 4 * 1024 * 1024
const MAX_PIXELS = 24_000_000
const TYPES: Record<string, string> = {
  png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
}
/** A binary glTF model is evidence beside a picture: it is preserved whole and never re-encoded. */
export const MODEL_TYPE = 'model/gltf-binary'
const MEDIA = new Set([...Object.values(TYPES), MODEL_TYPE])
/** The reference record types this bridge writes. A refinement is a second reference; the one it refines keeps its row. */
export const REFERENCE_TYPES: readonly string[] = ['visual-reference', 'model-reference']
const ROLES = ['overview', 'detail', 'reference']
const APPROVALS = ['approved', 'candidate', 'unapproved']

export class FoundryInputError extends Error {}

/** Record kinds a reference may attach to. A Bible lives in the store as a callsheet; a study lives as research. */
export const SOURCE_KINDS = ['research', 'callsheet'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/** Resolves the stored record a reference attaches to. The ID must name an existing record of a source kind; a missing
 * ID, another kind, or a reference/file record is refused. The kind found is returned so the registration records it. */
export async function resolveSourceRecord(researchId: string) {
  const record = await latestDoc('council', 'records', researchId)
  const kind = record?.kind
  if (!record || !SOURCE_KINDS.includes(kind as SourceKind) ||
      isReferenceRecord(record.recordType) || record.recordType === 'foundry-file' || record.recordType === 'foundry-replay') {
    throw new FoundryInputError('The research ID must name an existing Council research or callsheet record.')
  }
  return { record, sourceKind: kind as SourceKind }
}

export const isReferenceRecord = (value: unknown): boolean =>
  typeof value === 'string' && REFERENCE_TYPES.includes(value)

/** The foundry-files store keeps every deposit as application/octet-stream, so the bytes name the image type. */
export function sniffMediaType(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return TYPES.png
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return TYPES.jpeg
  const head = bytes.subarray(0, 6).toString('latin1')
  if (head === 'GIF87a' || head === 'GIF89a') return TYPES.gif
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return TYPES.webp
  return null
}

export async function verifiedReference(sha: string) {
  const object = await readRefObject(sha)
  if (!object) return null
  const bytes = Buffer.from(await new Response(object.body).arrayBuffer())
  const hashOk = sha256Of(bytes) === sha
  // The blob host may hand back a generic type (application/octet-stream). The bytes are the proof: when the hash
  // matches and they carry the GLB, PNG, JPEG, GIF or WebP magic, the type is that media type.
  const sniffed = hashOk && !MEDIA.has(object.type ?? '') ? (isGlb(bytes) ? MODEL_TYPE : sniffMediaType(bytes)) : null
  const type = sniffed ?? object.type ?? ''
  if (!hashOk || !MEDIA.has(type)) {
    throw new Error(`The stored reference did not pass hash and media verification (hash ${hashOk ? 'ok' : 'differs'}, stored type ${object.type ?? 'none'}).`)
  }
  return { bytes, type }
}

async function preserve(bytes: Buffer, type: string) {
  const sha = sha256Of(bytes)
  const existing = await verifiedReference(sha)
  if (!existing) {
    await storeRefObject(sha, bytes, type)
    const stored = await verifiedReference(sha)
    if (!stored || stored.type !== type) throw new Error('The stored reference could not be verified.')
  }
  return { sha, type, size: bytes.length, duplicate: Boolean(existing) }
}

/** Preserves one image or GLB as a private reference attached to an existing research record. The original bytes are
 * stored under their own SHA-256 and read back before the association is written, so a receipt's hash is the bytes the
 * store holds. An image may be published as a smaller WebP; a model is published as itself. */
export async function publishFoundryEvidence(bytes: Buffer, input: Record<string, unknown>) {
  const field = (name: string, max = 250) => {
    const value = typeof input[name] === 'string' ? input[name].trim() : ''
    if (value.length > max) throw new FoundryInputError(`${name} is too long.`)
    return value
  }
  const researchId = field('researchId')
  const title = field('title')
  const source = field('source', 1000)
  const role = field('role')
  const classification = field('classification')
  const approval = field('approval').toLowerCase() || 'unapproved'
  const baseline = ['true', '1', 'yes'].includes(field('baseline').toLowerCase())
  const derivedFromSha = field('derivedFrom').toLowerCase()
  const strands = field('strands').split(',').map(s => s.trim()).filter(Boolean)
  const milestones = field('milestones').split(',').map(s => s.trim()).filter(Boolean)
  const decisions = field('decisions').split(',').map(s => s.trim()).filter(Boolean)
  const overviewReferenceId = field('overviewReferenceId')
  const expectedOriginalSha = field('expectedOriginalSha').toLowerCase()
  if (!researchId || !title || !source || !classification || !ROLES.includes(role)) {
    throw new FoundryInputError('Provide a research ID, title, source, classification and reference role.')
  }
  if (!APPROVALS.includes(approval)) {
    throw new FoundryInputError(`Approval is one of ${APPROVALS.join(', ')}; the store never invents one.`)
  }
  if (expectedOriginalSha && !/^[a-f0-9]{64}$/.test(expectedOriginalSha)) {
    throw new FoundryInputError('Expected original SHA-256 must be 64 hexadecimal digits.')
  }
  if (derivedFromSha && !/^[a-f0-9]{64}$/.test(derivedFromSha)) {
    throw new FoundryInputError('A refinement names the SHA-256 of the reference it refines.')
  }
  if (!bytes.length || bytes.length > MAX_FOUNDRY_SOURCE_BYTES) {
    throw new FoundryInputError('Original files must be between 1 byte and 4 MiB.')
  }
  if (expectedOriginalSha && sha256Of(bytes) !== expectedOriginalSha) {
    throw new FoundryInputError('Original SHA-256 mismatch.')
  }
  const { record: research, sourceKind } = await resolveSourceRecord(researchId)

  const model = isGlb(bytes)
  let type: string
  let publishedBytes = bytes
  let publishedType: string
  let summary: GlbSummary | null = null
  const transformations: Array<{ operation: string; settings?: object }> = []
  let overviewSha: string | null = null

  if (model) {
    try {
      summary = readGlbSummary(bytes)
    } catch (cause) {
      if (cause instanceof FoundryModelError) throw new FoundryInputError(cause.message)
      throw cause
    }
    if (role !== 'reference') {
      throw new FoundryInputError('Publish a model as a reference, not as an overview or a detail image.')
    }
    if (overviewReferenceId) {
      throw new FoundryInputError('A model links to its research, never to an overview image.')
    }
    if (baseline && derivedFromSha) {
      throw new FoundryInputError('A baseline is the original; name the baseline a refinement refines instead.')
    }
    type = MODEL_TYPE
    publishedType = MODEL_TYPE
  } else {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'warning' })
    let metadata: sharp.Metadata
    try {
      metadata = await image.metadata()
    } catch {
      throw new FoundryInputError('The image is invalid or too large to decode.')
    }
    const imageType = TYPES[metadata.format ?? '']
    if (!imageType) throw new FoundryInputError('Use a PNG, JPEG, GIF or WebP image, or a GLB model.')
    try {
      // Decode the image as well as its header, including every frame for animated images.
      await sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS, failOn: 'warning' }).stats()
    } catch {
      throw new FoundryInputError('The image is invalid or too large to decode.')
    }
    type = imageType
    publishedType = imageType
    if (role === 'detail') {
      const overview = overviewReferenceId ? await latestDoc('council', 'records', overviewReferenceId) : null
      const picture = overview?.published as { sha?: string } | undefined
      if (overview?.recordType !== 'visual-reference' || overview.role !== 'overview' || overview.researchId !== researchId ||
          !picture?.sha || !(await verifiedReference(picture.sha))) {
        throw new FoundryInputError('Supply the ID of a verified overview reference attached to this research.')
      }
      overviewSha = picture.sha
    } else if (overviewReferenceId) {
      throw new FoundryInputError('Use the overview reference ID for a detail image.')
    }
    if (bytes.length > MAX_PICTURE_BYTES) {
      if ((metadata.pages ?? 1) > 1) throw new FoundryInputError('Animated images must fit within 3 MiB.')
      const lossless = await image.clone().autoOrient().webp({ lossless: true, effort: 5 }).toBuffer()
      publishedBytes = lossless
      publishedType = 'image/webp'
      if (lossless.length <= MAX_PICTURE_BYTES) {
        transformations.push({ operation: 'webp-lossless', settings: { effort: 5, autoOrient: true, metadata: 'removed' } })
      } else {
        const settings = { quality: 90, alphaQuality: 100, effort: 5 }
        publishedBytes = await image.clone().autoOrient().webp(settings).toBuffer()
        transformations.push({ operation: 'webp-lossy', settings: { ...settings, autoOrient: true, metadata: 'removed' } })
      }
      if (publishedBytes.length > MAX_PICTURE_BYTES) {
        throw new FoundryInputError('High-quality WebP exceeds 3 MiB. Supply a smaller source or a detail crop.')
      }
    }
  }

  const sha = sha256Of(bytes)
  let derivedFrom: { sha: string; type: string } | null = null
  if (derivedFromSha) {
    if (derivedFromSha === sha) {
      throw new FoundryInputError('A refinement publishes different bytes than the reference it names.')
    }
    const refined = await verifiedReference(derivedFromSha)
    if (!refined) throw new FoundryInputError('The reference it refines is not in the store. Publish that one first.')
    derivedFrom = { sha: derivedFromSha, type: refined.type }
  }

  const original = await preserve(bytes, type)
  const published = publishedBytes === bytes ? original : await preserve(publishedBytes, publishedType)
  const data = {
    kind: 'research', recordType: model ? 'model-reference' : 'visual-reference', status: 'reference',
    path: String(research.path), body: source, title, researchId, role, classification, strands, milestones, decisions,
    approval, baseline, derivedFrom,
    // Stored only when the source is not research, so reference IDs already minted from research stay unchanged.
    ...(sourceKind === 'research' ? {} : { sourceKind }),
    overviewReferenceId: overviewReferenceId || null, overviewSha,
    original: { sha: original.sha, size: original.size, type: original.type },
    published: { sha: published.sha, size: published.size, type: published.type },
    transformations,
    ...(summary ? { model: summary } : {}),
  }
  const prefix = model ? 'foundry-model-' : 'foundry-image-'
  const referenceId = `${prefix}${createHash('sha256').update(canonical(data)).digest('hex')}`
  const result = await sessionWrite(db, [{ collection: 'records', docId: referenceId, data }])
  if (result.refused.length) throw new Error(result.refused.join(' '))
  return {
    referenceId, ...data, sourceKind, verified: true, duplicate: original.duplicate,
    associationAlreadyStored: result.same > 0,
    originalDownload: `/api/board/foundry-images?sha=${original.sha}`,
  }
}
