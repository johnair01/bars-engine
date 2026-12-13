/**
 * @route GET /api/patreon-demo/save?guest=<code>, PUT /api/patreon-demo/save
 * @entity SYSTEM
 * @description The Patreon demo's server save. The live page at /live/patreon-demo keeps a guest's body, name, planted BAR and
 * goal in its link (and, for /live/village-homestead-001, the whole world record as `vh`); this keeps the same record under a random return code, so a lost link does not lose the player. The live
 * page is sandboxed (no cookies, no storage), so the code travels in the page's link and is shown to the player, not read from
 * a cookie. Open to any origin because the sandboxed page's origin is "null".
 * @permissions public; the 12-character code is the capability (about 60 bits).
 * @relationships none (a guest's save, not a Player)
 * @example PUT /api/patreon-demo/save { "guest": "k3m9x2p7qa4c", "save": { "name": "Ana", "body": "tripo-female", "tok": "..." } }
 * @agentDiscoverable false
 *
 * Answers: 200 { save } | 204 nothing saved under that code | 400 bad code or not a save | 413 too large | 503 table not open yet.
 */
import { db } from '@/lib/db'
import { parseAppearance } from '@/lib/character-appearance'
import { cleanSave, GUEST_ID_RE, MAX_SAVE_BYTES } from '@/lib/patreon-demo/save'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
const notReady = () => json({ error: 'The demo save is not open on this deployment yet' }, 503)

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: Request) {
  const guest = new URL(request.url).searchParams.get('guest') ?? ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  try {
    const row = await db.patreonDemoSave.findUnique({ where: { guestId: guest } })
    if (!row) return new Response(null, { status: 204, headers: cors })
    const save = cleanSave(row.data)
    const appearance = parseAppearance(row.appearance3d)
    return save ? json({ save, ...(appearance ? { appearance } : {}) }) : new Response(null, { status: 204, headers: cors })
  } catch {
    return notReady()
  }
}

export async function PUT(request: Request) {
  const text = await request.text().catch(() => '')
  if (text.length > MAX_SAVE_BYTES * 2) return json({ error: 'too large' }, 413)
  let body: { guest?: unknown; save?: unknown } | null = null
  try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  const save = cleanSave(body?.save)
  if (!save) return json({ error: 'not a save' }, 400)
  if (JSON.stringify(save).length > MAX_SAVE_BYTES) return json({ error: 'too large' }, 413)
  try {
    await db.$executeRaw`
      INSERT INTO "patreon_demo_saves" ("guest_id", "data", "updated_at")
      VALUES (${guest}, ${JSON.stringify(save)}::jsonb, CURRENT_TIMESTAMP)
      ON CONFLICT ("guest_id") DO UPDATE
      SET "data" = CASE WHEN "patreon_demo_saves"."appearance_3d" IS NULL THEN EXCLUDED."data"
        ELSE EXCLUDED."data" || jsonb_build_object(
          'name', "patreon_demo_saves"."data"->'name', 'body', "patreon_demo_saves"."data"->'body')
        END,
        "updated_at" = CURRENT_TIMESTAMP
    `
    return json({ saved: true })
  } catch {
    return notReady()
  }
}
