/**
 * The Worldsmith Workshop's server side (ticket cmxhw9rmm02782oehbx3n6e43). The sandboxed environment page asks through
 * the app wrapper (/worldsmith/<env>); this route reads the signed-in session and decides the capability on the server.
 * No credential ever reaches the environment page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { envError, publish, readDraft, rollback, saveDraft, workshopState, type Who } from '@/lib/live/worldsmith'

export const dynamic = 'force-dynamic'

async function who(): Promise<Who> {
  const p = await getCurrentPlayer()
  if (!p) return null
  return { id: p.id, name: p.name, admin: p.roles.some(r => r.role.key === 'admin') }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ env: string }> }) {
  const { env } = await params
  if (envError(env)) return NextResponse.json({ ok: false, error: envError(env) }, { status: 400 })
  const w = await who(), draft = req.nextUrl.searchParams.get('draft')
  if (draft) {
    const d = await readDraft(env, w, draft)
    return d ? NextResponse.json({ ok: true, composition: d }) : NextResponse.json({ ok: false, error: 'no such draft for you' }, { status: 404 })
  }
  const s = await workshopState(env, w)
  return NextResponse.json(s, { status: s.ok ? 200 : 404 })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ env: string }> }) {
  const { env } = await params
  if (envError(env)) return NextResponse.json({ ok: false, error: envError(env) }, { status: 400 })
  const body = (await req.json().catch(() => null)) as { op?: string; composition?: Record<string, unknown>; replaces?: string; sha?: string } | null
  if (!body?.op) return NextResponse.json({ ok: false, error: 'op is required' }, { status: 400 })
  const w = await who()
  try {
    const r = body.op === 'draft' ? await saveDraft(env, w, body.composition ?? {})
      : body.op === 'publish' ? await publish(env, w, body.composition ?? {}, body.replaces)
      : body.op === 'rollback' ? await rollback(env, w, String(body.sha ?? ''))
      : { ok: false as const, status: 400, error: `unknown op ${body.op}` }
    return NextResponse.json(r, { status: r.ok ? 200 : (r as { status?: number }).status ?? 400 })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 409 })
  }
}
