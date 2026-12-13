/**
 * @route /api/board/foundry-authority/issue
 * @entity SYSTEM
 * @description Trusted Authority 001B: the board owner issues one bounded, one-use retrieve assignment to one OAuth receiver.
 *   POST {receiverPlayerId, receiverClientId, researchId, manifestSha, audience?, ttlSeconds?, confirmAssignment?}
 *   Without confirmAssignment this is a preview: it returns the derived receiver principal and issues nothing.
 *   With confirmAssignment equal to that principal (the owner has seen who receives it) one grant and assignment are signed and recorded.
 * @permissions the board owner's sign-in cookie ONLY. COUNCIL_MENU_TOKEN and OAuth bearers are refused.
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { AuthorityTransactionError, approveAndIssue, receiverPrincipal } from '@/lib/board/foundry-authority-transaction'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export async function POST(req: NextRequest) {
  if (!(await isBoardOwner())) {
    return NextResponse.json({ error: 'Sign in as the board owner. A shared token is not an approval.' }, { status: 401, headers })
  }
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Send JSON.' }, { status: 400, headers }) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Send JSON.' }, { status: 400, headers })
  // The assignment target is the owner's explicit choice; the action is fixed here, not taken from the body.
  const receiver = { via: 'oauth', scope: 'council', playerId: str(body.receiverPlayerId), clientId: str(body.receiverClientId) }
  const principal = receiverPrincipal(receiver)
  if (!principal) return NextResponse.json({ error: 'Name the receiver player and client.' }, { status: 400, headers })
  if (str(body.confirmAssignment) !== principal) {
    return NextResponse.json({ preview: true, issued: false, receiverPrincipal: principal, action: 'retrieve',
      note: 'Send confirmAssignment equal to receiverPrincipal to issue.' }, { headers })
  }
  try {
    const out = await approveAndIssue({
      receiver, action: 'retrieve', researchId: str(body.researchId), manifestSha: str(body.manifestSha) || null,
      audience: str(body.audience) || undefined,
      ttlSeconds: typeof body.ttlSeconds === 'number' ? body.ttlSeconds : undefined,
    }, { owner: async () => true })
    return NextResponse.json({ issued: true, assignment: out.assignment, grantFingerprint: out.grantFingerprint }, { headers })
  } catch (cause) {
    if (cause instanceof AuthorityTransactionError) {
      return NextResponse.json({ error: cause.message, authority: cause.status }, { status: cause.status === 'denied' ? 403 : 503, headers })
    }
    console.error('Foundry authority issue failed', cause)
    return NextResponse.json({ error: 'The assignment could not be issued.' }, { status: 503, headers })
  }
}
