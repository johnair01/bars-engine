/**
 * Attach one PNG a player picked in their own Drive to a BAR they made.
 * The original stays in the player's Drive. We keep only an Asset row with the verified
 * sha256; retrieval re-reads it from Drive with the owner's grant and re-checks the hash.
 */
import { createHash } from 'node:crypto'
import { MAX_PNG_BYTES, accessTokenFor, fileBytes, fileMeta, isFileId, type DriveConfig, type Fetch } from './google'
import { openToken } from './crypto'

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex')

/** Signature plus a first IHDR chunk; refuses anything else posing as a PNG. */
export function checkPng(b: Buffer): { width: number; height: number } {
  if (b.length < 33 || !b.subarray(0, 8).equals(PNG_SIG) || b.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error('That file is not a PNG')
  }
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

export type Store = {
  grantFor(playerId: string): Promise<{ encryptedRefreshToken: string; revokedAt: Date | null } | null>
  barCreator(barId: string): Promise<string | null>
  createAsset(a: { ownerId: string; barId: string; mimeType: string; metadata: object }): Promise<{ id: string }>
  setAssetUrl(id: string, url: string): Promise<void>
}

export type Deps = { store: Store; fetch: Fetch; cfg: DriveConfig; key: Buffer }

export class AttachError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function readOriginal(d: Deps, playerId: string, fileId: string) {
  const grant = await d.store.grantFor(playerId)
  if (!grant || grant.revokedAt) throw new AttachError(403, 'Connect your Google Drive first')
  const access = await accessTokenFor(d.fetch, d.cfg, openToken(grant.encryptedRefreshToken, d.key))
  return { access, bytes: await fileBytes(d.fetch, access, fileId) }
}

export async function attachDrivePng(d: Deps, playerId: string, input: { barId: string; fileId: string; capture?: boolean }) {
  if (!isFileId(input.fileId)) throw new AttachError(400, 'Missing or malformed Drive file id')
  const creator = await d.store.barCreator(input.barId)
  if (!creator) throw new AttachError(404, 'BAR not found')
  if (creator !== playerId) throw new AttachError(403, "You don't own this BAR")

  const grant = await d.store.grantFor(playerId)
  if (!grant || grant.revokedAt) throw new AttachError(403, 'Connect your Google Drive first')
  const access = await accessTokenFor(d.fetch, d.cfg, openToken(grant.encryptedRefreshToken, d.key))

  const meta = await fileMeta(d.fetch, access, input.fileId)
  if (meta.trashed) throw new AttachError(400, 'That file is in the trash')
  if (meta.mimeType !== 'image/png') throw new AttachError(415, 'Only PNG files can be attached')
  if (Number(meta.size ?? 0) > MAX_PNG_BYTES) throw new AttachError(413, 'PNG must be under 5 MB')

  const bytes = await fileBytes(d.fetch, access, input.fileId)
  if (bytes.length > MAX_PNG_BYTES) throw new AttachError(413, 'PNG must be under 5 MB')
  let dims
  try {
    dims = checkPng(bytes)
  } catch (e) {
    throw new AttachError(415, (e as Error).message)
  }

  const hash = sha256(bytes)
  if (meta.id !== input.fileId || (meta.sha256Checksum && meta.sha256Checksum !== hash))
    throw new AttachError(409, 'Drive revision changed during selection')
  let capture
  if (input.capture) {
    const sharp = (await import('sharp')).default
    const rgba = await sharp(bytes, { limitInputPixels: 16777216 }).ensureAlpha().raw().toBuffer()
    capture = {
      reportedBy: playerId, source: 'deterministic-pixel-001', camera: 'V-07',
      referenceCaptureScriptSha256: '3a4869bfa7a70601bd178fe2b70ff22681795b6ec3881bc411116e39d027c719',
      pixelSHA256: sha256(rgba),
    }
  }
  const asset = await d.store.createAsset({
    ownerId: playerId,
    barId: input.barId,
    mimeType: 'image/png',
    metadata: {
      provider: 'google_drive',
      driveFileId: meta.id,
      name: meta.name,
      driveRevision: meta.headRevisionId ?? hash,
      capture,
      sha256: hash,
      bytes: bytes.length,
      ...dims,
      verifiedAt: new Date().toISOString(),
    },
  })
  const url = `/api/player-drive/assets/${asset.id}`
  await d.store.setAssetUrl(asset.id, url)
  return { assetId: asset.id, url, sha256: hash, bytes: bytes.length, ...dims }
}

/** Owner-only read: re-fetch from Drive and refuse bytes that no longer match the stored hash. */
export async function retrieveDrivePng(
  d: Deps,
  playerId: string,
  asset: { ownerId: string; type: string; metadataJson: string | null },
) {
  if (asset.type !== 'player_drive_png') throw new AttachError(404, 'Not found')
  if (asset.ownerId !== playerId) throw new AttachError(403, 'This image is private to its owner')
  const meta = JSON.parse(asset.metadataJson ?? '{}') as { driveFileId?: string; sha256?: string }
  if (!meta.driveFileId || !meta.sha256) throw new AttachError(500, 'Asset record is incomplete')
  const { bytes } = await readOriginal(d, playerId, meta.driveFileId)
  checkPng(bytes)
  if (sha256(bytes) !== meta.sha256) throw new AttachError(409, 'The Drive file changed since it was attached')
  return bytes
}
