import 'server-only'
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { readRefObject, storeRefObject } from './content-store'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES, resolveSourceRecord } from './foundry-images'
import { sha256Of } from './picture-store'
import { canonical, sessionWrite } from './session-write'
import { latestDoc } from './store'

// The big-file half of the Foundry bridge. A request carries at most one chunk (4 MiB, under the 4.5 MB request
// limit); a file record lists its chunks in order and the hash of the whole. Chunks live in the same private refs
// namespace as Foundry images, so nothing here is served by hash to the public.
export const MAX_FOUNDRY_CHUNK_BYTES = MAX_FOUNDRY_SOURCE_BYTES
export const MAX_FOUNDRY_FILE_BYTES = 32 * 1024 * 1024
export const MAX_FOUNDRY_CHUNKS = 16
const FILE_TYPES = new Set(['application/zip', 'model/gltf-binary', 'application/json', 'application/pdf', 'application/octet-stream',
  'image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const SHA = /^[a-f0-9]{64}$/

export async function storeFoundryChunk(bytes: Buffer, expectedSha = '') {
  if (!bytes.length || bytes.length > MAX_FOUNDRY_CHUNK_BYTES) {
    throw new FoundryInputError('A chunk must be between 1 byte and 4 MiB.')
  }
  const sha = sha256Of(bytes)
  if (expectedSha && expectedSha.toLowerCase() !== sha) throw new FoundryInputError('Chunk SHA-256 mismatch.')
  const existing = await readFoundryChunk(sha)
  if (!existing) {
    await storeRefObject(sha, bytes, 'application/octet-stream')
    if (!(await readFoundryChunk(sha))) throw new Error('The stored chunk could not be verified.')
  }
  return { sha, size: bytes.length, duplicate: Boolean(existing) }
}

export async function readFoundryChunk(sha: string) {
  const object = await readRefObject(sha)
  if (!object) return null
  const bytes = Buffer.from(await new Response(object.body).arrayBuffer())
  if (sha256Of(bytes) !== sha) throw new Error('The stored chunk did not pass hash verification.')
  return bytes
}

export async function finalizeFoundryFile(input: Record<string, unknown>) {
  const text = (name: string, max = 250) => {
    const value = typeof input[name] === 'string' ? input[name].trim() : ''
    if (value.length > max) throw new FoundryInputError(`${name} is too long.`)
    return value
  }
  const researchId = text('researchId')
  const title = text('title')
  const source = text('source', 1000)
  const name = text('name')
  const type = text('type')
  const classification = text('classification')
  const sha = text('sha').toLowerCase()
  const chunks = Array.isArray(input.chunks) ? input.chunks.map(c => String(c).toLowerCase()) : []
  if (!researchId || !title || !source || !name || !classification || !FILE_TYPES.has(type)) {
    throw new FoundryInputError(`Provide a research ID, title, source, name, classification and a type from: ${[...FILE_TYPES].join(', ')}.`)
  }
  const producer = cleanProducer(input.producer)
  if (!SHA.test(sha)) throw new FoundryInputError('Supply the whole file SHA-256.')
  if (!chunks.length || chunks.length > MAX_FOUNDRY_CHUNKS || !chunks.every(c => SHA.test(c))) {
    throw new FoundryInputError(`List between 1 and ${MAX_FOUNDRY_CHUNKS} chunk SHA-256 values in order.`)
  }
  const { record: research } = await resolveSourceRecord(researchId)
  const whole = createHash('sha256')
  const sizes: number[] = []
  for (const chunk of chunks) {
    const bytes = await readFoundryChunk(chunk)
    if (!bytes) throw new FoundryInputError(`Chunk ${chunk} has not been deposited.`)
    whole.update(bytes)
    sizes.push(bytes.length)
  }
  const size = sizes.reduce((a, b) => a + b, 0)
  if (size > MAX_FOUNDRY_FILE_BYTES) throw new FoundryInputError('The file exceeds 32 MiB.')
  if (whole.digest('hex') !== sha) throw new FoundryInputError('Whole-file SHA-256 mismatch.')

  const data = {
    kind: 'research', recordType: 'foundry-file', status: 'reference',
    path: String(research.path), body: source, title, researchId, name, classification,
    file: { sha, size, type }, chunks: chunks.map((c, i) => ({ sha: c, size: sizes[i] })),
    ...(producer ? { producer } : {}),
  }
  const fileId = `foundry-file-${createHash('sha256').update(canonical(data)).digest('hex')}`
  const result = await sessionWrite(db, [{ collection: 'records', docId: fileId, data }])
  if (result.refused.length) throw new Error(result.refused.join(' '))
  // A picture says how to see it, so the next lane does not guess which tool takes this ID.
  const picture = type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(name)
  return { fileId, ...data, verified: true, associationAlreadyStored: result.same > 0,
    read: picture ? { tool: 'read_picture', args: { id: fileId } } : { tool: 'foundry_file_read', args: { fileId, part: 0 } } }
}

export async function foundryFileRecord(fileId: string) {
  if (!fileId.startsWith('foundry-file-')) return null
  const doc = await latestDoc('council', 'records', fileId)
  return doc?.recordType === 'foundry-file' ? doc : null
}

// The canonical producer: the environment that made the reference bytes. Free text, bounded, and only these keys, so a
// replay in another environment can be read as advisory against it (docs: council research
// asset-verification-commons-2026-12-05). Omitted producers leave the record, and so its id, as it was.
const PRODUCER_KEYS = ['browser', 'rasterizer', 'page', 'host'] as const
function cleanProducer(value: unknown) {
  if (value === undefined) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FoundryInputError('producer must be an object.')
  const out: Record<string, string> = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (!(PRODUCER_KEYS as readonly string[]).includes(key) || typeof v !== 'string' || !v.trim() || v.length > 250) {
      throw new FoundryInputError(`producer takes ${PRODUCER_KEYS.join(', ')}, each a non-empty string of at most 250 characters.`)
    }
    out[key] = v.trim()
  }
  if (!Object.keys(out).length) throw new FoundryInputError('producer must name at least one of ' + PRODUCER_KEYS.join(', ') + '.')
  return out
}

/** Compare a candidate whole-file hash with the reference. A match is custody; a mismatch is advisory against the
 * reference's producer. With `record`, the result is kept as its own append-only record (the store never rewrites a held
 * record), so a replay never changes the reference. */
export async function verifyFoundryFile(input: Record<string, unknown>) {
  const fileId = typeof input.fileId === 'string' ? input.fileId.trim() : ''
  const candidate = typeof input.sha === 'string' ? input.sha.trim().toLowerCase() : ''
  const environment = typeof input.environment === 'string' ? input.environment.trim().slice(0, 500) : ''
  if (!SHA.test(candidate)) throw new FoundryInputError('Supply the candidate whole-file SHA-256.')
  const reference = await foundryFileRecord(fileId)
  if (!reference) throw new FoundryInputError('No Foundry file has that ID.')
  const file = reference.file as { sha: string; size: number }
  const match = candidate === file.sha
  const result = {
    fileId, match, referenceSha: file.sha, candidateSha: candidate, referenceSize: file.size,
    producer: (reference.producer as Record<string, string> | undefined) ?? null,
    verdict: match ? 'custody: the candidate is the reference file' : 'advisory: the candidate is not the reference file; compare the producer',
  }
  if (input.record !== true) return { ...result, recorded: null }
  if (!environment) throw new FoundryInputError('Name the replay environment to record it.')
  const data = {
    kind: 'research', recordType: 'foundry-replay', status: 'reference', path: String(reference.path),
    title: `Replay of ${fileId}`, body: result.verdict, fileId, environment, match, candidateSha: candidate, referenceSha: file.sha,
  }
  const replayId = `foundry-replay-${createHash('sha256').update(canonical(data)).digest('hex')}`
  const written = await sessionWrite(db, [{ collection: 'records', docId: replayId, data }])
  if (written.refused.length) throw new Error(written.refused.join(' '))
  return { ...result, recorded: replayId }
}
