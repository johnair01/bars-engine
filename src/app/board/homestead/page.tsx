import { getCurrentPlayer } from '@/lib/auth'
import HomesteadHost from './HomesteadHost'

export const dynamic = 'force-dynamic'

export default async function HomesteadPage({ searchParams }: { searchParams: Promise<{ barId?: string }> }) {
  const player = await getCurrentPlayer()
  if (!player) return <main><h1>Your Homestead</h1><p>Sign in to tend your own plots.</p><a href="/login">Sign in</a></main>
  const { barId } = await searchParams
  return <HomesteadHost restoreBarId={typeof barId === 'string' && /^c[a-z0-9]{24}$/.test(barId) ? barId : undefined} />
}
