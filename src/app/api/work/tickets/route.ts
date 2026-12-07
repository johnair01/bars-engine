/**
 * @route POST /api/work/tickets
 * @entity SYSTEM
 * @description The council pushes a piece of work into the lanes (a gate, a brief) without his answer passing
 *   through the board save first. A second push with the same sourceKey is a no-op. His board answers push their own
 *   tickets as they are saved (src/app/api/board/saves).
 *   `manifest` binds the artifact the ticket inherits at the create (src/lib/work/manifests.ts), so the worker that takes
 *   it reads what the ticket names rather than hunting for it, and `done` is refused until it records the reading.
 * @permissions COUNCIL_MENU_TOKEN
 * @example POST /api/work/tickets {"sourceKey":"council/gates/wq-look-3@A","title":"...","brief":"...","basis":{"rows":["wq-look-3"]},"lanes":["claude","freebuff"],"state":"held"}
 * @example POST /api/work/tickets {"sourceKey":"...","title":"...","brief":"...","basis":{},
 *   "manifest":{"ref":"records/capability-export-resident-activity-v1","sha256":"<64 hex>","bytes":1452,"profile":"record"}}
 *
 * @route GET /api/work/tickets
 * @description The tickets of one lane or all, newest first (up to 50), for a session checking what is queued.
 * @permissions COUNCIL_MENU_TOKEN, or (GET only) the board owner's sign-in, which the harbour's lanterns read
 * @example GET /api/work/tickets?lane=claude&state=ready
 * @example GET /api/work/tickets?rows=ctw-nook-look-2,harbour-loop-look-1   (every ticket whose basis.rows names one,
 *   any state, up to 200: board/gates.py counts a claimed or done ticket as the gate's claim, writers-api FR-003)
 *
 * @route PATCH /api/work/tickets
 * @description Record the draft a ticket produced, so the harbour's steer card can link it: {"rows":["hq-talk-look-2"],
 *   "draft":{"url":"https://github.com/<owner>/<repo>/pull/834","label":"bars-engine #834"}}. Every ticket whose
 *   basis.rows names one of the rows (or `ids`) gets `basis.draft`. The url must be https on github.com.
 *   It also sets the row a ticket waits on after filing (bars-engine #1202): {"ids":["cmx..."],
 *   "basis":{"rows":["fab001-bridge-q1"]}} writes basis.rows, keeps the old rows under basis.rowsSet {at, by, from,
 *   to}, and leaves basis.hold alone. Only a ready, claimed or held ticket takes a row; a done or failed one is named in
 *   `skipped`. A body carrying both a draft and basis.rows does both.
 *   `manifest` binds an inherited artifact to a ticket that was written without one, before a worker takes it; a bound
 *   manifest is not replaced, and a claimed or done ticket is left alone. A refused binding is named in `refused`.
 * @permissions COUNCIL_MENU_TOKEN
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { cleanLanes, councilCaller } from '@/lib/work/lanes'
import { bindManifest, manifestOf, readManifest } from '@/lib/work/manifests'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { pushTicket } from '@/lib/work/queue'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const str = (k: string, max: number) => (typeof b?.[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '')
  const sourceKey = str('sourceKey', 300), title = str('title', 200), brief = str('brief', 20000)
  if (!sourceKey || !title || !brief) return NextResponse.json({ error: 'Expected {sourceKey, title, brief, goal?, costUsd?, basis?, lanes?, state?, manifest?}' }, { status: 400 })
  // A manifest is bound with the ticket it was authored for (Pavilion 002), never after a worker has taken it: the
  // create carries the binding digest, so a reading that cannot match it is refused before the work starts.
  const m = b?.manifest === undefined || b?.manifest === null ? null : manifestOf(b.manifest)
  if (m && !m.ok) return NextResponse.json({ error: m.error }, { status: 400 })
  // A held "Next look:" names the LensGoal it serves (`goal`) and may say what it costs (`costUsd`); both ride in basis,
  // where the tick reads them (src/lib/work/tick.ts), so no migration is needed.
  const goal = str('goal', 120)
  const costUsd = typeof b?.costUsd === 'number' && b.costUsd >= 0 ? b.costUsd : undefined
  const basis = { ...(b?.basis && typeof b.basis === 'object' ? b.basis : {}), ...(goal ? { goal } : {}), ...(costUsd !== undefined ? { costUsd } : {}) }
  // A council thread files a held ticket (a "Next look:" that waits for the tick, docs/loops.md); before 2026-11-25
  // the route dropped `state`, so every held filing arrived ready and skipped the tick's caps.
  const state = b?.state === 'held' ? 'held' as const : undefined
  const r = await pushTicket(db, { sourceKey, title, brief, basis: basis as never, lanes: cleanLanes(b?.lanes), state,
    ...(m ? { manifest: m.manifest, by: 'council' } : {}) })
  const bound = readManifest(r.ticket.basis)
  return NextResponse.json({
    created: r.created,
    ticket: { id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state },
    inheritance: bound ? { ref: bound.ref, profile: bound.profile, required: bound.required, digest: bound.bound.digest } : null,
  }, { status: r.created ? 201 : 200, headers: NO_STORE })
}

export async function GET(req: NextRequest) {
  if (!councilCaller(req) && !(await isBoardOwner())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const lane = req.nextUrl.searchParams.get('lane') || undefined
  const state = req.nextUrl.searchParams.get('state') || undefined
  const rows = (req.nextUrl.searchParams.get('rows') || '').split(',').map(r => r.trim()).filter(Boolean).slice(0, 100)
  const where = rows.length
    ? { lane, state, OR: rows.map(r => ({ basis: { path: ['rows'], array_contains: [r] } })) }
    : { lane, state }
  const tickets = await db.workTicket.findMany({ where: { AND: [where, { lane: { not: EXECUTION_LANE } }] }, orderBy: { createdAt: 'desc' }, take: rows.length ? 200 : 50,
    select: { id: true, title: true, lane: true, lanes: true, state: true, claimedBy: true, leaseUntil: true,
      attempts: true, result: true, createdAt: true, basis: true } })
  return NextResponse.json({ tickets }, { headers: NO_STORE })
}

const DRAFT_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/
/** The states whose basis may still gain a row: a ticket waiting on one is ready, claimed or held, never done or failed. */
const RELINK_STATES = new Set(['ready', 'claimed', 'held'])

export async function PATCH(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as
    { rows?: unknown; ids?: unknown; basis?: { rows?: unknown }; draft?: { url?: unknown; label?: unknown };
      manifest?: unknown } | null
  const list = (v: unknown) => (Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()).slice(0, 100) : [])
  const rows = list(b?.rows), ids = list(b?.ids), relink = list(b?.basis?.rows)
  const url = typeof b?.draft?.url === 'string' ? b.draft.url.trim() : ''
  const label = typeof b?.draft?.label === 'string' ? b.draft.label.trim().slice(0, 80) : ''
  const wantsDraft = b?.draft !== undefined && b?.draft !== null
  const hasDraft = DRAFT_URL.test(url)
  const wantsManifest = b?.manifest !== undefined && b?.manifest !== null
  if (!rows.length && !ids.length) {
    return NextResponse.json({ error: 'Expected {rows?: string[], ids?: string[], basis?: {rows: string[]}, draft?: {...}, manifest?: {...}}: name the tickets to change' }, { status: 400 })
  }
  if (!wantsDraft && !relink.length && !wantsManifest) {
    return NextResponse.json({ error: 'Expected a draft, a basis.rows or a manifest to set: {rows?, ids?, basis?, draft? or manifest}' }, { status: 400 })
  }
  if (wantsDraft && !hasDraft) {
    return NextResponse.json({ error: 'Expected {rows?: string[], ids?: string[], draft: {url: a github.com pull request link, label?}}' }, { status: 400 })
  }
  const found = await db.workTicket.findMany({
    where: { lane: { not: EXECUTION_LANE }, OR: [...rows.map(r => ({ basis: { path: ['rows'], array_contains: [r] } })), ...(ids.length ? [{ id: { in: ids } }] : [])] },
    select: { id: true, basis: true, state: true }, take: 200 })
  const updated: string[] = [], skipped: { id: string; state: string; why: string }[] = []
  const bound: { id: string; digest: string }[] = [], refused: { id: string; error: string }[] = []
  let status = 200
  for (const t of found) {
    if (wantsManifest) {
      // A manifest is bound through its own guard, which refuses a claimed or done ticket and a second, different manifest
      // (src/lib/work/manifests.ts); a refusal is named instead of being folded into the draft's update.
      const r = await bindManifest(db, t.id, b?.manifest, 'council')
      if (r.ok) bound.push({ id: t.id, digest: r.manifest.bound.digest })
      else { refused.push({ id: t.id, error: r.error }); status = r.status }
    }
    if (!wantsDraft && !relink.length) continue
    const basis = (t.basis ?? {}) as Record<string, unknown>
    const next: Record<string, unknown> = { ...basis }
    if (wantsDraft && hasDraft) next.draft = { url, label }
    if (relink.length) {
      // A ticket can learn what it waits on after it was filed (#1202); basis.hold stays a separate field, since a hold is
      // a decision only the board owner lifts and waiting on a row is not one.
      if (!RELINK_STATES.has(t.state)) { skipped.push({ id: t.id, state: t.state, why: 'a row is set on a ready, claimed or held ticket' }); continue }
      const from = Array.isArray(basis.rows) ? basis.rows : []
      next.rows = relink
      next.rowsSet = { at: new Date().toISOString(), by: 'council', from, to: relink }
    }
    const changed = await db.workTicket.updateMany({ where: { id: t.id, lane: { not: EXECUTION_LANE }, ...(relink.length ? { state: { in: [...RELINK_STATES] } } : {}) }, data: { basis: next as never } })
    if (changed.count === 1) updated.push(t.id)
  }
  return NextResponse.json({ updated, skipped, bound, refused },
    { status: refused.length && !bound.length ? status : 200, headers: NO_STORE })
}
