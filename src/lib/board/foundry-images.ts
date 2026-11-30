import 'server-only'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { db } from '@/lib/db'
import { readRefObject, storeRefObject } from './content-store'
import { MAX_PICTURE_BYTES, sha256Of } from './picture-store'
import { canonical, sessionWrite } from './session-write'
import { latestDoc } from './store'

// One binary upload per request, below the deployment's 4.5 MB request limit.
export const MAX_FOUNDRY_SOURCE_BYTES = 4 * 1024 * 1024
const MAX_PIXELS = 24_000_000
const TYPES: Record<string, string> = {
  png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
}

export class FoundryInputError extends Error {}

export async function verifiedReference(sha: string) {
  const object = await readRefObject(sha)
  if (!object) return null
  const bytes = Buffer.from(await new Response(object.body).arrayBuffer())
  if (sha256Of(bytes) !== sha || !Object.values(TYPES).includes(object.type ?? '')) {
    throw new Error('The stored reference did not pass hash and media verification.')
  }
  return { bytes, type: object.type! }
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

export async function publishFoundryImage(bytes: Buffer, input: Record<string, unknown>) {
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
  const strands = field('strands').split(',').map(s => s.trim()).filter(Boolean)
  const milestones = field('milestones').split(',').map(s => s.trim()).filter(Boolean)
  const decisions = field('decisions').split(',').map(s => s.trim()).filter(Boolean)
  const overviewReferenceId = field('overviewReferenceId')
  const expectedOriginalSha = field('expectedOriginalSha').toLowerCase()
  if (!researchId || !title || !source || !classification || !['overview', 'detail', 'reference'].includes(role)) {
    throw new FoundryInputError('Provide a research ID, title, source, classification and image role.')
  }
  if (expectedOriginalSha && !/^[a-f0-9]{64}$/.test(expectedOriginalSha)) {
    throw new FoundryInputError('Expected original SHA-256 must be 64 hexadecimal digits.')
  }
  if (!bytes.length || bytes.length > MAX_FOUNDRY_SOURCE_BYTES) {
    throw new FoundryInputError('Original files must be between 1 byte and 4 MiB.')
  }
  if (expectedOriginalSha && sha256Of(bytes) !== expectedOriginalSha) {
    throw new FoundryInputError('Original SHA-256 mismatch.')
  }
  const research = await latestDoc('council', 'records', researchId)
  if (research?.kind !== 'research' || research.recordType === 'visual-reference') {
    throw new FoundryInputError('The research ID must name an existing Council research record.')
  }
  let overviewSha: string | null = null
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

  const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'warning' })
  let metadata: sharp.Metadata
  try {
    metadata = await image.metadata()
  } catch {
    throw new FoundryInputError('The image is invalid or too large to decode.')
  }
  const type = TYPES[metadata.format ?? '']
  if (!type) throw new FoundryInputError('Use a PNG, JPEG, GIF or WebP image.')
  try {
    // Decode the image as well as its header, including every frame for animated images.
    await sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS, failOn: 'warning' }).stats()
  } catch {
    throw new FoundryInputError('The image is invalid or too large to decode.')
  }

  let publishedBytes = bytes
  let publishedType = type
  const transformations: Array<{ operation: string; settings?: object }> = []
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

  const original = await preserve(bytes, type)
  const published = publishedBytes === bytes ? original : await preserve(publishedBytes, publishedType)
  const data = {
    kind: 'research', recordType: 'visual-reference', status: 'reference',
    path: String(research.path), body: source, title, researchId, role, classification, strands, milestones, decisions,
    overviewReferenceId: overviewReferenceId || null, overviewSha,
    original: { sha: original.sha, size: original.size, type: original.type },
    published: { sha: published.sha, size: published.size, type: published.type },
    transformations,
  }
  const referenceId = `foundry-image-${createHash('sha256').update(canonical(data)).digest('hex')}`
  const result = await sessionWrite(db, [{ collection: 'records', docId: referenceId, data }])
  if (result.refused.length) throw new Error(result.refused.join(' '))
  return {
    referenceId, ...data, verified: true, duplicate: original.duplicate,
    associationAlreadyStored: result.same > 0,
    originalDownload: `/api/board/foundry-images?sha=${original.sha}`,
  }
}
