/**
 * @route POST /api/work/tickets
 * @entity SYSTEM
 * @description The council pushes a piece of work into the lanes (a gate, a brief) without his answer passing
 *   through the board save first. A second push with the same sourceKey is a no-op. His board answers push their own
 *   tickets as they are saved (src/app/api/board/saves).
 * @permissions COUNCIL_MENU_TOKEN
 * @example POST /api/work/tickets {"sourceKey":"council/gates/wq-look-3@A","title":"...","brief":"...","basis":{"rows":["wq-look-3"]},"lanes":["claude","freebuff"],"state":"held"}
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
 *   It also attaches an inheritance manifest to a ticket after filing: {"ids":["cmx..."],"manifest":[{ref, digest, profile,
 *   maxBytes, required, scope}],"undertaking":"Pavilion 002 (cmx...)"} writes basis.manifest and basis.manifestDigest and
 *   keeps the replaced digest under basis.manifestSet {at, by, from, to}. By ids only, and only on a ready or held ticket,
 *   so the binding is fixed before any worker claims it; a claimed, done or failed one is named in `skipped`.
 * @permissions COUNCIL_MENU_TOKEN
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { kindBars, parseExplicitLanes, councilCaller, ticketKind } from '@/lib/work/lanes'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { pushTicket } from '@/lib/work/queue'
import { validateManifest } from '@/lib/work/manifest'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const str = (k: string, max: number) => (typeof b?.[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '')
  const sourceKey = str('sourceKey', 300), title = str('title', 200), brief = str('brief', 20000)
  if (!sourceKey || !title || !brief) return NextResponse.json({ error: 'Expected {sourceKey, title, brief, goal?, costUsd?, basis?, lanes?, state?}' }, { status: 400 })
  // A held "Next look:" names the LensGoal it serves (`goal`) and may say what it costs (`costUsd`); both ride in basis,
  // where the tick reads them (src/lib/work/tick.ts), so no migration is needed.
  const goal = str('goal', 120)
  const costUsd = typeof b?.costUsd === 'number' && b.costUsd >= 0 ? b.costUsd : undefined
  const basis = { ...(b?.basis && typeof b.basis === 'object' ? b.basis : {}), ...(goal ? { goal } : {}), ...(costUsd !== undefined ? { costUsd } : {}) }
  // A council thread files a held ticket (a "Next look:" that waits for the tick, docs/loops.md); before 2026-11-25
  // the route dropped `state`, so every held filing arrived ready and skipped the tick's caps.
  const state = b?.state === 'held' ? 'held' as const : undefined
  const lanes = parseExplicitLanes(b?.lanes)
  if (!lanes.ok) return NextResponse.json({ error: lanes.error }, { status: 400 })
  const barred = lanes.explicit ? kindBars(ticketKind(title, brief)) : []
  if (barred.length && lanes.lanes.every(l => barred.includes(l)))
    return NextResponse.json({ error: `This ticket reads as a picture or design ticket, which the ${lanes.lanes.join(', ')} lane does not take. Name claude, or omit lanes.` }, { status: 400 })
  const r = await pushTicket(db, { sourceKey, title, brief, basis: basis as never, lanes: lanes.lanes, explicitLanes: lanes.explicit, state })
  return NextResponse.json({ created: r.created, ticket: { id: r.ticket.id, lane: r.ticket.lane, state: r.ticket.state } },
    { status: r.created ? 201 : 200, headers: NO_STORE })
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
    { rows?: unknown; ids?: unknown; basis?: { rows?: unknown }; draft?: { url?: unknown; label?: unknown }; manifest?: unknown; undertaking?: unknown } | null
  const list = (v: unknown) => (Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()).slice(0, 100) : [])
  const rows = list(b?.rows), ids = list(b?.ids), relink = list(b?.basis?.rows)
  const url = typeof b?.draft?.url === 'string' ? b.draft.url.trim() : ''
  const label = typeof b?.draft?.label === 'string' ? b.draft.label.trim().slice(0, 80) : ''
  const hasDraft = DRAFT_URL.test(url)
  const hasManifest = b?.manifest !== undefined
  const checked = hasManifest ? validateManifest(b?.manifest) : null
  if (checked && !checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
  if (hasManifest && (rows.length || !ids.length)) return NextResponse.json({ error: 'A manifest is attached by ids only: name the ticket ids, not rows' }, { status: 400 })
  const undertaking = typeof b?.undertaking === 'string' ? b.undertaking.trim().slice(0, 200) : ''
  if ((!rows.length && !ids.length) || (!hasDraft && !relink.length && !hasManifest)) {
    return NextResponse.json({ error: 'Expected {rows?: string[], ids?: string[], basis?: {rows: string[]}, draft?: {url: a github.com pull request link, label?}}: name a draft link or basis.rows to set' }, { status: 400 })
  }
  const found = await db.workTicket.findMany({
    where: { lane: { not: EXECUTION_LANE }, OR: [...rows.map(r => ({ basis: { path: ['rows'], array_contains: [r] } })), ...(ids.length ? [{ id: { in: ids } }] : [])] },
    select: { id: true, basis: true, state: true }, take: 200 })
  const updated: string[] = [], skipped: { id: string; state: string; why: string }[] = []
  for (const t of found) {
    const basis = (t.basis ?? {}) as Record<string, unknown>
    const next: Record<string, unknown> = { ...basis }
    if (hasDraft) next.draft = { url, label }
    if (relink.length) {
      // A ticket can learn what it waits on after it was filed (#1202); basis.hold stays a separate field, since a hold is
      // a decision only the board owner lifts and waiting on a row is not one.
      if (!RELINK_STATES.has(t.state)) { skipped.push({ id: t.id, state: t.state, why: 'a row is set on a ready, claimed or held ticket' }); continue }
      const from = Array.isArray(basis.rows) ? basis.rows : []
      next.rows = relink
      next.rowsSet = { at: new Date().toISOString(), by: 'council', from, to: relink }
    }
    if (checked && checked.ok) {
      // The manifest binds before delivery: once a worker has claimed the ticket the binding is fixed (a claimed or done
      // ticket would otherwise be changed under the worker that already resolved it).
      if (t.state !== 'ready' && t.state !== 'held') { skipped.push({ id: t.id, state: t.state, why: 'a manifest is attached to a ready or held ticket' }); continue }
      next.manifest = checked.manifest
      next.manifestDigest = checked.digest
      if (undertaking) next.undertaking = undertaking
      next.manifestSet = { at: new Date().toISOString(), by: 'council', from: typeof basis.manifestDigest === 'string' ? basis.manifestDigest : null, to: checked.digest }
    }
    const lock = checked && checked.ok ? { state: { in: ['ready', 'held'] } } : relink.length ? { state: { in: [...RELINK_STATES] } } : {}
    const changed = await db.workTicket.updateMany({ where: { id: t.id, lane: { not: EXECUTION_LANE }, ...lock }, data: { basis: next as never } })
    if (changed.count === 1) updated.push(t.id)
  }
  return NextResponse.json({ updated, skipped }, { headers: NO_STORE })
}
