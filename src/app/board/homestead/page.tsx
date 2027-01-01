import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { readHomesteadEntrance } from '@/lib/between/farm-store'
import HomesteadHost from './HomesteadHost'

export const dynamic = 'force-dynamic'

export default async function HomesteadPage({ searchParams }: { searchParams: Promise<{ barId?: string; entrance?: string }> }) {
  const player = await getCurrentPlayer()
  if (!player) return <main><h1>Your Homestead</h1><p>Sign in to tend your own plots.</p><a href="/login">Sign in</a></main>
  const { barId, entrance } = await searchParams
  const restoreBarId = typeof barId === 'string' && /^c[a-z0-9]{24}$/.test(barId) ? barId : undefined
  // GET remains read-only, even on a fresh account. Only the explicit entrance
  // form below registers the signed-in owner's home and starter saved soil.
  const status = await readHomesteadEntrance(db, player.id).catch(() => null)
  if (status?.status === 'ready') return <HomesteadHost restoreBarId={restoreBarId} />
  if (!status || status.status === 'blocked') {
    return <main><h1>Your Homestead</h1><p>{status ? 'Your Homestead entrance needs reconciliation. Your land remains as it was.' : 'Your Homestead is temporarily unavailable. Please try again.'}</p><a href="/board/creations/commons">Return to Commons</a></main>
  }
  return <main>
    <h1>Your Homestead</h1>
    <p>{status.status === 'needs-home' ? 'Your own land awaits. Open your Homestead to create your private home and empty starter soil.' : 'Your home is here. Open your Homestead to prepare your empty starter soil.'}</p>
    {entrance === 'retry' && <p role="status">Try opening your Homestead again.</p>}
    <form method="post" action="/board/homestead/enter">
      {restoreBarId && <input type="hidden" name="barId" value={restoreBarId} />}
      <button type="submit">Open my Homestead</button>
    </form>
    <a href="/board/creations/commons">Return to Commons</a>
  </main>
}
