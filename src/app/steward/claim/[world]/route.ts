/**
 * @route GET /steward/claim/[world]
 * @entity PLAYER
 * @description A world's claim link (Wendell, 2026-12-29: "She signs with a link I give her that makes her the owner
 *   of the world"). A signed-out visitor is sent to sign up or sign in and comes back here; a signed-in one sees one
 *   button. Pressing it (POST) makes them the world's owner or steward as the link specifies, spends the link, and lands
 *   them in the world. GET never
 *   claims, so a link preview or prefetch cannot spend it. src/lib/live/world-stewards.ts holds the rules.
 *   A spent link opens the world again for the player who spent it, with a save key for their account.
 *   An owner link to a world with a gift.json opens on the giver's own page instead (src/lib/live/gift-page.ts).
 * @permissions public (the token is the permission; a signed-in player claims)
 * @energyCost 0
 * @dimensions WHO:playerId, WHAT:PLAYER, WHERE:live world, ENERGY:N/A
 * @relationships PLAYER (becomes a world steward), SYSTEM (board store, collection world-stewards)
 * @example /steward/claim/pragya-seed-001?t=<token>
 * @agentDiscoverable false
 */
import { NextResponse, type NextRequest } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { publicOrigin } from '@/lib/mcp-oauth'
import { checkInvite, claimInvite, takenBy } from '@/lib/live/world-stewards'
import { KEEP_FRAGMENT, giftOf, giftPage, returnScript } from '@/lib/live/gift-page'
import { withSaveKey } from '@/lib/live/world-progress'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(status: number, title: string, body: string): Response {
  return send(status, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="referrer" content="strict-origin"><title>${esc(title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0b0d;color:#eee;margin:0;padding:24px;`
    + `display:grid;place-items:center;min-height:100vh}main{max-width:30rem}h1{font-size:1.3rem}`
    + `button,.btn{font:inherit;display:inline-block;padding:.6em 1.2em;border-radius:6px;border:1px solid #888;background:#eee;color:#111;margin:.3em .6em .3em 0;cursor:pointer;text-decoration:none}`
    + `.btn.no{background:none;color:#eee}a{color:#c4b5fd}</style></head><body><main>${body}</main></body></html>`)
}

function send(status: number, html: string): Response {
  // strict-origin, never no-referrer: under no-referrer Chrome posts the claim form with `Origin: null`, which the
  // origin check below refuses, so nobody could take a world. strict-origin still keeps the token out of any Referer.
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin' } })
}

const WHY: Record<string, string> = {
  unknown: 'This link does not open this world. Check that you copied the whole link.',
  claimed: 'This link has already been used. If it was you, your world is waiting for you.',
  cancelled: 'The person who sent this link took it back. Ask them for a new one.',
  expired: 'This link has expired. Ask the person who sent it for a new one.',
}
const refused = (why: string) => page(410, 'Link not open', `<h1>This link is not open</h1><p>${esc(WHY[why] ?? WHY.unknown)}</p>`)

type Ctx = { params: Promise<{ world: string }> }

export async function GET(req: NextRequest, ctx: Ctx) {
  const { world } = await ctx.params
  const token = req.nextUrl.searchParams.get('t') ?? ''
  const open = await checkInvite(world, token)
  const player = await getCurrentPlayer()
  const here = `/steward/claim/${encodeURIComponent(world)}?t=${encodeURIComponent(token)}`
  if (!open.ok) {
    // A spent link stays the way back in for the player who spent it, with the place they left saved to their account.
    const taken = open.why === 'claimed' ? await takenBy(world, token) : null
    if (taken && !player) return page(200, 'Your world is here', `<h1>Your world is here</h1><p>Sign in and it opens where you stopped.</p>`
      + `<p><a class="btn" href="/login?returnTo=${encodeURIComponent(here)}">Sign in</a></p><script>${KEEP_FRAGMENT}</script>`)
    if (taken && player?.id === taken.player) {
      const to = withSaveKey(`/live/${taken.landing}`, player.id, world)
      return page(200, 'Opening your world', `<h1>Opening your world</h1><p><a href="${esc(to)}">Walk in</a></p>${returnScript(to)}`)
    }
    return refused(open.why)
  }
  const gift = open.invite.role === 'owner' ? await giftOf(world) : null
  if (gift) {
    // Signing in comes back to the step where the world is taken, so nobody sits through the opening twice.
    const back = encodeURIComponent(`${here}&at=take`)
    return send(200, giftPage(gift, {
      action: here, token, signedInAs: player?.name ?? null, atTake: req.nextUrl.searchParams.get('at') === 'take',
      signup: `/signup?returnTo=${back}`, login: `/login?returnTo=${back}`, setup: `/live/${open.invite.landing}?steward=1`,
    }))
  }
  if (!player) {
    const back = encodeURIComponent(here)
    return page(200, 'A world for you', `<h1>${open.invite.role === 'owner' ? 'Someone is giving you a world' : 'You are invited to steward a world'}</h1><p>Make an account, or sign in, and you come straight back here to take it.</p>`
      + `<p><a class="btn" href="/signup?returnTo=${back}">Make an account</a><a class="btn no" href="/login?returnTo=${back}">I already have one</a></p>`)
  }
  return page(200, 'A world for you', `<h1>${open.invite.role === 'owner' ? 'This world is yours' : 'You can steward this world'}</h1><p>You are signed in as <strong>${esc(player.name)}</strong>. `
    + `Once you take it, you can plant and tend anything in it, in the game and from your own Claude Code.</p>`
    + `<form method="post" action="${esc(here)}"><input type="hidden" name="t" value="${esc(token)}"><button>${open.invite.role === 'owner' ? 'Take my world' : 'Join this world'}</button></form>`)
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { world } = await ctx.params
  const origin = req.headers.get('origin')
  if (origin && origin !== publicOrigin() && origin !== req.nextUrl.origin) return page(403, 'Refused', '<h1>This form came from another site</h1>')
  const player = await getCurrentPlayer()
  if (!player) return page(403, 'Sign in first', '<h1>Sign in first</h1><p>Open the link again and sign in.</p>')
  const form = await req.formData()
  const token = String(form.get('t') ?? '')
  const r = await claimInvite(world, token, player.id)
  const asJson = req.headers.get('accept') === 'application/json'
  if (!r.ok) return asJson ? NextResponse.json({ why: r.why }, { status: 410 }) : refused(r.why)
  // A gift walks into the world itself. Its Claude Code setup stays one link away on the gift's last card.
  if (asJson) return NextResponse.json({ landing: withSaveKey(`/live/${r.landing}`, player.id, world) }, { headers: { 'Cache-Control': 'no-store' } })
  return NextResponse.redirect(new URL(withSaveKey(`/live/${r.landing}?steward=1`, player.id, world), publicOrigin()), 303)
}
