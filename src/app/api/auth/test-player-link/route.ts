/**
 * @route GET /api/auth/test-player-link
 * @entity PLAYER
 * @description A one-use link that signs a browser in as a test player the owner spawned with test_player
 *   (src/lib/live/test-players.ts). GET shows one button and never spends the link, so a preview or prefetch cannot
 *   use it; pressing the button (POST) spends it, signs the browser in as that test player and lands it where the
 *   owner said, the signed-in Commons by default. It signs in only as a recorded test player, never as a real person.
 * @permissions public (the token is the permission)
 * @energyCost 0
 * @dimensions WHO:playerId, WHAT:PLAYER, WHERE:auth, ENERGY:N/A
 * @relationships PLAYER (a test player is signed in), SYSTEM (board store, collection test-players)
 * @example /api/auth/test-player-link?p=<player id>&t=<token>
 * @agentDiscoverable false
 */
import { NextResponse, type NextRequest } from 'next/server'
import { publicOrigin } from '@/lib/mcp-oauth'
import { playerSessionCookie } from '@/lib/player-session'
import { checkSignInLink, LINK_SESSION_SECONDS, useSignInLink } from '@/lib/live/test-players'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(status: number, title: string, body: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0b0d;color:#eee;margin:0;padding:24px;`
    + `display:grid;place-items:center;min-height:100vh}main{max-width:30rem}h1{font-size:1.3rem}`
    + `button{font:inherit;padding:.6em 1.2em;border-radius:6px;border:1px solid #888;background:#eee;color:#111;cursor:pointer}</style></head>`
    + `<body><main>${body}</main></body></html>`
  // strict-origin keeps the token out of any Referer while the form still posts with a real Origin (see the steward claim).
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin' } })
}

const WHY: Record<string, string> = {
  unknown: 'This link does not open a test player. Check that you copied the whole link.',
  used: 'This link has already been used. Ask for a new one.',
  expired: 'This link has expired. Ask for a new one.',
}
const refused = (why: string) => page(410, 'Link not open', `<h1>This link is not open</h1><p>${esc(WHY[why] ?? WHY.unknown)}</p>`)

export async function GET(req: NextRequest) {
  const player = req.nextUrl.searchParams.get('p') ?? ''
  const token = req.nextUrl.searchParams.get('t') ?? ''
  const open = await checkSignInLink(player, token)
  if (!open.ok) return refused(open.why)
  return page(200, 'Play as a test player', `<h1>Play as ${esc(open.name)}</h1><p>This signs this browser in as the test player `
    + `<strong>${esc(open.name)}</strong> and takes you to <code>${esc(open.landing)}</code>. The link works once.</p>`
    + `<form method="post"><input type="hidden" name="p" value="${esc(player)}"><input type="hidden" name="t" value="${esc(token)}">`
    + `<button>Sign in as ${esc(open.name)}</button></form>`)
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (origin && origin !== publicOrigin() && origin !== req.nextUrl.origin) return page(403, 'Refused', '<h1>This form came from another site</h1>')
  const form = await req.formData()
  const player = String(form.get('p') ?? '')
  const token = String(form.get('t') ?? '')
  const r = await useSignInLink(player, token)
  if (!r.ok) return refused(r.why)
  const res = NextResponse.redirect(new URL(r.landing, publicOrigin()), 303)
  res.cookies.set(playerSessionCookie(player, LINK_SESSION_SECONDS))
  return res
}
