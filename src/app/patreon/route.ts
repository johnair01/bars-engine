/**
 * @route GET /patreon
 * @entity SYSTEM
 * @description The one link a Patreon post carries. It opens the Patreon demo walk (door, village, Chapter 1) with
 *   no sign-in. The walk itself is the live game `patreon-demo`, which saves its own progress under a return code.
 * @permissions public
 * @example GET /patreon
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export const PATREON_DEMO_PATH = '/live/patreon-demo/index.html'

export function GET(req: NextRequest) {
  return NextResponse.redirect(new URL(PATREON_DEMO_PATH, req.url), 307)
}
