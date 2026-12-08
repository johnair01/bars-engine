import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('../content-store', () => ({ readRefObject: m.read, storeRefObject: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: {} }))
import { sha256Of } from '../picture-store'
import { sniffMediaType, verifiedReference } from '../foundry-images'

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)])
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
const gif = Buffer.from('GIF89a\0\0\0\0')
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')])
const stored = (bytes: Buffer, type = 'application/octet-stream') => ({ body: new Blob([new Uint8Array(bytes)]).stream(), type })

describe('image magic sniff for octet-stream deposits', () => {
  it.each([[png, 'image/png'], [jpeg, 'image/jpeg'], [gif, 'image/gif'], [webp, 'image/webp']])('names %#', async (bytes, type) => {
    expect(sniffMediaType(bytes)).toBe(type)
    m.read.mockResolvedValueOnce(stored(bytes))
    expect((await verifiedReference(sha256Of(bytes)))?.type).toBe(type)
  })
  it('still refuses unknown bytes and hash mismatches', async () => {
    const junk = Buffer.from('not an image at all')
    m.read.mockResolvedValueOnce(stored(junk))
    await expect(verifiedReference(sha256Of(junk))).rejects.toThrow()
    m.read.mockResolvedValueOnce(stored(png))
    await expect(verifiedReference('0'.repeat(64))).rejects.toThrow()
  })
})
