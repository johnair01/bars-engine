/**
 * @route PUT /api/live/upload
 * @entity SYSTEM
 * @description Parks one file's bytes for put_live_files or put_kit_files to publish. The caller holds a slip from the
 *   MCP tool open_upload, good for fifteen minutes and for one exact sha256 and size (src/lib/live/upload-slip.ts).
 *   Nothing is served or listed until a put tool publishes it.
 * @permissions an upload slip in the x-upload-slip header
 * @example curl -T body.glb -H "x-upload-slip: <slip>" https://bars-engine.vercel.app/api/live/upload
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { readSlip, SLIP_HEADER, stage } from '@/lib/live/upload-slip'

export const dynamic = 'force-dynamic'

const no = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

export async function PUT(req: NextRequest) {
  let slip
  try { slip = readSlip(req.headers.get(SLIP_HEADER)) } catch (e) { return no(e instanceof Error ? e.message : String(e), 503) }
  if (!slip) return no('This upload slip is not valid or has run out. open_upload gives a new one.', 401)
  const said = Number(req.headers.get('content-length') ?? slip.size)
  if (said !== slip.size) return no(`the slip is for ${slip.size} bytes and ${said} were announced`, 400)
  const why = await stage(slip, new Uint8Array(await req.arrayBuffer())).catch((e) => (e instanceof Error ? e.message : String(e)))
  return why ? no(why, 400) : NextResponse.json({ ok: true, sha: slip.sha, size: slip.size }, { headers: { 'Cache-Control': 'no-store' } })
}
