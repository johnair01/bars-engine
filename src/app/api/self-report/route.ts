/**
 * @route GET /api/self-report?guest=<code>, PUT /api/self-report, PATCH /api/self-report
 * @entity SYSTEM
 * @description A player's dated self-report of change, linked to what came before (council ticket cmxksnnxn). PUT files one:
 * `{ guest, report: { sentence, move, parent } }`; the server dates it and writes a `parent` edge from `report:<id>` to the BAR,
 * quest or look it follows. GET lists the guest's own reports. PATCH `{ guest, id, shared }` shares or unshares one. A report is
 * private to the guest (the 12-character return code of the demo save) until shared, and mints nothing alone: no code here mints.
 * Open to any origin because the live pages are sandboxed (origin "null").
 * @permissions public; the return code is the capability.
 * @agentDiscoverable false
 *
 * Answers: 200 { report | reports | report } | 400 bad code or not a report | 404 no such report for that code | 503 table not open yet.
 */
import { db } from '@/lib/db'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { writeEdges } from '@/lib/board/edges-write'
import { cleanReport, mintable } from '@/lib/self-report/report'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
const notReady = () => json({ error: 'Reports are not open on this deployment yet' }, 503)
const mine = (r: { id: string; sentence: string; move: string; parent: string; shared: boolean; createdAt: Date; signalKind: string | null; signalRef: string | null }) =>
  ({ id: r.id, sentence: r.sentence, move: r.move, parent: r.parent, shared: r.shared, at: r.createdAt.toISOString(), outcome: mintable(r) })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors })
}

export async function GET(request: Request) {
  const guest = new URL(request.url).searchParams.get('guest') ?? ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  try {
    const rows = await db.selfReport.findMany({ where: { guestId: guest }, orderBy: { createdAt: 'desc' }, take: 100 })
    return json({ reports: rows.map(mine) })
  } catch { return notReady() }
}

export async function PUT(request: Request) {
  const text = await request.text().catch(() => '')
  if (text.length > 4096) return json({ error: 'too large' }, 413)
  let body: { guest?: unknown; report?: unknown } | null = null
  try { body = JSON.parse(text) } catch { /* falls to 400 */ }
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  if (!GUEST_ID_RE.test(guest)) return json({ error: 'bad code' }, 400)
  const clean = cleanReport(body?.report)
  if (!clean) return json({ error: 'not a report: a sentence, one of the five moves and what it follows are all needed' }, 400)
  try {
    const row = await db.selfReport.create({ data: { guestId: guest, ...clean } })
    // The edge is the report's link into the graph; a failure is reported, never thrown: the report has landed.
    let edge: string | null = null
    try { await writeEdges(db, [{ from: `report:${row.id}`, to: clean.parent, kind: 'parent' }], 'self-report') } catch (e) { edge = e instanceof Error ? e.message : String(e) }
    return json({ report: mine(row), ...(edge ? { edgeError: edge } : {}) })
  } catch { return notReady() }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as { guest?: unknown; id?: unknown; shared?: unknown } | null
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  if (!GUEST_ID_RE.test(guest) || typeof body?.id !== 'string' || typeof body.shared !== 'boolean') return json({ error: 'bad code or not a share' }, 400)
  try {
    const res = await db.selfReport.updateMany({ where: { id: body.id, guestId: guest }, data: { shared: body.shared } })
    if (!res.count) return json({ error: 'no such report' }, 404)
    const row = await db.selfReport.findUnique({ where: { id: body.id } })
    return json({ report: row ? mine(row) : null })
  } catch { return notReady() }
}
