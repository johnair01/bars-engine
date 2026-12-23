import 'server-only'
import { createHash } from 'node:crypto'
import { readLiveFile, livePathError } from '@/lib/live/store'

const MAX_ORIGINAL = 4 * 1024 * 1024
const MAX_MANIFEST = 3 * 1024 * 1024
const MAX_ENCODED = 4 * Math.ceil(MAX_ORIGINAL / 3)
const MAX_PARTS = 16
const HASH = /^[a-f0-9]{64}$/
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
type Stored = { body: ReadableStream<Uint8Array>; entry: { sha: string; size: number } }
type Reader = (path: string) => Promise<Stored | null>
type ObjectMap = Record<string, unknown>
function obj(v: unknown): ObjectMap {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid manifest object.')
  return v as ObjectMap
}
function hash(v: unknown): string {
  if (typeof v !== 'string' || !HASH.test(v)) throw new Error('Invalid SHA-256.')
  return v
}
function pathWithin(v: unknown, prefix: string): string {
  if (typeof v !== 'string' || !v.startsWith(prefix) || livePathError(v)) throw new Error('Artifact path outside source package.')
  return v
}
async function verifiedRead(read: Reader, path: string, expected: string, ceiling: number): Promise<Buffer> {
  const found = await read(path)
  if (!found) throw new Error('Stored artifact missing.')
  if (found.entry.sha !== expected || !Number.isSafeInteger(found.entry.size) || found.entry.size < 1 || found.entry.size > ceiling) {
    await found.body.cancel()
    throw new Error('Stored artifact metadata mismatch or size limit.')
  }
  const reader = found.body.getReader()
  const chunks: Buffer[] = []
  let n = 0
  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > ceiling || n > found.entry.size) throw new Error('Stored artifact exceeds declared size.')
      chunks.push(Buffer.from(value))
    }
  } catch (e) {
    await reader.cancel().catch(() => undefined)
    throw e
  } finally { reader.releaseLock() }
  const bytes = Buffer.concat(chunks, n)
  if (n !== found.entry.size || sha(bytes) !== expected) throw new Error('Stored artifact integrity mismatch.')
  return bytes
}
export type StoredReferenceRequest = {
  manifestPath: string
  manifestSha: string
  artifactPath: string
  expectedOriginalSha: string
}
/** Byte resolver only. Caller must authorize the source and target association before invoking.
 * No external URL fetches, private hash lookup, writes, or approval decisions. */
export async function resolveStoredReference(input: StoredReferenceRequest, read: Reader = readLiveFile) {
  const manifestSha = hash(input.manifestSha)
  const originalSha = hash(input.expectedOriginalSha)
  if (typeof input.manifestPath !== 'string' || livePathError(input.manifestPath) ||
      !input.manifestPath.endsWith('/manifest.json')) throw new Error('Invalid source manifest path.')
  const root = input.manifestPath.slice(0, -'manifest.json'.length)
  const raw = await verifiedRead(read, input.manifestPath, manifestSha, MAX_MANIFEST)
  const manifest = obj(JSON.parse(raw.toString('utf8')))
  if (!Array.isArray(manifest.files)) throw new Error('Missing manifest inventory.')
  const matches = manifest.files.map(obj).filter(row => row.path === input.artifactPath)
  if (matches.length !== 1) throw new Error('Artifact must resolve uniquely.')
  const row = matches[0]
  const size = row.size
  if (row.role !== 'original-visual-reference' || hash(row.sha256) !== originalSha ||
      typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > MAX_ORIGINAL) {
    throw new Error('Original reference metadata mismatch.')
  }
  let bytes: Buffer
  if (row.storage === 'direct') {
    bytes = await verifiedRead(read, pathWithin(row.live_path, root), originalSha, size)
  } else if (row.storage === 'base64-parts') {
    if (!Array.isArray(row.parts) || !row.parts.length || row.parts.length > MAX_PARTS) throw new Error('Invalid part inventory.')
    const seen = new Set<string>()
    const parts: Buffer[] = []
    let total = 0
    const encodedSize = 4 * Math.ceil(size / 3)
    for (const value of row.parts) {
      const part = obj(value)
      const path = pathWithin(part.live_path, root)
      if (seen.has(path)) throw new Error('Duplicate part path.')
      seen.add(path)
      const b = await verifiedRead(read, path, hash(part.sha256), Math.min(MAX_ENCODED, encodedSize - total))
      total += b.length
      parts.push(b)
    }
    if (total !== encodedSize) throw new Error('Encoded original size mismatch.')
    const encoded = Buffer.concat(parts, total).toString('ascii')
    bytes = Buffer.from(encoded, 'base64')
    if (bytes.toString('base64') !== encoded) throw new Error('Noncanonical base64 original.')
  } else throw new Error('Unsupported original storage mode.')
  if (bytes.length !== size || sha(bytes) !== originalSha) throw new Error('Original integrity mismatch.')
  return { bytes, sha256: originalSha, size, manifestSha, artifactPath: input.artifactPath }
}
