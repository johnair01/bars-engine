/**
 * @route POST /api/worldsmith/tickets
 * @entity SYSTEM
 * @description Files an architectural derivative proposal from the Workshop 004 page as a held Council ticket and answers
 *   the real ticket id. Auth is a worldsmith submit key (`Authorization: Bearer ws1.…`), minted at /worldsmith/key by a
 *   signed-in admin or board owner and carried to the page in a URL fragment; no Council or MCP token ever reaches a
 *   browser. A retry with the same submissionId and the same proposal answers the same ticket (created: false); the same
 *   submissionId with a different proposal answers 409.
 * @permissions worldsmith submit key
 * @example POST /api/worldsmith/tickets {"submissionId":"a1b2c3d4e5f6g7h8","parent":{...},"dimensions":{...},"references":[...]}
 *
 * @route GET /api/worldsmith/tickets?submissionId=<id> | ?id=<ticket id>
 * @description The receipt for a proposal ticket this route made: id, state, lane, and the stored proposal, for the phone
 *   receiver. Only tickets filed through this route are readable.
 * @permissions worldsmith submit key
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { pushTicket } from '@/lib/work/queue'
import { verifyWorldsmithKey } from '@/lib/worldsmith/token'
import { checkProposal, sourceKeyOf, SOURCE_PREFIX, ticketFor } from '@/lib/worldsmith/proposal'

export const dynamic = 'force-dynamic'
// A /live page runs in an opaque origin, so its requests are cross-origin; the key, not the origin, is the credential.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS })

const who = (req: NextRequest) => verifyWorldsmithKey((req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim())

export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }) }

const receipt = (t: { id: string; state: string; lane: string; title: string; createdAt?: Date; basis: unknown }, created: boolean | null) => {
  const w = ((t.basis ?? {}) as { worldsmith?: { digest?: string; proposal?: unknown; submittedBy?: string } }).worldsmith
  return { ticketId: t.id, state: t.state, lane: t.lane, title: t.title, created, digest: w?.digest ?? null, submittedBy: w?.submittedBy ?? null,
    filedAt: t.createdAt?.toISOString?.() ?? null, proposal: w?.proposal ?? null }
}

export async function POST(req: NextRequest) {
  const by = who(req)
  if (!by) return json({ error: 'A worldsmith submit key is needed. Open /worldsmith/key while signed in as an admin.' }, 401)
  const checked = checkProposal(await req.json().catch(() => null))
  if (!checked.ok) return json({ error: checked.error }, 400)
  const sourceKey = sourceKeyOf(checked.proposal.submissionId)
  const prior = await db.workTicket.findUnique({ where: { sourceKey } })
  if (prior) {
    const d = ((prior.basis ?? {}) as { worldsmith?: { digest?: string } }).worldsmith?.digest
    if (d !== checked.digest) return json({ error: 'That submissionId already filed a different proposal. Start a new proposal to file another.', ticketId: prior.id }, 409)
    return json(receipt(prior, false), 200)
  }
  const t = ticketFor(checked.proposal, checked.digest, by)
  // Held: a proposal is an author's ask, not yet a go. The tick does not spend on it until the board owner releases it.
  const r = await pushTicket(db, { sourceKey, title: t.title, brief: t.brief, basis: t.basis as never, lanes: ['claude'], explicitLanes: true, state: 'held' })
  return json(receipt(r.ticket, r.created), r.created ? 201 : 200)
}

export async function GET(req: NextRequest) {
  if (!who(req)) return json({ error: 'A worldsmith submit key is needed.' }, 401)
  const id = req.nextUrl.searchParams.get('id') ?? '', sub = req.nextUrl.searchParams.get('submissionId') ?? ''
  if (!id && !sub) return json({ error: 'Name id or submissionId.' }, 400)
  const t = await db.workTicket.findFirst({ where: id ? { id, sourceKey: { startsWith: SOURCE_PREFIX } } : { sourceKey: sourceKeyOf(sub) } })
  if (!t) return json({ error: 'No proposal ticket by that id.' }, 404)
  return json(receipt(t, null))
}
