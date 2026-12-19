/**
 * @route POST /api/patreon-demo/verify
 * @entity SYSTEM
 * @description Checks whether a return link's claim to a paid village tool is signed by the server. PAID_TOOLS is empty by Wendell's
 * ruling of 2026-12-13, so `granted` is always false today: a forged return link grants nothing. Free tools never need this check.
 * @permissions public
 * @relationships none
 * @example POST /api/patreon-demo/verify { "guest": "k3m9x2p7qa4c", "tool": "hoe", "sig": "..." }
 * @agentDiscoverable false
 *
 * Answers: 200 { tool, paid, granted } | 400 bad code or tool.
 */
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { isPaidTool, isToolId, verifyTool } from '@/lib/patreon-demo/signing'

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
  let body: { guest?: unknown; tool?: unknown; sig?: unknown } | null = null
  if (text.length <= 1024) {
    try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  const tool = body?.tool
  if (!GUEST_ID_RE.test(guest) || !isToolId(tool)) return json({ error: 'bad code or tool' }, 400)
  const granted = verifyTool(process.env.PATREON_DEMO_SIGNING_SECRET, guest, tool, body?.sig)
  return json({ tool, paid: isPaidTool(tool), granted })
}
