/**
 * @route POST /api/patreon-demo/event
 * @entity SYSTEM
 * @description Counts one anonymous step of the Patreon demo walk (opened, body, named, planted, tended, chapter1, contribute).
 * A step counts once per guest: the row key is (hash of the guest's return code, step), so a reload or a second tap changes nothing.
 * The live page is sandboxed and its origin is "null", so any origin may post. Nothing personal is stored.
 * @permissions public; the 12-character code only keeps one guest from counting twice, it is stored hashed.
 * @relationships none
 * @example POST /api/patreon-demo/event { "guest": "k3m9x2p7qa4c", "step": "planted" }
 * @agentDiscoverable false
 *
 * Answers: 204 counted (or already counted) | 400 bad code or step | 503 table not open yet.
 */
import { db } from '@/lib/db'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { hashGuest, isStepKey } from '@/lib/patreon-demo/funnel'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function POST(request: Request) {
  const text = await request.text().catch(() => '')
  let body: { guest?: unknown; step?: unknown } | null = null
  if (text.length <= 512) {
    try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  const step = body?.step
  if (!GUEST_ID_RE.test(guest) || !isStepKey(step)) return Response.json({ error: 'bad code or step' }, { status: 400, headers: cors })
  try {
    await db.patreonDemoEvent.createMany({ data: [{ guestHash: hashGuest(guest), step }], skipDuplicates: true })
    return new Response(null, { status: 204, headers: cors })
  } catch {
    return Response.json({ error: 'The demo counts are not open on this deployment yet' }, { status: 503, headers: cors })
  }
}
