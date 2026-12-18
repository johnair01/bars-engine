/**
 * Authorize endpoint of the MCP sign-in. GET checks the request, sends a signed-out visitor to /login (which returns
 * here), and shows one consent page to the signed-in person. POST carries their answer: the consent form holds a
 * signed copy of the request bound to that person, so only the page they were shown can approve it.
 *
 * An admin picks the grant: read and write (scope `council`) or read-only (`council:read`); a request for read-only
 * alone is offered read-only only. A player who is not an admin is offered `player` and nothing else (NPG-3, Wendell
 * 2026-12-18): a request that asks only for council or council:read is refused with invalid_scope, and one that names
 * `player` among other scopes is given `player`.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import {
  createCode, grantsOffered, oauthConfigured, pkceChallengeValid, publicOrigin, readRequest, resolveClient, resourceUrl,
  playerGrantFor, SCOPE, SCOPE_PLAYER, SCOPE_READ, signRequest, type AuthRequest,
} from '@/lib/mcp-oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(status: number, title: string, body: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0b0d;color:#eee;margin:0;padding:24px;`
    + `display:grid;place-items:center;min-height:100vh}main{max-width:30rem}h1{font-size:1.3rem}code{background:#222;padding:0 .3em;border-radius:3px}`
    + `button{font:inherit;padding:.6em 1.2em;border-radius:6px;border:1px solid #888;background:#eee;color:#111;margin-right:.6em;cursor:pointer}`
    + `button.no{background:none;color:#eee}</style></head><body><main>${body}</main></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } })
}

type Player = NonNullable<Awaited<ReturnType<typeof getCurrentPlayer>>>
const isAdmin = (p: Player) => p.roles?.some((r) => r.role.key === 'admin') ?? false

function bounce(redirectUri: string, params: Record<string, string | undefined>): NextResponse {
  const target = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v) target.searchParams.set(k, v)
  return NextResponse.redirect(target, 302)
}

export async function GET(req: NextRequest) {
  if (!oauthConfigured()) return page(503, 'Sign-in off', '<h1>Sign-in is not configured</h1>')
  const q = req.nextUrl.searchParams
  const client = await resolveClient(q.get('client_id') ?? '')
  const redirectUri = q.get('redirect_uri') ?? ''
  // Until the client and its redirect URI check out, nothing redirects: an unverified address gets no error.
  if (!client) return page(400, 'Unknown client', '<h1>This client is not known</h1><p>Its client_id did not resolve.</p>')
  if (!client.redirectUris.includes(redirectUri)) return page(400, 'Wrong redirect', '<h1>The redirect address is not one this client registered</h1>')
  const state = q.get('state') ?? undefined
  if (q.get('response_type') !== 'code') return bounce(redirectUri, { error: 'unsupported_response_type', state })
  const challenge = q.get('code_challenge') ?? ''
  if (q.get('code_challenge_method') !== 'S256' || !pkceChallengeValid(challenge))
    return bounce(redirectUri, { error: 'invalid_request', error_description: 'PKCE with S256 is required', state })
  const resource = q.get('resource') ?? undefined
  if (resource && resource.replace(/\/+$/, '') !== resourceUrl()) return bounce(redirectUri, { error: 'invalid_target', state })

  const player = await getCurrentPlayer()
  if (!player) {
    const login = new URL('/login', publicOrigin())
    login.searchParams.set('returnTo', `${req.nextUrl.pathname}${req.nextUrl.search}`)
    return NextResponse.redirect(login, 302)
  }
  if (!isAdmin(player)) {
    if (!playerGrantFor(q.get('scope')))
      return bounce(redirectUri, { error: 'invalid_scope', error_description: `a player who is not an admin may connect with scope ${SCOPE_PLAYER} only`, state })
    const request: AuthRequest = { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, resource, offered: 'player' }
    return page(200, 'Connect to the Council Board',
      `<h1>Let <code>${esc(client.name)}</code> play as you?</h1>`
      + `<p>It will connect as <code>${esc(player.name)}</code> and return to <code>${esc(new URL(redirectUri).host)}</code>. `
      + `It can make BARs in your own account and log your moves. Reading the whole board opens after orientation.</p>`
      + `<form method="post" action="/api/mcp/oauth/authorize"><input type="hidden" name="request" value="${esc(signRequest(request, player.id))}">`
      + `<button name="decision" value="approve_player">Connect as a player</button><button class="no" name="decision" value="deny">Cancel</button></form>`)
  }

  // A client that asks for council:read alone is offered the read-only grant and no other.
  const offered = grantsOffered(q.get('scope'))
  const request: AuthRequest = { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, resource, offered }
  const who = `<code>${esc(player.name)}</code>. It returns to <code>${esc(new URL(redirectUri).host)}</code>.`
  const buttons = offered === 'read'
    ? `<button name="decision" value="approve_read">Connect read-only</button>`
    : `<button name="decision" value="approve">Connect (read and write)</button><button name="decision" value="approve_read">Connect read-only</button>`
  return page(200, 'Connect to the Council Board',
    `<h1>Let <code>${esc(client.name)}</code> use the Council Board?</h1>`
    + (offered === 'read'
      ? `<p>It will only read board rows, pictures, tickets, pipeline status and live game files as ${who} It cannot post, answer, steer, close or change anything.</p>`
      : `<p>With read and write it will read and write board rows, pictures, tickets and live game files as ${who} Read-only lets it read and nothing else.</p>`)
    + `<form method="post" action="/api/mcp/oauth/authorize"><input type="hidden" name="request" value="${esc(signRequest(request, player.id))}">`
    + `${buttons}<button class="no" name="decision" value="deny">Cancel</button></form>`)
}

export async function POST(req: NextRequest) {
  if (!oauthConfigured()) return page(503, 'Sign-in off', '<h1>Sign-in is not configured</h1>')
  const origin = req.headers.get('origin')
  if (origin && origin !== publicOrigin() && origin !== req.nextUrl.origin) return page(403, 'Refused', '<h1>This form came from another site</h1>')
  const player = await getCurrentPlayer()
  if (!player) return page(403, 'Signed out', '<h1>Sign in first</h1>')
  const form = await req.formData()
  const request = readRequest(String(form.get('request') ?? ''), player.id)
  if (!request) return page(400, 'Expired', '<h1>This page expired</h1><p>Start the connection again from Claude.</p>')
  const decision = form.get('decision')
  // A player who is not an admin gets `player` from a page that offered it, and nothing else, whatever the form says.
  if (!isAdmin(player)) {
    if (decision === 'approve_player' && request.offered === 'player')
      return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE_PLAYER), state: request.state })
    return bounce(request.redirectUri, { error: 'access_denied', state: request.state })
  }
  // An admin keeps today's choices; a player page is never approved as more than it offered.
  if (request.offered === 'player') {
    if (decision === 'approve_player')
      return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE_PLAYER), state: request.state })
    return bounce(request.redirectUri, { error: 'access_denied', state: request.state })
  }
  // The read-only grant is always allowed; the full grant only when the page that was drawn offered it.
  if (decision === 'approve_read')
    return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE_READ), state: request.state })
  if (decision === 'approve' && request.offered !== 'read')
    return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE), state: request.state })
  return bounce(request.redirectUri, { error: 'access_denied', state: request.state })
}
