/**
 * @route GET /api/worlds/:world/guest-bars, POST /api/worlds/:world/guest-bars
 * @entity BAR
 * @description Room-owned guest BARs: a guest with no account leaves a BAR in a live world, and the world keeps it.
 * Wendell, 2026-12-30: "Guest bars should exist as a functionality and are owned by the room. Everyone of course is
 * offered a chance to create a bars-engine account to keep copies of their bars". Rules: src/lib/live/room-guest-bars.ts.
 * @permissions public; a room takes BARs only while its own live file <world>/guest-bars.json says open (owner and the
 * world's steward write it), with size caps, a per-sender hourly limit and a room cap. Take-downs are the steward's
 * <world>/guest-bars-hidden.json.
 * @relationships SYSTEM (board store, board rooms, collection room-guest-bars); never a Player's BAR, never canon
 * @example POST /api/worlds/pragya-seed-001/guest-bars { "bar": { "kind": "pin", "from": { "name": "Mira" }, "words": "...", "at": { "x": 2, "z": -3 } } }
 * @agentDiscoverable false
 *
 * Answers: GET 200 { open, bars } | 400 bad room; POST 200 { saved, id, bar, keep, account } | 400 not a BAR | 403 room closed
 * | 413 too large | 429 room full or too many this hour | 503 store not reachable.
 */
import { senderOf, addRoomBar, listRoomBars } from '@/lib/live/room-guest-bars-store'
import { KEEP_NOTE, MAX_BODY_BYTES, WORLD_RE } from '@/lib/live/room-guest-bars'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Live pages run sandboxed with an opaque origin, so they send Origin: null; nothing here reads a cookie.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
const origin = () => process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || 'https://bars-engine.vercel.app'

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(_req: Request, { params }: { params: Promise<{ world: string }> }) {
  const { world } = await params
  if (!WORLD_RE.test(world)) return json({ error: 'bad room' }, 400)
  try { return json(await listRoomBars(world)) } catch { return json({ error: 'The room\'s BARs are not reachable right now' }, 503) }
}

export async function POST(req: Request, { params }: { params: Promise<{ world: string }> }) {
  const { world } = await params
  if (!WORLD_RE.test(world)) return json({ error: 'bad room' }, 400)
  const text = await req.text().catch(() => '')
  if (text.length > MAX_BODY_BYTES) return json({ error: 'too large' }, 413)
  let body: { bar?: unknown } | null = null
  try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  if (!body || typeof body !== 'object') return json({ error: 'Send JSON: { bar }' }, 400)
  try {
    const r = await addRoomBar(world, body.bar, senderOf(req.headers.get('x-forwarded-for')))
    if (!r.ok) return json({ error: r.error }, r.status)
    return json({ saved: true, id: r.id, bar: r.bar, keep: KEEP_NOTE, account: `${origin()}/signup` })
  } catch {
    return json({ error: 'The room\'s BARs are not reachable right now' }, 503)
  }
}
