/**
 * @route GET /api/patreon-demo/bar?guest=<code>, PUT /api/patreon-demo/bar
 * @entity SYSTEM
 * @description A guest's saved BARs (council ticket cmxi566fd02ag2oehoata5qwx; ruling guest-bar-save-q-1 A: reuse the
 * patreon-demo guest code). Each BAR is aligned to a campaign goal, attributed to the guest's return code, and apart from canon
 * (`canon` is always false and the client cannot set it). No Player account is needed.
 * @permissions public; the 12-character guest code is the capability, as for /api/patreon-demo/save.
 * @relationships none (a guest's BAR, not a Player's, never a canon BAR)
 * @example PUT /api/patreon-demo/bar { "guest": "k3m9x2p7qa4c", "barId": "rain-bell", "bar": { "title": "Rain bell", "goal": 3 } }
 * @agentDiscoverable false
 *
 * Answers: GET 200 { bars } | 400 bad code; PUT 200 { saved } | 400 bad code, id or sheet | 413 too large | 429 too many BARs | 503 table not open yet.
 */
import { db } from '@/lib/db'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { BAR_ID_RE, cleanGuestBar, MAX_BAR_BYTES, MAX_BARS_PER_GUEST } from '@/lib/patreon-demo/guest-bar'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
const notReady = () => json({ error: 'The guest BAR save is not open on this deployment yet' }, 503)

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: Request) {
  const guest = new URL(request.url).searchParams.get('guest') ?? ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  try {
    const rows = await db.guestBar.findMany({ where: { guestId: guest }, orderBy: { updatedAt: 'desc' }, take: MAX_BARS_PER_GUEST })
    return json({ bars: rows.map((r) => ({ barId: r.barId, goal: r.goalId, bar: r.data, canon: false, updatedAt: r.updatedAt })) })
  } catch {
    return notReady()
  }
}

export async function PUT(request: Request) {
  const text = await request.text().catch(() => '')
  if (text.length > MAX_BAR_BYTES * 2) return json({ error: 'too large' }, 413)
  let body: { guest?: unknown; barId?: unknown; bar?: unknown } | null = null
  try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  const barId = typeof body?.barId === 'string' ? body.barId : ''
  if (!BAR_ID_RE.test(barId)) return json({ error: 'bad BAR id' }, 400)
  const bar = cleanGuestBar(body?.bar)
  if (!bar) return json({ error: 'not a BAR sheet aligned to a campaign goal' }, 400)
  try {
    const where = { guestId_goalId_barId: { guestId: guest, goalId: bar.goal, barId } }
    const existing = await db.guestBar.findUnique({ where })
    if (!existing && (await db.guestBar.count({ where: { guestId: guest } })) >= MAX_BARS_PER_GUEST) {
      return json({ error: 'too many BARs saved under this code' }, 429)
    }
    await db.guestBar.upsert({
      where,
      create: { guestId: guest, goalId: bar.goal, barId, data: bar, canon: false },
      update: { data: bar },
    })
    return json({ saved: true })
  } catch {
    return notReady()
  }
}
