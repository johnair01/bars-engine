import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportFoundryFileToDrive, exportStillToDrive, driveExportConfig, type DriveUploader } from '../foundry-drive-export'

vi.mock('server-only', () => ({}))
const store = vi.hoisted(() => ({ record: null as unknown, chunks: new Map<string, Buffer>() }))
vi.mock('../picture-store', async (orig) => ({
  ...(await orig<typeof import('../picture-store')>()),
  readPictureBytes: async (h: string) => (store.chunks.has(h) ? { bytes: store.chunks.get(h)!, type: 'image/png' } : null),
}))
vi.mock('../foundry-files', () => ({
  foundryFileRecord: async () => store.record,
  readFoundryChunk: async (sha: string) => store.chunks.get(sha) ?? null,
}))

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const env = { FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON: '{}', FOUNDRY_DRIVE_EXPORT_FOLDER_ID: 'folder_abcdefghij' } as unknown as NodeJS.ProcessEnv
const a = Buffer.from('first half '), b = Buffer.from('second half')
const whole = Buffer.concat([a, b])

describe('ARC-001 Foundry file to Drive', () => {
  beforeEach(() => {
    store.chunks = new Map([[sha(a), a], [sha(b), b]])
    store.record = { file: { name: 'x.json', type: 'application/json', sha: sha(whole), size: whole.length }, chunks: [{ sha: sha(a), size: a.length }, { sha: sha(b), size: b.length }] }
  })

  it('fails closed with no scoped credential', async () => {
    const uploader = vi.fn()
    await expect(exportFoundryFileToDrive('foundry-file-1', { uploader: uploader as unknown as DriveUploader, env: {} as NodeJS.ProcessEnv })).rejects.toThrow(/Drive export is off/)
    expect(uploader).not.toHaveBeenCalled()
    expect(driveExportConfig({ FOUNDRY_DRIVE_EXPORT_FOLDER_ID: 'folder_abcdefghij' } as unknown as NodeJS.ProcessEnv)).toBeNull()
  })

  it('uploads the reassembled bytes to the one folder and returns id, digest, size and expiry', async () => {
    let seen: Parameters<DriveUploader>[0] | null = null
    const uploader: DriveUploader = async input => { seen = input; return { id: 'drive-1' } }
    const r = await exportFoundryFileToDrive('foundry-file-1', { uploader, env, now: new Date('2026-12-09T00:00:00Z') })
    expect(r).toMatchObject({ driveFileId: 'drive-1', sha256: sha(whole), size: whole.length, expiresAt: '2026-12-16T00:00:00.000Z' })
    expect(seen!.bytes.equals(whole)).toBe(true)
    expect(seen!.folderId).toBe('folder_abcdefghij')
  })

  it('refuses a file whose chunks do not reproduce the record', async () => {
    store.chunks.set(sha(b), Buffer.from('tampered!!!'))
    const uploader = vi.fn()
    await expect(exportFoundryFileToDrive('foundry-file-1', { uploader: uploader as unknown as DriveUploader, env })).rejects.toThrow(/do not reproduce/)
    expect(uploader).not.toHaveBeenCalled()
  })

  it('refuses an unknown file id', async () => {
    store.record = null
    await expect(exportFoundryFileToDrive('foundry-file-nope', { uploader: vi.fn() as unknown as DriveUploader, env })).rejects.toThrow(/No Foundry file/)
  })
})

describe('a board still to Drive', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
  beforeEach(() => { store.chunks = new Map([[sha(png), png], [sha(a), a]]) })

  it('uploads the exact picture, named by its hash, from a sha or a stills link', async () => {
    const seen: Parameters<DriveUploader>[0][] = []
    const uploader: DriveUploader = async input => { seen.push(input); return { id: 'drive-2' } }
    for (const asked of [sha(png), `https://bars-engine.vercel.app/board/stills/sha/${sha(png)}.png`]) {
      const r = await exportStillToDrive(asked, { uploader, env })
      expect(r).toMatchObject({ driveFileId: 'drive-2', link: 'https://drive.google.com/file/d/drive-2/view', sha256: sha(png), type: 'image/png' })
    }
    expect(seen).toHaveLength(2)
    expect(seen[0]).toMatchObject({ name: `${sha(png)}.png`, mimeType: 'image/png', folderId: 'folder_abcdefghij' })
    expect(seen[0].bytes.equals(png)).toBe(true)
  })

  it('exports nothing for a private refs link, an unknown hash, a non-picture or no credential', async () => {
    const uploader = vi.fn() as unknown as DriveUploader
    await expect(exportStillToDrive(`/board/refs/sha/${sha(png)}.png`, { uploader, env })).rejects.toThrow(/Give a still/)
    await expect(exportStillToDrive('0'.repeat(64), { uploader, env })).rejects.toThrow(/holds no still/)
    await expect(exportStillToDrive(sha(a), { uploader, env })).rejects.toThrow(/not a PNG/)
    await expect(exportStillToDrive(sha(png), { uploader, env: {} as NodeJS.ProcessEnv })).rejects.toThrow(/Drive export is off/)
    expect(uploader).not.toHaveBeenCalled()
  })

  it('passes on why Drive refused', async () => {
    const uploader: DriveUploader = async () => { throw new Error('Service Accounts do not have storage quota') }
    await expect(exportStillToDrive(sha(png), { uploader, env })).rejects.toThrow(/storage quota/)
  })
})
