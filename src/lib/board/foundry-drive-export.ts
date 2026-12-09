import 'server-only'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { FoundryInputError } from './foundry-images'
import { foundryFileRecord, readFoundryChunk } from './foundry-files'

// ARC-001 native delivery adapter: copy one canonical Foundry file into ONE scoped Drive folder so a client that
// reads Drive natively (ChatGPT) can fetch the real bytes. Fail closed: with no scoped credential and folder the
// export refuses and nothing leaves the store. The adapter never creates a permission, so nothing becomes public;
// the folder's owner shares the folder with the reader by hand.
//
// Env (both required): FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON, a service-account key JSON, and
// FOUNDRY_DRIVE_EXPORT_FOLDER_ID, the one folder it may write to. The scope is drive.file (files this account made),
// narrower than the read-only mirror credential in scripts/lib/google-workspace-mirror, which cannot write.
export const DRIVE_EXPORT_SCOPE = 'https://www.googleapis.com/auth/drive.file'
export const DRIVE_EXPORT_RETENTION_DAYS = 7

export type DriveUploader = (input: { name: string; mimeType: string; bytes: Buffer; folderId: string; appProperties: Record<string, string> }) =>
  Promise<{ id: string; size?: string | null; md5Checksum?: string | null }>

export function driveExportConfig(env: NodeJS.ProcessEnv = process.env) {
  const credentials = env.FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON?.trim() ?? ''
  const folderId = env.FOUNDRY_DRIVE_EXPORT_FOLDER_ID?.trim() ?? ''
  if (!credentials || !folderId) return null
  if (!/^[A-Za-z0-9_-]{10,}$/.test(folderId)) throw new FoundryInputError('FOUNDRY_DRIVE_EXPORT_FOLDER_ID is not a Drive folder id.')
  return { credentials, folderId }
}

async function googleUploader(credentials: string): Promise<DriveUploader> {
  const { google } = await import('googleapis')
  const auth = new google.auth.GoogleAuth({ credentials: JSON.parse(credentials), scopes: [DRIVE_EXPORT_SCOPE] })
  const drive = google.drive({ version: 'v3', auth })
  return async ({ name, mimeType, bytes, folderId, appProperties }) => {
    const res = await drive.files.create({
      requestBody: { name, parents: [folderId], appProperties },
      media: { mimeType, body: Readable.from(bytes) },
      fields: 'id,size,md5Checksum',
      supportsAllDrives: true,
    })
    return { id: String(res.data.id), size: res.data.size, md5Checksum: res.data.md5Checksum }
  }
}

/** Export one canonical Foundry file to the scoped Drive folder. Returns the Drive file id, the whole-file SHA-256,
 * the size and the retention date. Refuses when no scoped credential is set. `uploader` is for tests. */
export async function exportFoundryFileToDrive(fileId: string, opts: { uploader?: DriveUploader; env?: NodeJS.ProcessEnv; now?: Date } = {}) {
  const config = driveExportConfig(opts.env)
  if (!config) {
    throw new FoundryInputError('Drive export is off: FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON and FOUNDRY_DRIVE_EXPORT_FOLDER_ID are not both set. Nothing was exported.')
  }
  const record = await foundryFileRecord(fileId)
  if (!record) throw new FoundryInputError('No Foundry file has that ID.')
  const file = record.file as { name: string; type: string; sha: string; size: number }
  const chunks = (record.chunks ?? []) as Array<{ sha: string; size: number }>
  const parts: Buffer[] = []
  for (const chunk of chunks) {
    const bytes = await readFoundryChunk(chunk.sha)
    if (!bytes) throw new FoundryInputError('A chunk of that file is missing from the store.')
    parts.push(bytes)
  }
  const bytes = Buffer.concat(parts)
  const sha = createHash('sha256').update(bytes).digest('hex')
  if (sha !== file.sha || bytes.length !== file.size) throw new FoundryInputError('The stored chunks do not reproduce the file record. Nothing was exported.')
  const expiresAt = new Date((opts.now ?? new Date()).getTime() + DRIVE_EXPORT_RETENTION_DAYS * 86_400_000).toISOString()
  const upload = opts.uploader ?? (await googleUploader(config.credentials))
  const created = await upload({
    name: file.name, mimeType: file.type, bytes, folderId: config.folderId,
    appProperties: { foundryFileId: fileId, sha256: sha, expiresAt },
  })
  return {
    fileId, driveFileId: created.id, sha256: sha, size: bytes.length, expiresAt,
    expiryNote: `Advisory: Drive does not delete by date. The copy carries expiresAt in its appProperties for a sweep; the store copy stays canonical.`,
    verify: 'Download the Drive file, hash it, and compare with sha256 (foundry_file_verify takes the hash).',
  }
}
