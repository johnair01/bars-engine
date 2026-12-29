import { getCurrentPlayer } from '@/lib/auth'
import HomesteadHost from './HomesteadHost'

export const dynamic = 'force-dynamic'

export default async function HomesteadPage() {
  const player = await getCurrentPlayer()
  if (!player) return <main><h1>Your Homestead</h1><p>Sign in to tend your own plots.</p><a href="/login">Sign in</a></main>
  return <HomesteadHost />
}
