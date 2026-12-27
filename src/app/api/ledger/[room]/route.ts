/**
 * The Contextual Foundry Ledger's server side (ticket cmxi6xkbr02c72oehc338pc1i; src/lib/live/ledger.ts).
 * The session is read here and the capability decided here. A room-link viewer gets the published manifest of that one
 * room; the catalog, edits, publishing and rollback answer only the owner. No credential reaches the page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { importPrivateCustody } from '@/lib/live/private-custody-import'
import { getCurrentPlayer } from '@/lib/auth'
import { catalog, editExhibit, liveDeps, ownerState, previewAsVisitor, publish, rollback, visitorView, registerProtectedPreview, type EditOp } from '@/lib/live/ledger'
import { createHash } from 'node:crypto'
import { foundryFileRecord, readFoundryChunk, MAX_FOUNDRY_FILE_BYTES } from '@/lib/board/foundry-files'
import { resolveRef } from '@/lib/live/asset-foundry'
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
    if (q.has('preview') || q.has('owner-preview')) {
      const ownerPreview = q.has('owner-preview')
      const ref = q.get(ownerPreview ? 'owner-preview' : 'preview') ?? '', grant = q.get('grant') ?? ''
      const denied = () => NextResponse.json({ error: 'not found' }, { status: 404, headers: H })
      if (ownerPreview) {
        const state = await ownerState(d, room, w)
        if (!state.ok) return denied()
      } else {
        const view = await visitorView(d, room, ref)
        if (!view.ok || !view.entry || !grant || view.entry.grant !== grant) return denied()
      }
      const graph = resolveRef(await d.registry(), ref)
      const rev = graph[graph.length - 1]?.rev
      const id = rev?.spec?.previewFileId, sha = rev?.spec?.previewSha
      if (rev?.path || typeof id !== 'string' || typeof sha !== 'string') return denied()
      const record = await foundryFileRecord(id)
      const file = record?.file as { sha: string; size: number; type: string } | undefined
      if (!file || file.sha !== sha || !['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size > MAX_FOUNDRY_FILE_BYTES) return denied()
      const chunks = record?.chunks as { sha: string; size: number }[] | undefined
      if (!chunks?.length || chunks.length > 16) return denied()
      const parts: Buffer[] = []
      let size = 0
      for (const chunk of chunks) {
        const bytes = await readFoundryChunk(chunk.sha)
        if (!bytes || bytes.length !== chunk.size) return denied()
        size += bytes.length
        if (size > MAX_FOUNDRY_FILE_BYTES) return denied()
        parts.push(bytes)
      }
      const bytes = Buffer.concat(parts)
      if (bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== sha) return denied()
      if (ownerPreview) {
        if (!(await ownerState(d, room, await who())).ok) return denied()
      } else {
        const current = await visitorView(d, room, ref)
        if (!current.ok || !current.entry || current.entry.grant !== grant) return denied()
      }
      return new NextResponse(new Uint8Array(bytes), { headers: { ...H, 'Cache-Control': 'private, no-store', 'Content-Type': file.type, 'X-Content-Type-Options': 'nosniff' } })
    }
    if (q.has('catalog')) return send(await catalog(d, room, w, { scope: q.get('scope') ?? undefined, kind: q.get('kind') ?? undefined, q: q.get('q') ?? undefined, limit: Number(q.get('limit')) || undefined, offset: Number(q.get('offset')) || undefined }))
    if (q.get('view') === 'visitor-preview') return send(await previewAsVisitor(d, room, w))
    if (q.get('view') === 'owner') return send(await ownerState(d, room, w))
    // default: what the viewer may see. An owner who wants the owner state asks with view=owner.
    const v = await visitorView(d, room, q.get('ref') ?? undefined)
    return NextResponse.json({ ...v, capability: capabilityOf(w) === 'owner' ? 'owner' : 'visitor' }, { status: v.ok ? 200 : (v as { status: number }).status, headers: H })
  } catch (e) { return NextResponse.json({ ok: false, error: 'Ledger request failed' }, { status: 500, headers: H }) }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ room: string }> }) {
  const { room } = await params
  const body = (await req.json().catch(() => null)) as { op?: string; ops?: EditOp[]; base?: string; audience?: string; sharedRefs?: string[]; sha?: string; receiptId?: string; representation?: { id: string; label: string; fileId: string; sha: string; kind: string } } | null
  if (!body?.op) return NextResponse.json({ ok: false, error: 'op is required' }, { status: 400, headers: H })
  const w = await who(), d = liveDeps()
  try {
    if (body.op === 'import-private-custody') {
      if (typeof body.receiptId !== 'string') return send({ ok: false, status: 400 })
      return send(await importPrivateCustody(d, room, w, body.receiptId))
    }
    if (body.op === 'register-protected') {
      const r = body.representation
      if (!r || !['id','label','fileId','sha','kind'].every(k => typeof r[k as keyof typeof r] === 'string')) return send({ ok: false, status: 400 })
      return send(await registerProtectedPreview(d, w, r))
    }
    return send(body.op === 'edit' ? await editExhibit(d, room, w, body.ops ?? [], body.base)
      : body.op === 'publish' ? await publish(d, room, w, { audience: body.audience, sharedRefs: body.sharedRefs })
      : body.op === 'rollback' ? await rollback(d, room, w, String(body.sha ?? ''))
      : { ok: false, status: 400, error: `unknown op ${body.op}` })
  } catch (e) { return NextResponse.json({ ok: false, error: 'Ledger request failed' }, { status: 500, headers: H }) }
}
