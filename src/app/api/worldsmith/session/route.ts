/**
 * @route GET /api/worldsmith/session?env=<environment id>
 * @entity SYSTEM
 * @description The live session context for a /live environment: state (visitor, signed-in-no-character, character,
 *   admin), render-safe identity, a minimal character descriptor and server-derived grants for that environment. Reads the
 *   session cookie only; the admin state comes from the player's roles on the server, never from the URL or the client.
 *   Independent of composition.json. No credentials, email or playbook answers in the payload.
 * @permissions public (answers the visitor state when not signed in)
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { sessionContext } from '@/lib/live/session-context'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const env = req.nextUrl.searchParams.get('env') ?? ''
  const ctx = sessionContext(await getCurrentPlayer(), env)
  return NextResponse.json(ctx, { status: ctx.ok ? 200 : 400, headers: { 'Cache-Control': 'no-store' } })
}
