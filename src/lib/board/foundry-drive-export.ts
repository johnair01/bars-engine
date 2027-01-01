import 'server-only'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { FoundryInputError, sniffMediaType } from './foundry-images'
import { foundryFileRecord, readFoundryChunk } from './foundry-files'
import { readPictureBytes, shaFromUrl } from './picture-store'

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
  // Drive's own entry point, not the package root: the root's types hold all 323 Google APIs, and loading them pushed
  // the Frontend check's type-check past its memory limit (council ticket cmyca6vez03x634gpgtunv8sf). Same `drive` and
  // `auth` objects the root's `google.drive` and `google.auth` are.
  const { drive: driveApi, auth: googleAuth } = await import('googleapis/build/src/apis/drive/index.js')
  const auth = new googleAuth.GoogleAuth({ credentials: JSON.parse(credentials), scopes: [DRIVE_EXPORT_SCOPE] })
  const drive = driveApi({ version: 'v3', auth })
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

type ExportOpts = { uploader?: DriveUploader; env?: NodeJS.ProcessEnv; now?: Date }

function configOrRefuse(env?: NodeJS.ProcessEnv) {
  const config = driveExportConfig(env)
  if (!config) {
    throw new FoundryInputError('Drive export is off: FOUNDRY_DRIVE_EXPORT_CREDENTIALS_JSON and FOUNDRY_DRIVE_EXPORT_FOLDER_ID are not both set. Nothing was exported.')
  }
  return config
}

/** The one upload both exports share. Google's refusal is passed on, so a folder or quota fault can be acted on. */
async function deliver(config: { credentials: string; folderId: string }, opts: ExportOpts,
  file: { name: string; mimeType: string; bytes: Buffer; appProperties: Record<string, string> }) {
  const expiresAt = new Date((opts.now ?? new Date()).getTime() + DRIVE_EXPORT_RETENTION_DAYS * 86_400_000).toISOString()
  let created: Awaited<ReturnType<DriveUploader>>
  try {
    const upload = opts.uploader ?? (await googleUploader(config.credentials))
    created = await upload({ ...file, folderId: config.folderId, appProperties: { ...file.appProperties, expiresAt } })
  } catch (error) {
    const why = error instanceof SyntaxError ? 'the credential is not valid JSON' : error instanceof Error ? error.message.slice(0, 300) : 'no reason given'
    throw new FoundryInputError(`Drive did not take the file: ${why}. Nothing was exported.`)
  }
  return {
    driveFileId: created.id, link: `https://drive.google.com/file/d/${created.id}/view`, size: file.bytes.length, expiresAt,
    expiryNote: `Advisory: Drive does not delete by date. The copy carries expiresAt in its appProperties for a sweep; the store copy stays canonical.`,
  }
}

/** Export one canonical Foundry file to the scoped Drive folder. Returns the Drive file id, the whole-file SHA-256,
 * the size and the retention date. Refuses when no scoped credential is set. `uploader` is for tests. */
export async function exportFoundryFileToDrive(fileId: string, opts: ExportOpts = {}) {
  const config = configOrRefuse(opts.env)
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
  return {
    fileId, sha256: sha,
    ...(await deliver(config, opts, { name: file.name, mimeType: file.type, bytes, appProperties: { foundryFileId: fileId, sha256: sha } })),
    verify: 'Download the Drive file, hash it, and compare with sha256 (foundry_file_verify takes the hash).',
  }
}

/** Export one board still (a sha256 or a /board/stills/sha/ link) so a chat that drops MCP image blocks can open it
 * from Drive (2026-12-23). readPictureBytes reads the public sha/ namespace only, so a private reference cannot leave. */
export async function exportStillToDrive(still: string, opts: ExportOpts = {}) {
  const config = configOrRefuse(opts.env)
  const asked = still.trim()
  const sha = /^[0-9a-f]{64}$/i.test(asked) ? asked.toLowerCase() : shaFromUrl(asked)
  if (!sha || asked.includes('/refs/')) throw new FoundryInputError('Give a still as its sha256 or its /board/stills/sha/ link.')
  const got = await readPictureBytes(sha)
  if (!got) throw new FoundryInputError('The content store holds no still with that hash.')
  const bytes = Buffer.from(got.bytes)
  if (createHash('sha256').update(bytes).digest('hex') !== sha) throw new FoundryInputError('The stored bytes do not match that hash. Nothing was exported.')
  const type = sniffMediaType(bytes)
  if (!type) throw new FoundryInputError('That hash is not a PNG, JPEG, GIF or WebP picture.')
  return {
    still: sha, sha256: sha, type,
    ...(await deliver(config, opts, { name: `${sha}.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`, mimeType: type, bytes, appProperties: { sha256: sha } })),
    verify: 'Open the Drive file and name something visible in the picture.',
  }
}
