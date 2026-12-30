import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import HomesteadHost from './HomesteadHost'

export const dynamic = 'force-dynamic'

export default async function HomesteadPage({ searchParams }: { searchParams: Promise<{ barId?: string }> }) {
  const player = await getCurrentPlayer()
  if (!player) return <main><h1>Your Homestead</h1><p>Sign in to tend your own plots.</p><a href="/login">Sign in</a></main>
  // A unique owner home is the minimum entrance anchor. It is not a physical
  // scene/plot authority; planting remains gated until that binding exists.
  const homes = await db.betweenGarden.findMany({
    where: { startedById: player.id, data: { path: ['kind'], equals: 'home' } },
    select: { id: true }, take: 2,
  })
  if (homes.length !== 1) return <main><h1>Your Homestead</h1><p>Your account needs one registered Homestead entrance.</p><a href="/board/creations/commons">Return to Commons</a></main>
  const { barId } = await searchParams
  return <HomesteadHost restoreBarId={typeof barId === 'string' && /^c[a-z0-9]{24}$/.test(barId) ? barId : undefined} />
}
