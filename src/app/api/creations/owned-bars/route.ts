import { eligibleInsight, grantedCards, grantSelect, satchelCard, satchelSelect } from '@/lib/live/satchel-insight'
import { looseBars } from '@/lib/live/bench-bars'
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }

/** Read the signed-in character's native BARs without creating another seed. */
export async function GET() {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers })

  const bars = await db.customBar.findMany({
    where: {
      creatorId: player.id,
      // The Council can author an owned BAR as type "insight". A capture-only
      // filter silently drops the exact source that the character must carry.
      type: { not: 'quest' },
      status: 'active',
      archivedAt: null,
      ...looseBars,
    },
    orderBy: { createdAt: 'desc' },
    select: satchelSelect,
  })

  const grants = await db.satchelInsightGrant.findMany({
    where: {
      recipientId: player.id, revokedAt: null, acceptedAt: { not: null },
      bar: eligibleInsight,
    },
    select: grantSelect,
  })
  return NextResponse.json({ ok: true, bars: [...bars.map(satchelCard), ...grantedCards(grants)] }, { headers })
}
