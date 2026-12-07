import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))

const { FoundryInputError } = await import('../foundry-images')
const { readFoundryAttachment } = await import('../foundry-attachments')

describe('the Foundry attachment door', () => {
  // The host presents a file parameter as text on some calls, and a generated image arrives as a sandbox path. Neither
  // can be fetched, so the refusal has to name the unsupported presentation and the route that does work, instead of
  // reading as if no file had been sent. Measured on the deployed 1.11.0 door, not on a host.
  it('names a text file parameter as unsupported, with the route that works', async () => {
    for (const value of ['/mnt/data/image.png', 'file_abc123', 'chat_upload://image_0']) {
      const failure = await readFoundryAttachment(value).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(FoundryInputError)
      expect(String((failure as Error).message)).toMatch(/as text/)
      expect(String((failure as Error).message)).toMatch(/Attach the image in the conversation/)
    }
  })

  it('names a call with no file rather than a malformed one', async () => {
    for (const value of [undefined, null, 42]) {
      const failure = await readFoundryAttachment(value).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(FoundryInputError)
      expect(String((failure as Error).message)).toMatch(/No file arrived/)
    }
  })

  it('still refuses a host file object that is incomplete or off OpenAI file hosts', async () => {
    const noUrl = await readFoundryAttachment({ file_id: 'file_abc123' }).catch((e: unknown) => e)
    expect(String((noUrl as Error).message)).toMatch(/file ID and temporary download URL/)
    for (const download_url of ['http://files.oaiusercontent.com/a.png', 'https://example.com/a.png',
      'https://user:pass@files.oaiusercontent.com/a.png', 'https://files.oaiusercontent.com:8443/a.png']) {
      const refused = await readFoundryAttachment({ file_id: 'file_abc123', download_url }).catch((e: unknown) => e)
      expect(refused).toBeInstanceOf(FoundryInputError)
    }
  })
})
