/**
 * Google Drive calls for player-owned custody. Plain fetch (injectable) so tests need no network.
 * Scope is drive.file: the app can open only files the player picked for it, never their whole Drive.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
export const MAX_PNG_BYTES = 5 * 1024 * 1024

export type Fetch = typeof fetch
export type DriveConfig = { clientId: string; clientSecret: string; redirectUri: string }

export function readConfig(env: Record<string, string | undefined>, origin: string): DriveConfig {
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('Google Drive OAuth is not configured')
  return {
    clientId,
    clientSecret,
    redirectUri: env.GOOGLE_DRIVE_REDIRECT_URI || `${origin}/api/player-drive/callback`,
  }
}

export function consentUrl(cfg: DriveConfig, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function tokenCall(f: Fetch, params: Record<string, string>) {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  if (!res.ok) throw new Error(`Google token endpoint refused (${res.status})`)
  return (await res.json()) as { access_token?: string; refresh_token?: string; scope?: string }
}

export async function exchangeCode(f: Fetch, cfg: DriveConfig, code: string) {
  const t = await tokenCall(f, {
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code',
  })
  if (!t.refresh_token) throw new Error('Google returned no refresh token; consent was not completed')
  if (!(t.scope ?? '').split(' ').includes(DRIVE_SCOPE)) throw new Error('Drive file access was not granted')
  return { refreshToken: t.refresh_token, scope: t.scope as string }
}

export async function accessTokenFor(f: Fetch, cfg: DriveConfig, refreshToken: string): Promise<string> {
  const t = await tokenCall(f, {
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
  })
  if (!t.access_token) throw new Error('Google returned no access token')
  return t.access_token
}

export async function revokeToken(f: Fetch, token: string): Promise<void> {
  await f('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
  })
}

const FILE_ID = /^[A-Za-z0-9_-]{10,120}$/
export const isFileId = (s: unknown): s is string => typeof s === 'string' && FILE_ID.test(s)

export async function fileMeta(f: Fetch, accessToken: string, fileId: string) {
  const res = await f(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,size,trashed,headRevisionId,sha256Checksum`,
    { headers: { authorization: `Bearer ${accessToken}` } },
  )
  if (!res.ok) throw new Error(`Drive would not show that file (${res.status})`)
  return (await res.json()) as { id: string; name: string; mimeType: string; size?: string; trashed?: boolean; headRevisionId?: string; sha256Checksum?: string }
}

export async function fileBytes(f: Fetch, accessToken: string, fileId: string): Promise<Buffer> {
  const res = await f(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) throw new Error(`Drive would not send that file (${res.status})`)
  return Buffer.from(await res.arrayBuffer())
}
