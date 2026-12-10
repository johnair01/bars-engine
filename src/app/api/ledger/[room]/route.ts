/**
 * The Contextual Foundry Ledger's server side (ticket cmxi6xkbr02c72oehc338pc1i; src/lib/live/ledger.ts).
 * The session is read here and the capability decided here. A room-link viewer gets the published manifest of that one
 * room; the catalog, edits, publishing and rollback answer only the owner. No credential reaches the page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { catalog, editExhibit, liveDeps, ownerState, previewAsVisitor, publish, rollback, visitorView, type EditOp } from '@/lib/live/ledger'
import { capabilityOf, type Who } from '@/lib/live/worldsmith'

export const dynamic = 'force-dynamic'
const H = { 'Cache-Control': 'no-store' }

async function who(): Promise<Who> {
  const p = await getCurrentPlayer()
  if (!p) return null
  return { id: p.id, name: p.name, admin: p.roles.some((r: { role: { key: string } }) => r.role.key === 'admin') }
}
const send = (r: { ok: boolean; status?: number }) => NextResponse.json(r, { status: r.ok ? 200 : r.status ?? 400, headers: H })

export async function GET(req: NextRequest, { params }: { params: Promise<{ room: string }> }) {
  const { room } = await params, q = req.nextUrl.searchParams, w = await who(), d = liveDeps()
  try {
    if (q.has('catalog')) return send(await catalog(d, room, w, { scope: q.get('scope') ?? undefined, kind: q.get('kind') ?? undefined, q: q.get('q') ?? undefined, limit: Number(q.get('limit')) || undefined }))
    if (q.get('view') === 'visitor-preview') return send(await previewAsVisitor(d, room, w))
    if (q.get('view') === 'owner') return send(await ownerState(d, room, w))
    // default: what the viewer may see. An owner who wants the owner state asks with view=owner.
    const v = await visitorView(d, room, q.get('ref') ?? undefined)
    return NextResponse.json({ ...v, capability: capabilityOf(w) === 'owner' ? 'owner' : 'visitor' }, { status: v.ok ? 200 : (v as { status: number }).status, headers: H })
  } catch (e) { return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: H }) }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ room: string }> }) {
  const { room } = await params
  const body = (await req.json().catch(() => null)) as { op?: string; ops?: EditOp[]; base?: string; audience?: string; sharedRefs?: string[]; sha?: string } | null
  if (!body?.op) return NextResponse.json({ ok: false, error: 'op is required' }, { status: 400, headers: H })
  const w = await who(), d = liveDeps()
  try {
    return send(body.op === 'edit' ? await editExhibit(d, room, w, body.ops ?? [], body.base)
      : body.op === 'publish' ? await publish(d, room, w, { audience: body.audience, sharedRefs: body.sharedRefs })
      : body.op === 'rollback' ? await rollback(d, room, w, String(body.sha ?? ''))
      : { ok: false, status: 400, error: `unknown op ${body.op}` })
  } catch (e) { return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: H }) }
}
