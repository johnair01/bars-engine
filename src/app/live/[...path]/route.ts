/**
 * @route GET /live/:game/:file
 * @entity SYSTEM
 * @description A live game file, as the MCP tool put_live_file last set it (src/lib/live/store.ts). `/live/<game>` redirects to
 *   its index.html. Every answer is sandboxed: the page runs in an opaque origin, so a script
 *   an agent published cannot read a player's cookies or call bars-engine's signed-in routes.
 * @permissions public
 * @example GET /live/lantern-walk/index.html
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { liveHeaders, readLiveBlob, readLiveFile, readLiveRevision, withShim } from '@/lib/live/store'
import { feedbackEnabled, withFeedback } from '@/lib/live/feedback'
import { registryPins } from '@/lib/live/asset-foundry'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const parts = (await params).path ?? []
  if (parts.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (parts.length === 1) {
    // /live/<game> opens the game's index.html. A redirect, so the index's relative links resolve inside its folder
    // (Next strips a trailing slash, so /live/<game>/ cannot be served as the folder itself).
    return NextResponse.redirect(new URL(`/live/${parts[0]}/index.html`, req.url), 307)
  }
  const path = parts.join('/')
  // ?v=<sha256> pins one revision: the current one, any the path's history holds, or one the Universal Asset Foundry
  // registry pins to this path (src/lib/live/asset-foundry.ts). A pinned answer never changes, so it caches for a year.
  const v = req.nextUrl.searchParams.get('v')
  if (v !== null) {
    if (!/^[0-9a-f]{64}$/.test(v)) return new NextResponse('v must be a sha256', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    const pinned = (await readLiveRevision(path, v).catch(() => null)) ?? ((await registryPins(path, v)) ? await readLiveBlob(path, v).catch(() => null) : null)
    if (!pinned) return new NextResponse(`${path} holds no revision ${v.slice(0, 12)}`, { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
    const headers = { ...liveHeaders(pinned.entry.type, v), 'Cache-Control': 'public, max-age=31536000, immutable' }
    if (pinned.entry.type.startsWith('text/html')) return new NextResponse(withFeedback(withShim(await new Response(pinned.body).text()), feedbackEnabled()), { status: 200, headers })
    return new NextResponse(pinned.body, { status: 200, headers })
  }
  const got = await readLiveFile(path).catch(() => null)
  if (!got) return new NextResponse('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  if (req.headers.get('if-none-match') === `"${got.entry.sha}"`) {
    await got.body.cancel().catch(() => undefined)
    return new NextResponse(null, { status: 304, headers: liveHeaders(got.entry.type, got.entry.sha) })
  }
  if (got.entry.type.startsWith('text/html')) {
    const html = withFeedback(withShim(await new Response(got.body).text()), feedbackEnabled())
    return new NextResponse(html, { status: 200, headers: liveHeaders(got.entry.type, got.entry.sha) })
  }
  return new NextResponse(got.body, { status: 200, headers: liveHeaders(got.entry.type, got.entry.sha) })
}
