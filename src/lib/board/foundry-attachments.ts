import 'server-only'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES } from './foundry-images'

/** Typed, sanitized reasons an attachment is refused before any fetch. A predicate names which check failed and nothing
 * the host sent: no URL, hostname, file ID, credential, query or byte ever enters a diagnostic. */
export const ATTACHMENT_PREDICATES = [
  'not_object', 'file_id_invalid', 'download_url_missing', 'url_unparseable', 'not_https', 'has_credentials', 'has_port',
  'host_not_allowed',
] as const
export type AttachmentPredicate = (typeof ATTACHMENT_PREDICATES)[number]

export class FoundryAttachmentError extends FoundryInputError {
  constructor(readonly predicate: AttachmentPredicate, message: string) {
    super(`${message} [attachment:${predicate}]`)
  }
}

const refuse = (predicate: AttachmentPredicate, message: string): never => {
  throw new FoundryAttachmentError(predicate, message)
}

/** Validates the host-supplied attachment object. Returns the parsed URL and file ID, or throws a typed refusal. */
export function checkFoundryAttachment(value: unknown) {
  if (typeof value !== 'object' || !value) return refuse('not_object', 'Supply an authorized image attachment.')
  const { file_id, download_url } = value as Record<string, unknown>
  if (typeof file_id !== 'string' || !file_id.trim() || file_id.length > 250) {
    return refuse('file_id_invalid', 'The host did not supply a usable file ID.')
  }
  if (typeof download_url !== 'string' || !download_url) {
    return refuse('download_url_missing', 'The host did not supply a temporary download URL.')
  }
  let url: URL
  try {
    url = new URL(download_url)
  } catch {
    return refuse('url_unparseable', 'The host did not supply a valid download URL.')
  }
  if (url.protocol !== 'https:') refuse('not_https', 'The download URL must use HTTPS.')
  if (url.username || url.password) refuse('has_credentials', 'The download URL must not carry credentials.')
  if (url.port) refuse('has_port', 'The download URL must not name a port.')
  if (!(url.hostname === 'oaiusercontent.com' || url.hostname.endsWith('.oaiusercontent.com'))) {
    refuse('host_not_allowed', 'The download URL must be on an OpenAI file host.')
  }
  return { url, fileId: file_id }
}

export async function readFoundryAttachment(value: unknown) {
  const { url, fileId: file_id } = checkFoundryAttachment(value)

  try {
    const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    if (!response.ok || !response.body) throw new FoundryInputError('The attachment is unavailable. Attach it again.')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { value: chunk, done } = await reader.read()
        if (done) break
        size += chunk.length
        if (size > MAX_FOUNDRY_SOURCE_BYTES) throw new FoundryInputError('The original exceeds 4 MiB.')
        chunks.push(chunk)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
      reader.releaseLock()
    }
    return { bytes: Buffer.concat(chunks, size), fileId: file_id }
  } catch (error) {
    if (error instanceof FoundryInputError) throw error
    throw new FoundryInputError('The attachment could not be fetched. Attach it again.')
  }
}
