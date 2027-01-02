/**
 * @route POST /api/worlds/:world/progress
 * @entity PLAYER
 * @description A player's place in a world they keep, saved to their account from inside the world. Wendell, 2027-01-02:
 * "We need her progress saved to an account". Rules: src/lib/live/world-progress.ts.
 * @permissions the save key the claim page gives the world's own keeper; no cookie is read
 * @relationships PLAYER (their private row), SYSTEM (live world)
 * @example POST /api/worlds/pragya-seed-001/progress { "key": "wp1...", "run": "k3j9x2", "save": "..." }
 * @agentDiscoverable false
 *
 * Without `save` it reads: 200 { found, run, save, at } | { found: false }. With `save` it writes: 200 { saved: true, at }.
 * 400 bad world or body | 401 the save key does not hold | 413 too large | 503 store not reachable.
 * Everything is one POST of plain text: a sandboxed page can send that as it closes, and the key stays out of any URL.
 */
import { WORLD_SLUG } from '@/lib/live/world-stewards'
import { MAX_SAVE_CHARS, RUN, readProgress, saverOf, writeProgress } from '@/lib/live/world-progress'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Live pages send Origin: null. The save key is the permission, and nothing here reads a cookie.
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

export async function POST(req: Request, { params }: { params: Promise<{ world: string }> }) {
  const { world } = await params
  if (!WORLD_SLUG.test(world)) return json({ error: 'bad world' }, 400)
  const limit = MAX_SAVE_CHARS + 2_000
  if (Number(req.headers.get('content-length') || 0) > limit) return json({ error: 'too large' }, 413)
  const text = await req.text().catch(() => '')
  if (text.length > limit) return json({ error: 'too large' }, 413)
  let body: { key?: unknown; run?: unknown; save?: unknown } | null = null
  try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  if (!body || typeof body !== 'object') return json({ error: 'Send { key } to read, or { key, run, save } to save' }, 400)
  try {
    const player = await saverOf(body.key, world)
    if (!player) return json({ error: 'Open your gift link again to keep saving' }, 401)
    if (body.save === undefined) {
      const kept = await readProgress(player, world)
      return json(kept ? { found: true, ...kept } : { found: false })
    }
    if (typeof body.save !== 'string' || !body.save || typeof body.run !== 'string' || !RUN.test(body.run)) return json({ error: 'bad save' }, 400)
    return json({ saved: true, at: await writeProgress(player, world, body.run, body.save) })
  } catch {
    return json({ error: 'Saved places are not reachable right now' }, 503)
  }
}
