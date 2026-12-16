import 'server-only'
import sharp from 'sharp'
import { readFoundryChunk } from './foundry-files'
import { MODEL_TYPE, sniffMediaType, verifiedReference } from './foundry-images'
import { MAX_PICTURE_BYTES, readPictureBytes, sha256Of, shaFromUrl } from './picture-store'
import { latestDoc } from './store'

// One answer for every kind of picture ID the Council store hands out. Before this, a lane holding a foundry-file ID
// (a picture deposited through foundry_file_put_chunk) could not see it: read_picture took only foundry-image IDs in
// the private namespace, and foundry_file_read answered base64 text that no model renders. ChatGPT hit this on
// 2026-12-08 with the approved homestead tool concepts and the woodlot bark (ticket cmxezvzfr).

export const BASE = 'https://bars-engine.vercel.app'
const HEX = /^[0-9a-f]{64}$/
const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i
const DRIVE_ID = /(?:Google Drive|drive\.google\.com\/(?:file\/d\/|open\?id=)|[?&]id=)\s*([A-Za-z0-9_-]{25,})/

export type ReferenceKind = 'visual-reference' | 'model-reference' | 'foundry-file' | 'still'

export type ResolvedReference = {
  id: string
  kind: ReferenceKind
  title: string | null
  researchId: string | null
  /** The bytes read_picture shows: the published picture of a visual reference, the file itself otherwise. */
  sha: string
  /** The original bytes when they differ from what is shown. */
  originalSha: string | null
  type: string | null
  size: number | null
  image: boolean
  chunks: Array<{ sha: string; size: number }> | null
  links: { public?: string; owner?: string; drive?: string }
  /** The one call that answers the bytes, for any lane on the board MCP. */
  read: { tool: string; args: Record<string, unknown> }
}

type Doc = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const fileOf = (v: unknown) => (v && typeof v === 'object' ? v as { sha?: string; size?: number; type?: string } : {})

function driveLink(doc: Doc): string | undefined {
  for (const field of ['body', 'source', 'drive', 'driveUrl']) {
    const m = typeof doc[field] === 'string' ? DRIVE_ID.exec(doc[field] as string) : null
    if (m) return `https://drive.google.com/file/d/${m[1]}/view`
  }
  return undefined
}

/** Read whatever names a picture: a foundry-image-, foundry-model- or foundry-file- record ID, a board stills URL, or
 * a bare sha256 of a board still. A bare hash never opens the private namespace: a private picture needs its record. */
export async function resolveReference(raw: string): Promise<ResolvedReference | null> {
  const input = raw.trim()
  if (!input) return null
  if (input.startsWith('foundry-image-') || input.startsWith('foundry-model-')) {
    const doc = await latestDoc('council', 'records', input)
    const model = input.startsWith('foundry-model-')
    if (doc?.recordType !== (model ? 'model-reference' : 'visual-reference')) return null
    const original = fileOf(doc.original)
    const published = fileOf(doc.published)
    const sha = published.sha ?? original.sha ?? ''
    if (!HEX.test(sha)) return null
    return {
      id: input, kind: model ? 'model-reference' : 'visual-reference', title: str(doc.title), researchId: str(doc.researchId),
      sha, originalSha: original.sha && original.sha !== sha ? original.sha : null,
      type: published.type ?? original.type ?? null, size: published.size ?? original.size ?? null, image: !model, chunks: null,
      links: { owner: `${BASE}/api/board/foundry-images?sha=${sha}`, drive: driveLink(doc) },
      read: model ? { tool: 'read_research_model', args: { docId: input, sha } } : { tool: 'read_picture', args: { id: input } },
    }
  }
  if (input.startsWith('foundry-file-')) {
    const doc = await latestDoc('council', 'records', input)
    if (doc?.recordType !== 'foundry-file') return null
    const file = fileOf(doc.file)
    if (!file.sha || !HEX.test(file.sha)) return null
    const name = str(doc.name) ?? ''
    const image = (file.type ?? '').startsWith('image/') || IMAGE_EXT.test(name)
    const chunks = Array.isArray(doc.chunks) ? doc.chunks as Array<{ sha: string; size: number }> : []
    return {
      id: input, kind: 'foundry-file', title: str(doc.title), researchId: str(doc.researchId), sha: file.sha, originalSha: null,
      type: file.type ?? null, size: file.size ?? null, image, chunks,
      links: { owner: `${BASE}/api/board/foundry-files?file=${input}`, drive: driveLink(doc) },
      read: image ? { tool: 'read_picture', args: { id: input } } : { tool: 'foundry_file_read', args: { fileId: input, part: 0 } },
    }
  }
  const sha = HEX.test(input.toLowerCase()) ? input.toLowerCase() : shaFromUrl(input)
  if (!sha) return null
  return {
    id: sha, kind: 'still', title: null, researchId: null, sha, originalSha: null, type: null, size: null, image: true,
    chunks: null, links: { public: `${BASE}/board/stills/sha/${sha}` }, read: { tool: 'read_picture', args: { sha } },
  }
}

export class ReferenceReadError extends Error {}

/** The verified bytes of a resolved picture. A foundry file is rebuilt from its chunks and checked against its
 * whole-file hash, then its bytes must carry PNG, JPEG, GIF or WebP magic. */
export async function referencePictureBytes(ref: ResolvedReference): Promise<{ bytes: Buffer; type: string }> {
  if (!ref.image) {
    throw new ReferenceReadError(ref.kind === 'model-reference'
      ? 'That reference is a 3D model. Read it with read_research_model.'
      : `That file is not a picture. Read it with foundry_file_read ${JSON.stringify(ref.read.args)}.`)
  }
  if (ref.kind === 'still') {
    const got = await readPictureBytes(ref.sha)
    if (!got) throw new ReferenceReadError(`the content store does not hold ${ref.sha}`)
    return { bytes: Buffer.from(got.bytes), type: got.type }
  }
  if (ref.kind === 'visual-reference') {
    const got = await verifiedReference(ref.sha)
    if (!got) throw new ReferenceReadError('The private reference was not found.')
    if (got.type === MODEL_TYPE) throw new ReferenceReadError('That reference is a 3D model. Read it with read_research_model.')
    return got
  }
  const parts: Buffer[] = []
  for (const chunk of ref.chunks ?? []) {
    const bytes = await readFoundryChunk(chunk.sha)
    if (!bytes) throw new ReferenceReadError(`Chunk ${chunk.sha} of ${ref.id} is missing from the store.`)
    parts.push(bytes)
  }
  const bytes = Buffer.concat(parts)
  if (!bytes.length || sha256Of(bytes) !== ref.sha) throw new ReferenceReadError(`${ref.id} did not pass whole-file hash verification.`)
  const type = sniffMediaType(bytes)
  if (!type) throw new ReferenceReadError(`${ref.id} is not a PNG, JPEG, GIF or WebP picture.`)
  return { bytes, type }
}

/** A picture over the MCP limit is answered as a smaller WebP view, so a model can still look at it. The view is
 * never stored and never stands in for the original: its note names the original hash. */
export async function viewablePicture(bytes: Buffer, type: string, limit = MAX_PICTURE_BYTES) {
  if (bytes.length <= limit) return { bytes, type, preview: false as const }
  for (const edge of [2048, 1600, 1200, 900]) {
    const view = await sharp(bytes, { limitInputPixels: 64_000_000 }).autoOrient()
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer()
    if (view.length <= limit) return { bytes: view, type: 'image/webp', preview: true as const, edge }
  }
  throw new ReferenceReadError('The picture is too large to show even as a preview. Use the owner download link.')
}
