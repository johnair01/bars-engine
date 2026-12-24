import { NextResponse, type NextRequest } from 'next/server'
import { isPatreonDemoEntry, patreonDemoPaused, PATREON_RESTING_PATH } from '@/lib/patreon-demo/pause'
import { PLAYER_SESSION_COOKIE, rewriteSessionCookieHeader } from '@/lib/player-session'

/**
 * Signed sign-in sessions (src/lib/player-session.ts). Every request's `bars_player_id` cookie is checked here: a
 * signed, unexpired value reaches the app as the bare player id, which is what every reader of the cookie expects;
 * anything else is removed from the request and cleared in the browser, so the player is simply signed out.
 */
export function proxy(request: NextRequest) {
  // One switch: PATREON_DEMO_PAUSED shows the resting page at the Patreon link and the live demo walk.
  if (patreonDemoPaused() && isPatreonDemoEntry(request.nextUrl.pathname)) {
    return NextResponse.rewrite(new URL(PATREON_RESTING_PATH, request.url))
  }
  let rewritten: ReturnType<typeof rewriteSessionCookieHeader>
  try {
    rewritten = rewriteSessionCookieHeader(request.headers.get('cookie'))
  } catch {
    // Fail closed: drop every session cookie if the check itself fails.
    const header = (request.headers.get('cookie') ?? '')
      .split(';')
      .map((p) => p.trim())
      .filter((p) => p && !p.startsWith(`${PLAYER_SESSION_COOKIE}=`) && p !== PLAYER_SESSION_COOKIE)
      .join('; ')
    rewritten = { header, present: true, playerId: null }
  }
  if (!rewritten.present) return NextResponse.next()

  const headers = new Headers(request.headers)
  if (rewritten.header) headers.set('cookie', rewritten.header)
  else headers.delete('cookie')
  const response = NextResponse.next({ request: { headers } })
  if (!rewritten.playerId) response.cookies.delete(PLAYER_SESSION_COOKIE)
  return response
}

export const config = {
  // Everything except Next's own static files: pages, server actions and API routes all read the session.
  matcher: ['/((?!_next/static|_next/image).*)'],
}
