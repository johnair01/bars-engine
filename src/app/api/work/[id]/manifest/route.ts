/**
 * @route GET /api/work/:id/manifest
 * @entity SYSTEM
 * @description Read what a ticket inherits: the bound manifest, its binding digest, and the readings recorded on it, so a
 *   worker that holds the ticket knows what to read and a receiver knows what it verifies. A ticket that inherits nothing
 *   answers inheritance: null.
 * @permissions the holding lane's own token, COUNCIL_MENU_TOKEN, or the board owner's sign-in
 * @example GET /api/work/ckx123/manifest
 *
 * @route POST /api/work/:id/manifest
 * @description The worker that holds a claimed ticket records what it read (`consume`), which is the receipt the ticket's
 *   `done` waits behind; a receiver that did not read the manifest records its own verdict (`verify`), after the reading.
 *   The reading carries the four bound values, and a value that differs is refused with the field it differs at.
 * @permissions consume: the claimed lane's own token, as the worker the claim names; verify: COUNCIL_MENU_TOKEN or the
 *   board owner's sign-in, never the session that read the manifest
 * @example POST /api/work/ckx123/manifest {"consume":{"ref":"records/capability-export-resident-activity-v1","sha256":"<64 hex>","bytes":1452,"profile":"record"}}
 * @example POST /api/work/ckx123/manifest {"verify":{"ref":"records/capability-export-resident-activity-v1","sha256":"<64 hex>","bytes":1452,"profile":"record"}}
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { councilCaller, isLane, laneCaller } from '@/lib/work/lanes'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { consumeManifest, readManifest, verifyManifest } from '@/lib/work/manifests'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }
type Context = { params: Promise<{ id: string }> }

/** The ticket's own row, without its body: what the manifest tools bind against. */
async function holder(id: string) {
  return db.workTicket.findUnique({ where: { id },
    select: { id: true, lane: true, state: true, claimedBy: true, basis: true } })
}

export async function GET(req: NextRequest, { params }: Context) {
  const { id } = await params
  const t = await holder(id)
  if (!t || t.lane === EXECUTION_LANE) return NextResponse.json({ error: 'No such ticket' }, { status: 404, headers: NO_STORE })
  const who = isLane(t.lane) ? laneCaller(req, t.lane) : null
  if (!who && !councilCaller(req) && !(await isBoardOwner()))
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const m = readManifest(t.basis)
  return NextResponse.json({
    ticket: { id: t.id, lane: t.lane, state: t.state, claimedBy: t.claimedBy },
    manifest: m,
    inheritance: m ? {
      ref: m.ref, profile: m.profile, required: m.required, bytes: m.bytes, sha256: m.sha256,
      digest: m.bound.digest, boundBy: m.bound.by, boundAt: m.bound.at,
      consumed: m.consumed ?? null, verified: m.verified ?? null,
    } : null,
  }, { headers: NO_STORE })
}

export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params
  const t = await holder(id)
  if (!t || t.lane === EXECUTION_LANE) return NextResponse.json({ error: 'No such ticket' }, { status: 404, headers: NO_STORE })
  const who = isLane(t.lane) ? laneCaller(req, t.lane) : null
  const owner = !who && (await isBoardOwner())
  if (!who && !owner) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const b = (await req.json().catch(() => ({}))) as { consume?: unknown; verify?: unknown; by?: unknown }
  const by = typeof b.by === 'string' && b.by.trim() ? b.by.trim().slice(0, 200) : ''
  const now = new Date()
  if (b.consume !== undefined) {
    // The reading is the claimed lane's own: the council token writes tickets and receivers verdicts, never a reading
    // for a worker (its scope would otherwise make every reading a council reading, which is the loop this closes).
    if (who !== 'lane') {
      return NextResponse.json({ error: 'the reading is recorded by the claimed lane itself, never by council or the owner' },
        { status: 403, headers: NO_STORE })
    }
    const r = await consumeManifest(db, id, b.consume, by || t.claimedBy || t.lane, now)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE })
    return NextResponse.json({ ok: true, unchanged: r.unchanged, consumed: r.manifest.consumed },
      { headers: NO_STORE })
  }
  if (b.verify !== undefined) {
    // A receiver is the council or the board owner: the lane that read the manifest does not judge it (verifyManifest
    // also refuses the reader's own name, so a shared session cannot sign both sides of the loop).
    if (who && !councilCaller(req)) {
      return NextResponse.json({ error: 'the verdict is signed by council or the board owner, never by the session that read the manifest' },
        { status: 403, headers: NO_STORE })
    }
    const r = await verifyManifest(db, id, b.verify, by || (owner ? 'owner' : 'council'), now)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE })
    return NextResponse.json({ ok: true, unchanged: r.unchanged, verified: r.manifest.verified },
      { headers: NO_STORE })
  }
  return NextResponse.json({ error: 'Expected {consume} or {verify}: the reading the worker made, or a receiver\'s verdict' },
    { status: 400, headers: NO_STORE })
}
