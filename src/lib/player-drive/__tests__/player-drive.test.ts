import { describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { openToken, sealToken, signState, verifyState, loadKey } from '../crypto'
import { AttachError, attachDrivePng, checkPng, retrieveDrivePng, sha256, type Deps, type Store } from '../attach'
import { consentUrl, DRIVE_SCOPE, exchangeCode, isFileId } from '../google'

const key = randomBytes(32)
const cfg = { clientId: 'cid', clientSecret: 'sec', redirectUri: 'https://x.test/api/player-drive/callback' }

function png(extra = 0): Buffer {
  const b = Buffer.alloc(33 + extra)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(64, 16)
  b.writeUInt32BE(48, 20)
  return b
}

function fakeDrive(files: Record<string, { meta: object; bytes: Buffer }>) {
  const calls: string[] = []
  const f = (async (url: string, init?: RequestInit) => {
    calls.push(String(url))
    if (String(url).includes('/token')) return Response.json({ access_token: 'at' })
    const id = String(url).match(/files\/([^?]+)/)?.[1] ?? ''
    const file = files[id]
    if (!file || (init?.headers as Record<string, string>)?.authorization !== 'Bearer at') return new Response('no', { status: 404 })
    return String(url).includes('alt=media') ? new Response(new Uint8Array(file.bytes)) : Response.json(file.meta)
  }) as unknown as typeof fetch
  return { f, calls }
}

function memStore(over: Partial<{ creator: string | null; revoked: boolean; noGrant: boolean }> = {}) {
  const assets: any[] = []
  const store: Store = {
    grantFor: async () =>
      over.noGrant ? null : { encryptedRefreshToken: sealToken('rt', key), revokedAt: over.revoked ? new Date() : null },
    barCreator: async () => (over.creator === undefined ? 'p1' : over.creator),
    createAsset: async (a) => {
      assets.push({ ...a, id: 'a1' })
      return { id: 'a1' }
    },
    setAssetUrl: async (_id, url) => {
      assets[0].url = url
    },
  }
  return { store, assets }
}

const GOOD = 'file_id_good_01'
const mk = (bytes: Buffer, mime = 'image/png', extra: object = {}) => ({
  [GOOD]: { meta: { id: GOOD, name: 'shot.png', mimeType: mime, size: String(bytes.length), ...extra }, bytes },
})

describe('sealing and state', () => {
  it('round-trips a token and rejects tampering', () => {
    const s = sealToken('refresh-abc', key)
    expect(s).not.toContain('refresh-abc')
    expect(openToken(s, key)).toBe('refresh-abc')
    expect(() => openToken(s.slice(0, -2) + 'AA', key)).toThrow()
    expect(() => openToken(s, randomBytes(32))).toThrow()
  })
  it('rejects a bad key', () => {
    expect(() => loadKey(undefined)).toThrow()
    expect(() => loadKey(Buffer.alloc(8).toString('base64'))).toThrow()
    expect(loadKey(key.toString('base64')).equals(key)).toBe(true)
  })
  it('state binds to one player and expires', () => {
    const st = signState('p1', key, 1000)
    expect(verifyState(st, 'p1', key, 2000)).toBe(true)
    expect(verifyState(st, 'p2', key, 2000)).toBe(false)
    expect(verifyState(st, 'p1', key, 1000 + 11 * 60 * 1000)).toBe(false)
    expect(verifyState(null, 'p1', key)).toBe(false)
    expect(verifyState(st.replace('p1', 'p2'), 'p2', key, 2000)).toBe(false)
  })
})

describe('consent', () => {
  it('asks for drive.file only, offline, with consent', () => {
    const u = new URL(consentUrl(cfg, 'st'))
    expect(u.searchParams.get('scope')).toBe(DRIVE_SCOPE)
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(u.searchParams.get('state')).toBe('st')
  })
  it('refuses a grant missing the scope or the refresh token', async () => {
    const mkf = (b: object) => (async () => Response.json(b)) as unknown as typeof fetch
    await expect(exchangeCode(mkf({ refresh_token: 'r', scope: 'email' }), cfg, 'c')).rejects.toThrow(/not granted/)
    await expect(exchangeCode(mkf({ scope: DRIVE_SCOPE }), cfg, 'c')).rejects.toThrow(/refresh token/)
    await expect(exchangeCode(mkf({ refresh_token: 'r', scope: DRIVE_SCOPE }), cfg, 'c')).resolves.toMatchObject({ refreshToken: 'r' })
  })
  it('validates file ids', () => {
    expect(isFileId(GOOD)).toBe(true)
    expect(isFileId('../etc/passwd')).toBe(false)
    expect(isFileId('x?alt=media')).toBe(false)
  })
})

describe('attach', () => {
  const run = (files: Record<string, any>, storeOver = {}, input = { barId: 'b1', fileId: GOOD }) => {
    const { f } = fakeDrive(files)
    const { store, assets } = memStore(storeOver)
    const deps: Deps = { store, fetch: f, cfg, key }
    return { p: attachDrivePng(deps, 'p1', input), assets, deps }
  }

  it('attaches a PNG, records the hash and keeps no bytes or public url', async () => {
    const bytes = png(40)
    const { p, assets } = run(mk(bytes))
    const r = await p
    expect(r.sha256).toBe(sha256(bytes))
    expect(r).toMatchObject({ assetId: 'a1', url: '/api/player-drive/assets/a1', width: 64, height: 48 })
    expect(assets[0].mimeType).toBe('image/png')
    expect(assets[0].metadata.driveFileId).toBe(GOOD)
    expect(JSON.stringify(assets[0])).not.toMatch(/https?:\/\/|rt|Bearer/)
  })
  it('rejects a non-owner of the BAR', async () => {
    await expect(run(mk(png()), { creator: 'someone-else' }).p).rejects.toMatchObject({ status: 403 })
    await expect(run(mk(png()), { creator: null }).p).rejects.toMatchObject({ status: 404 })
  })
  it('requires a live grant', async () => {
    await expect(run(mk(png()), { noGrant: true }).p).rejects.toMatchObject({ status: 403 })
    await expect(run(mk(png()), { revoked: true }).p).rejects.toMatchObject({ status: 403 })
  })
  it('rejects wrong mime, fake png, trash, oversize and bad ids', async () => {
    await expect(run(mk(png(), 'image/jpeg')).p).rejects.toMatchObject({ status: 415 })
    await expect(run(mk(Buffer.alloc(60, 1))).p).rejects.toMatchObject({ status: 415 })
    await expect(run(mk(png(), 'image/png', { trashed: true })).p).rejects.toMatchObject({ status: 400 })
    await expect(run(mk(png(), 'image/png', { size: String(6 * 1024 * 1024) })).p).rejects.toMatchObject({ status: 413 })
    await expect(run(mk(png()), {}, { barId: 'b1', fileId: '../x' }).p).rejects.toMatchObject({ status: 400 })
  })
  it('checkPng reads dimensions', () => {
    expect(checkPng(png())).toEqual({ width: 64, height: 48 })
  })
})

describe('private retrieval', () => {
  const bytes = png(10)
  const asset = (over = {}) => ({
    ownerId: 'p1',
    type: 'player_drive_png',
    metadataJson: JSON.stringify({ driveFileId: GOOD, sha256: sha256(bytes) }),
    ...over,
  })
  const deps = (b: Buffer): Deps => ({ store: memStore().store, fetch: fakeDrive(mk(b)).f, cfg, key })

  it('returns bytes to the owner when the hash matches', async () => {
    expect((await retrieveDrivePng(deps(bytes), 'p1', asset())).equals(bytes)).toBe(true)
  })
  it('refuses a different player', async () => {
    await expect(retrieveDrivePng(deps(bytes), 'p2', asset())).rejects.toMatchObject({ status: 403 })
  })
  it('refuses when the Drive file changed', async () => {
    await expect(retrieveDrivePng(deps(png(11)), 'p1', asset())).rejects.toMatchObject({ status: 409 })
  })
  it('refuses another asset type', async () => {
    await expect(retrieveDrivePng(deps(bytes), 'p1', asset({ type: 'bar_attachment' }))).rejects.toBeInstanceOf(AttachError)
  })
})
it('pins Drive revision and rejects a metadata/media race before writing', async () => {
  const bytes = png()
  const { store, assets } = memStore()
  const attach = (sha256Checksum: string) => attachDrivePng({
    key, cfg, store,
    fetch: fakeDrive(mk(bytes, 'image/png', { headRevisionId: 'rev1', sha256Checksum })).f,
  }, 'p1', { barId: 'bar', fileId: GOOD })
  await expect(attach('stale')).rejects.toMatchObject({ status: 409 })
  expect(assets).toHaveLength(0)
  await attach(sha256(bytes))
  expect(assets[0].metadata.driveRevision).toBe('rev1')
})
