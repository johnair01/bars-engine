import 'server-only'
import { FoundryInputError, MAX_FOUNDRY_SOURCE_BYTES } from './foundry-images'

export async function readFoundryAttachment(value: unknown) {
  if (typeof value !== 'object' || !value) throw new FoundryInputError('Supply an authorized image attachment.')
  const { file_id, download_url } = value as Record<string, unknown>
  if (typeof file_id !== 'string' || !file_id.trim() || file_id.length > 250 || typeof download_url !== 'string') {
    throw new FoundryInputError('The host did not supply a file ID and temporary download URL.')
  }
  let url: URL
  try {
    url = new URL(download_url)
  } catch {
    throw new FoundryInputError('The host did not supply a valid download URL.')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(url.hostname === 'oaiusercontent.com' || url.hostname.endsWith('.oaiusercontent.com'))) {
    throw new FoundryInputError('The download URL must be on an OpenAI file host.')
  }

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
