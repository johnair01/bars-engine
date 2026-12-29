/**
 * Authorize endpoint of the MCP sign-in. GET checks the request, sends a signed-out visitor to /login (which returns
 * here), and shows one consent page to a signed-in bars-engine owner, admin or invited Council member. POST carries
 * the answer: the consent form holds a signed copy of the request bound to that player, so only the page they were
 * shown can approve it. Admins and the owner choose read and write (`council`) or read-only (`council:read`); invited
 * members are always read-only, with the smaller member read list (an invite is an admin fast-track).
 *
 * A signed-in newcomer with no invite is offered `newcomer` and nothing else (NPG-3, Wendell 2026-12-18): it reaches
 * whoami, create_custom_bar on their own account and log_move, and reading the board waits for orientation. Such a
 * request that asks only for council or council:read is refused with invalid_scope; one that names `newcomer` among
 * other scopes is given `newcomer`.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { resolveCouncilAccess } from '@/lib/council/access'
import { roleSendsFeedback } from '@/lib/council/roles'
import {
  createCode, grantsOffered, oauthConfigured, pkceChallengeValid, publicOrigin, readRequest, resolveClient, resourceUrl,
  newcomerGrantFor, SCOPE, SCOPE_NEWCOMER, SCOPE_READ, signRequest, type AuthRequest,
} from '@/lib/mcp-oauth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(status: number, title: string, body: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0b0d;color:#eee;margin:0;padding:24px;`
    + `display:grid;place-items:center;min-height:100vh}main{max-width:30rem}h1{font-size:1.3rem}code{background:#222;padding:0 .3em;border-radius:3px}`
    + `button{font:inherit;padding:.6em 1.2em;border-radius:6px;border:1px solid #888;background:#eee;color:#111;margin-right:.6em;cursor:pointer}`
    + `button.no{background:none;color:#eee}a{color:#c4b5fd}</style></head><body><main>${body}</main></body></html>`
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } })
}

function bounce(redirectUri: string, params: Record<string, string | undefined>): NextResponse {
  const target = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v) target.searchParams.set(k, v)
  target.searchParams.set('iss', publicOrigin())
  return NextResponse.redirect(target, 302)
}

function noAccess(playerName: string): Response {
  return page(403, 'Invitation required',
    `<h1>This account is not invited to the Council Board yet</h1><p>Signed in as <code>${esc(playerName)}</code>. `
    + `Ask the owner or a steward for an invite, then sign in with the invited email at <a href="/connect/council">/connect/council</a>.</p>`)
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
  const access = await resolveCouncilAccess(player.id)
  if (!access) {
    // No invite: a newcomer is offered the newcomer grant alone.
    if (!newcomerGrantFor(q.get('scope')))
      return bounce(redirectUri, { error: 'invalid_scope', error_description: `someone without a Council invite may connect with scope ${SCOPE_NEWCOMER} only`, state })
    const request: AuthRequest = { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, resource, offered: 'newcomer' }
    return page(200, 'Connect to the Council Board',
      `<h1>Let <code>${esc(client.name)}</code> play as you?</h1>`
      + `<p>It will connect as <code>${esc(player.name)}</code> and return to <code>${esc(new URL(redirectUri).host)}</code>. `
      + `It can make BARs in your own account and log your moves. Reading the whole board opens after orientation.</p>`
      + `<form method="post" action="/api/mcp/oauth/authorize"><input type="hidden" name="request" value="${esc(signRequest(request, player.id))}">`
      + `<button name="decision" value="approve_newcomer">Connect as a newcomer</button><button class="no" name="decision" value="deny">Cancel</button></form>`)
  }

  // Invited members always get read-only. Admins and the owner choose; a request for council:read alone is read-only only.
  const mightWrite = access.kind !== 'member'
  const offered = mightWrite ? grantsOffered(q.get('scope')) : 'read'
  const request: AuthRequest = { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, resource, offered }
  const who = `<code>${esc(player.name)}</code>. It returns to <code>${esc(new URL(redirectUri).host)}</code>.`
  const buttons = offered === 'read'
    ? `<button name="decision" value="approve_read">Connect read-only</button>`
    : `<button name="decision" value="approve">Connect (read and write)</button><button name="decision" value="approve_read">Connect read-only</button>`
  const memberNote = access.kind === 'member' ? ` Your Council role is <code>${esc(access.role)}</code>.` : ''
  return page(200, 'Connect to the Council Board',
    `<h1>Let <code>${esc(client.name)}</code> use the Council Board?</h1>`
    + (offered === 'read'
      ? `<p>It will ${access.kind === 'member' && roleSendsFeedback(access.role) ? 'read' : 'only read'} ${access.kind === 'member' ? 'the board rows, pictures and tickets of your own campaigns, and books,' : 'board rows, pictures, tickets, pipeline status and books'} as ${who}${memberNote} ${access.kind === 'member' && roleSendsFeedback(access.role) ? 'It can also send a feedback note on the game, which waits for the owner to read. It cannot answer, steer, close or change anything.' : 'It cannot post, answer, steer, close or change anything.'}</p>`
      : `<p>With read and write it will read and write board rows, pictures, tickets and live game files as ${who} Read-only lets it read and nothing else.</p>`)
    + `<form method="post" action="/api/mcp/oauth/authorize"><input type="hidden" name="request" value="${esc(signRequest(request, player.id))}">`
    + `${buttons}<button class="no" name="decision" value="deny">Cancel</button></form>`)
}

export async function POST(req: NextRequest) {
  if (!oauthConfigured()) return page(503, 'Sign-in off', '<h1>Sign-in is not configured</h1>')
  const origin = req.headers.get('origin')
  if (origin && origin !== publicOrigin() && origin !== req.nextUrl.origin) return page(403, 'Refused', '<h1>This form came from another site</h1>')
  const player = await getCurrentPlayer()
  if (!player) return page(403, 'Sign-in required', '<h1>Sign in first</h1>')
  const access = await resolveCouncilAccess(player.id)
  const form = await req.formData()
  const request = readRequest(String(form.get('request') ?? ''), player.id)
  if (!request) return page(400, 'Expired', '<h1>This page expired</h1><p>Start the connection again from your MCP client.</p>')
  const decision = form.get('decision')
  // A newcomer page is approved as `newcomer` and never as more, whoever posts it.
  if (request.offered === 'newcomer') {
    if (decision === 'approve_newcomer')
      return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE_NEWCOMER), state: request.state })
    return bounce(request.redirectUri, { error: 'access_denied', state: request.state })
  }
  if (!access) return noAccess(player.name)
  // The read-only grant is always allowed; the full grant only when the page that was drawn offered it and the player may write.
  if (decision === 'approve_read')
    return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE_READ), state: request.state })
  if (decision === 'approve' && request.offered !== 'read' && access.kind !== 'member')
    return bounce(request.redirectUri, { code: createCode(request, player.id, SCOPE), state: request.state })
  return bounce(request.redirectUri, { error: 'access_denied', state: request.state })
}
