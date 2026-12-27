/**
 * @route /api/board/foundry-authority/consume
 * @entity SYSTEM
 * @description Trusted Authority 001B: an authenticated OAuth receiver consumes one assignment and reads the artifact it names.
 *   POST {assignmentId, manifest, name}  -> artifact bytes (one use)
 *   Receiver identity comes from the verified OAuth access token only; no principal, claim or tenant is read from the body.
 * @permissions an OAuth access token with scope `council`. COUNCIL_MENU_TOKEN, council:read and no token are refused.
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { oauthConfigured, SCOPE, verifyAccessToken } from '@/lib/mcp-oauth'
import { givenToken } from '@/lib/council/token'
import { AuthorityTransactionError, consumeAndRetrieve } from '@/lib/board/foundry-authority-transaction'
import { EntitlementError } from '@/lib/board/foundry-artifact-authority'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(req: NextRequest) {
  const given = givenToken(req)
  // The shared council token does not verify as an access token, so it falls out here: fail closed.
  const who = given && oauthConfigured() ? verifyAccessToken(given) : null
  if (!who || who.scope !== SCOPE) {
    return NextResponse.json({ error: 'Present an OAuth access token with the council scope.' }, { status: 401, headers })
  }
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Send JSON.' }, { status: 400, headers }) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Send JSON.' }, { status: 400, headers })
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  try {
    const out = await consumeAndRetrieve({
      assignmentId: s(body.assignmentId), manifestId: s(body.manifest), name: s(body.name),
      claims: { via: 'oauth', ...who },
    })
    return new NextResponse(new Uint8Array(out.bytes), {
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
        'X-Artifact-Sha256': out.row.sha, 'X-Consumption-Id': out.consumptionId },
    })
  } catch (cause) {
    if (cause instanceof AuthorityTransactionError || cause instanceof EntitlementError) {
      return NextResponse.json({ error: cause.message, authority: cause.status }, { status: cause.status === 'denied' ? 403 : 503, headers })
    }
    console.error('Foundry authority consume failed', cause)
    return NextResponse.json({ error: 'The assignment could not be consumed.' }, { status: 503, headers })
  }
}
