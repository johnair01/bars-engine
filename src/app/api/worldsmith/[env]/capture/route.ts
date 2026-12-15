/**
 * @route POST /api/worldsmith/[env]/capture
 * @entity SYSTEM
 * @description Capture 1/4 (ticket cmxnugq0402kjkv9nw7kgmlhk, part of cmxnmwlua00nhkv9nhnpvc8re). A sandboxed /live
 *   Worldsmith page posts one PNG of its live session; the server checks size, type and sha256 and stores it through the
 *   existing Council picture store (src/lib/board/picture-store.ts, the store put_picture writes), so the same bytes
 *   always give the same stored sha and read_picture returns them. Auth is the worldsmith submit key
 *   (`Authorization: Bearer ws1.…`); no Council or MCP token reaches the page.
 * @permissions worldsmith submit key
 * @example POST /api/worldsmith/steven-architecture-workshop-003/capture {"data":"data:image/png;base64,…","sha":"<sha256 hex>"}
 */
import { NextRequest, NextResponse } from 'next/server'
import { envError } from '@/lib/live/worldsmith'
import { verifyWorldsmithKey } from '@/lib/worldsmith/token'
import { decodePictureData, sha256Of, storePicture } from '@/lib/board/picture-store'

export const dynamic = 'force-dynamic'
// A /live page runs in an opaque origin, so its requests are cross-origin; the key, not the origin, is the credential.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS })
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }) }

export async function POST(req: NextRequest, { params }: { params: Promise<{ env: string }> }) {
  const { env } = await params
  const by = verifyWorldsmithKey((req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim())
  if (!by) return json({ ok: false, error: 'A worldsmith submit key is needed. Open /worldsmith/key while signed in as an admin.' }, 401)
  if (envError(env)) return json({ ok: false, error: envError(env) }, 400)
  const body = (await req.json().catch(() => null)) as { data?: unknown; sha?: unknown } | null
  if (!body || typeof body.data !== 'string') return json({ ok: false, error: 'data is required: the PNG as a data:image/png URI' }, 400)
  const decoded = decodePictureData(body.data, 'image/png')
  if ('error' in decoded) return json({ ok: false, error: decoded.error }, decoded.error.includes('bytes') ? 413 : 400)
  if (decoded.type !== 'image/png' || PNG_MAGIC.some((b, i) => decoded.bytes[i] !== b))
    return json({ ok: false, error: 'a capture is a PNG' }, 415)
  const sha = sha256Of(decoded.bytes)
  if (body.sha !== undefined && String(body.sha).toLowerCase() !== sha)
    return json({ ok: false, error: 'sha does not match the bytes sent', sha }, 422)
  const stored = await storePicture({ data: body.data, type: 'image/png', round: `worldsmith-${env}`, maker: `worldsmith:${env}` })
  if (stored.error || !stored.picture) return json({ ok: false, error: stored.error ?? 'the picture was not stored' }, 502)
  const { url, size, type } = stored.picture
  return json({ ok: true, sha: stored.picture.sha, url, size, type, env })
}
