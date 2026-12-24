/**
 * @route POST /api/patreon-demo/sign
 * @entity SYSTEM
 * @description Signs a paid village tool for a guest's return code. PAID_TOOLS (src/lib/patreon-demo/signing.ts) is empty by Wendell's
 * ruling of 2026-12-13, so every request answers "not paid" and nothing is signed. A tool joins the list when he ties it to a Patreon tier.
 * @permissions public; signs only tools in the paid list, so it grants nothing today.
 * @relationships none
 * @example POST /api/patreon-demo/sign { "guest": "k3m9x2p7qa4c", "tool": "hoe" }
 * @agentDiscoverable false
 *
 * Answers: 200 { tool, paid:false } free tool, no signature needed | 200 { tool, paid:true, sig } | 400 bad code or tool | 503 signing secret not set (paid tool only).
 */
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { isPaidTool, isToolId, signTool } from '@/lib/patreon-demo/signing'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function POST(request: Request) {
  const text = await request.text().catch(() => '')
  let body: { guest?: unknown; tool?: unknown } | null = null
  if (text.length <= 512) {
    try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  const tool = body?.tool
  if (!GUEST_ID_RE.test(guest) || !isToolId(tool)) return json({ error: 'bad code or tool' }, 400)
  if (!isPaidTool(tool)) return json({ tool, paid: false })
  const sig = signTool(process.env.PATREON_DEMO_SIGNING_SECRET, guest, tool)
  if (!sig) return json({ error: 'signing is not open on this deployment yet' }, 503)
  return json({ tool, paid: true, sig })
}
