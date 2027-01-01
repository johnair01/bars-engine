/**
 * @route GET /api/worlds/:world/guest-bars/review, POST /api/worlds/:world/guest-bars/review
 * @entity BAR
 * @description The reviewer's side of room-owned guest BARs (src/lib/live/room-guest-bars.ts). A room opened from a
 * public link can set `hold: true`, so a guest's BAR waits until Pragya or Wendell shows it. The reviewer proves the
 * room's review key (header x-review-key); its sha256 is `reviewKeySha256` in <world>/guest-bars.json.
 * @permissions holder of the room's review key; nothing else
 * @relationships SYSTEM (board store, board rooms, collection room-guest-bars)
 * @example POST /api/worlds/pragya-seed-001/guest-bars/review { "show": ["note-mira-1a2b3c4d"], "hide": [] }
 * @agentDiscoverable false
 *
 * Answers: GET 200 { bars: [... state new|shown|hidden], next } | POST 200 { shown, hidden } | 400 | 403 wrong key | 503.
 */
import { reviewerOf, reviewRoomBars, roomConfig, setRoomBarState } from '@/lib/live/room-guest-bars-store'
import { WORLD_RE, byteLength } from '@/lib/live/room-guest-bars'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Review-Key',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

async function gate(req: Request, world: string): Promise<Response | null> {
  if (!WORLD_RE.test(world)) return json({ error: 'bad room' }, 400)
  if (!reviewerOf(await roomConfig(world), req.headers.get('x-review-key'))) return json({ error: 'not this room\'s review key' }, 403)
  return null
}

export async function GET(req: Request, { params }: { params: Promise<{ world: string }> }) {
  const { world } = await params
  try {
    const refused = await gate(req, world)
    if (refused) return refused
    const b = new URL(req.url).searchParams.get('before')
    if (b !== null && !/^\d{1,19}$/.test(b)) return json({ error: 'bad page' }, 400)
    return json(await reviewRoomBars(world, b ? BigInt(b) : undefined))
  } catch { return json({ error: 'The room\'s BARs are not reachable right now' }, 503) }
}

export async function POST(req: Request, { params }: { params: Promise<{ world: string }> }) {
  const { world } = await params
  try {
    const refused = await gate(req, world)
    if (refused) return refused
    const text = await req.text().catch(() => '')
    if (byteLength(text) > 16 * 1024) return json({ error: 'too large' }, 413)
    let body: { show?: unknown; hide?: unknown } = {}
    try { body = JSON.parse(text) } catch { return json({ error: 'Send JSON: { show, hide }' }, 400) }
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    const shown = await setRoomBarState(world, ids(body.show), 'shown')
    const hidden = await setRoomBarState(world, ids(body.hide), 'hidden')
    return json({ shown, hidden })
  } catch { return json({ error: 'The room\'s BARs are not reachable right now' }, 503) }
}
