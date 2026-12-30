import { satchelPermission } from '@/lib/live/satchel-permission'
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { eligibleInsight } from '@/lib/live/satchel-insight'

export const dynamic = 'force-dynamic'
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const deny = (status: number) => reply({ ok: false, error: 'Satchel permission unavailable' }, status)


// Reveal no private contents before the intended recipient accepts.
export async function GET() {
  const player = await getCurrentPlayer()
  if (!player) return deny(401)
  const grants = await db.satchelInsightGrant.findMany({
    where: { recipientId: player.id, revokedAt: null, acceptedAt: null, bar: eligibleInsight },
    select: { id: true, createdAt: true, includePrivatePhotos: true },
  })
  return reply({ ok: true, scope: 'satchel-read', includes: ['title', 'description'], grants })
}

export async function POST(req: Request) {
  if (req.headers.get('origin') !== new URL(req.url).origin) return deny(403)
  const player = await getCurrentPlayer()
  if (!player) return deny(401)
  const body = await req.json().catch(() => null)
  if (body?.action !== 'accept' && body?.action !== 'revoke') return deny(403)
  const result = await satchelPermission(player.id, body)
  return result.ok ? reply(result) : deny(result.status)
}
