/**
 * @route POST /api/worldsmith/[env]/capture
 * @entity SYSTEM
 * @description Capture 1/4 (ticket cmxnugq0402kjkv9nw7kgmlhk, part of cmxnmwlua00nhkv9nhnpvc8re). A sandboxed /live
 *   Worldsmith page posts one PNG of its live session; the server checks size, type and sha256 and stores it through the
 *   existing Council picture store (src/lib/board/picture-store.ts, the store put_picture writes), so the same bytes
 *   always give the same stored sha and read_picture returns them. Auth is the worldsmith submit key
 *   (`Authorization: Bearer ws1.…`); no Council or MCP token reaches the page.
 *   Capture 2/4 (cmxnugqgd02kkkv9nnxxji52t): the app wrapper /worldsmith/<env> relays the page's frame with the signed-in
 *   admin's session instead of a key, so nothing is downloaded and no credential reaches the page. `meta` (camera id, mode,
 *   pixel size, PNG sha, source revision, camera pose) is checked against the bytes and echoed back.
 * @permissions worldsmith submit key, or a signed-in admin session
 * @example POST /api/worldsmith/steven-architecture-workshop-003/capture {"data":"data:image/png;base64,…","sha":"<sha256 hex>"}
 */
import { NextRequest, NextResponse } from 'next/server'
import { envError } from '@/lib/live/worldsmith'
import { verifyWorldsmithKey } from '@/lib/worldsmith/token'
import { getCurrentPlayer } from '@/lib/auth'
import { decodePictureData, sha256Of, storePicture } from '@/lib/board/picture-store'

export const dynamic = 'force-dynamic'
// A /live page runs in an opaque origin, so its requests are cross-origin; the key, not the origin, is the credential.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS })
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }) }

export async function POST(req: NextRequest, { params }: { params: Promise<{ env: string }> }) {
  const { env } = await params
  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  let by: unknown = bearer ? verifyWorldsmithKey(bearer) : null
  if (!bearer) {
    const p = await getCurrentPlayer().catch(() => null)
    if (p?.roles?.some(r => r.role.key === 'admin')) by = p.id
  }
  if (!by) return json({ ok: false, error: 'A worldsmith submit key or a signed-in admin is needed. Open /worldsmith/key while signed in as an admin.' }, 401)
  if (envError(env)) return json({ ok: false, error: envError(env) }, 400)
  const body = (await req.json().catch(() => null)) as { data?: unknown; sha?: unknown; meta?: unknown } | null
  if (!body || typeof body.data !== 'string') return json({ ok: false, error: 'data is required: the PNG as a data:image/png URI' }, 400)
  const decoded = decodePictureData(body.data, 'image/png')
  if ('error' in decoded) return json({ ok: false, error: decoded.error }, decoded.error.includes('bytes') ? 413 : 400)
  if (decoded.type !== 'image/png' || PNG_MAGIC.some((b, i) => decoded.bytes[i] !== b))
    return json({ ok: false, error: 'a capture is a PNG' }, 415)
  const sha = sha256Of(decoded.bytes)
  if (body.sha !== undefined && String(body.sha).toLowerCase() !== sha)
    return json({ ok: false, error: 'sha does not match the bytes sent', sha }, 422)
  const m = (body.meta && typeof body.meta === 'object' ? body.meta : {}) as Record<string, unknown>
  const w = decoded.bytes.readUInt32BE(16), h = decoded.bytes.readUInt32BE(20)
  if (m.width !== undefined && (Number(m.width) !== w || Number(m.height) !== h))
    return json({ ok: false, error: `meta size ${m.width}x${m.height} does not match the PNG ${w}x${h}` }, 422)
  if (m.pngSHA256 !== undefined && String(m.pngSHA256).toLowerCase() !== sha)
    return json({ ok: false, error: 'meta.pngSHA256 does not match the bytes sent', sha }, 422)
  const tag = (v: unknown) => String(v ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 24)
  const meta = { cameraId: tag(m.cameraId) || null, mode: tag(m.mode) || null, width: w, height: h, pngSHA256: sha,
    sourceRevision: tag(m.sourceRevision) || null, camera: m.camera && JSON.stringify(m.camera).length < 2000 ? m.camera : null }
  const stored = await storePicture({ data: body.data, type: 'image/png', round: `worldsmith-${env}`, maker: `worldsmith:${env}:${meta.cameraId ?? 'cam'}:${meta.mode ?? 'mode'}` })
  if (stored.error || !stored.picture) return json({ ok: false, error: stored.error ?? 'the picture was not stored' }, 502)
  const { url, size, type } = stored.picture
  return json({ ok: true, sha: stored.picture.sha, url, size, type, env, meta })
}
