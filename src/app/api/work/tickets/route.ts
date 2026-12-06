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
 *   `manifest` binds an inherited artifact to a ticket that was written without one, before a worker takes it; a bound
 *   manifest is not replaced, and a claimed or done ticket is left alone.
 * @permissions COUNCIL_MENU_TOKEN
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isBoardOwner } from '@/lib/board/owner'
import { cleanLanes, councilCaller } from '@/lib/work/lanes'
import { bindManifest, manifestOf, readManifest } from '@/lib/work/manifests'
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
  const tickets = await db.workTicket.findMany({ where, orderBy: { createdAt: 'desc' }, take: rows.length ? 200 : 50,
    select: { id: true, title: true, lane: true, lanes: true, state: true, claimedBy: true, leaseUntil: true,
      attempts: true, result: true, createdAt: true, basis: true } })
  return NextResponse.json({ tickets }, { headers: NO_STORE })
}

const DRAFT_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/

export async function PATCH(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await req.json().catch(() => null)) as
    { rows?: unknown; ids?: unknown; draft?: { url?: unknown; label?: unknown }; manifest?: unknown } | null
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 100) : [])
  const rows = list(b?.rows), ids = list(b?.ids)
  const url = typeof b?.draft?.url === 'string' ? b.draft.url.trim() : ''
  const label = typeof b?.draft?.label === 'string' ? b.draft.label.trim().slice(0, 80) : ''
  const wantsDraft = b?.draft !== undefined && b?.draft !== null
  const wantsManifest = b?.manifest !== undefined && b?.manifest !== null
  if (!rows.length && !ids.length) {
    return NextResponse.json({ error: 'Expected {rows?: string[], ids?: string[], draft?: {...}, manifest?: {...}}' }, { status: 400 })
  }
  if (!wantsDraft && !wantsManifest) {
    return NextResponse.json({ error: 'Expected a draft to record or a manifest to bind: {rows?, ids?, draft? or manifest}' }, { status: 400 })
  }
  if (wantsDraft && !DRAFT_URL.test(url)) {
    return NextResponse.json({ error: 'Expected {rows?: string[], ids?: string[], draft: {url: a github.com pull request link, label?}}' }, { status: 400 })
  }
  const found = await db.workTicket.findMany({
    where: { OR: [...rows.map(r => ({ basis: { path: ['rows'], array_contains: [r] } })), ...(ids.length ? [{ id: { in: ids } }] : [])] },
    select: { id: true, basis: true }, take: 200 })
  const updated: string[] = [], bound: { id: string; digest: string }[] = [], refused: { id: string; error: string }[] = []
  let status = 200
  for (const t of found) {
    if (wantsDraft) {
      await db.workTicket.update({ where: { id: t.id }, data: { basis: { ...((t.basis ?? {}) as object), draft: { url, label } } } })
      updated.push(t.id)
    }
    if (wantsManifest) {
      const r = await bindManifest(db, t.id, b?.manifest, 'council')
      if (r.ok) bound.push({ id: t.id, digest: r.manifest.bound.digest })
      else { refused.push({ id: t.id, error: r.error }); status = r.status }
    }
  }
  return NextResponse.json({ updated, bound, refused }, { status: refused.length && !bound.length ? status : 200, headers: NO_STORE })
}
