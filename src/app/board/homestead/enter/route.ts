import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { initializeOwnerHomestead } from '@/lib/between/farm-store'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }
const refuse = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore })

/** Only the signed-in owner's explicit same-origin entrance form may register a home/empty soil. */
export async function POST(req: Request) {
  if (req.headers.get('origin') !== new URL(req.url).origin) return refuse('This entrance form came from another site.', 403)
  const player = await getCurrentPlayer()
  if (!player) return refuse('Sign in to enter your Homestead.', 401)
  const form = await req.formData().catch(() => null)
  // No caller-chosen player, home, source, slot or placement inputs.
  if (!form || [...form.keys()].some(k => k !== 'barId') || form.getAll('barId').length > 1) return refuse('Only an entrance is allowed.', 400)
  const barId = form.get('barId')
  const target = new URL('/board/homestead', req.url)
  if (typeof barId === 'string' && /^c[a-z0-9]{24}$/.test(barId)) target.searchParams.set('barId', barId)
  try {
    const result = await initializeOwnerHomestead(db, player.id)
    if (result.status !== 'ready') target.searchParams.set('entrance', 'blocked')
  } catch {
    target.searchParams.set('entrance', 'retry')
  }
  return NextResponse.redirect(target, { status: 303, headers: noStore })
}
