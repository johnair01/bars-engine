import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import CreationBook from './CreationBook'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const player = await getCurrentPlayer()
  if (!player) return <main style={{ padding: 32, fontFamily: 'Georgia, serif' }}><h1>Your creations</h1><p>Sign in to carry your creations.</p><a href="/login">Sign in</a></main>
  const bars = await db.customBar.findMany({ where: { creatorId: player.id, status: 'active' }, select: { id: true, title: true }, orderBy: { createdAt: 'desc' }, take: 60 })
  return <CreationBook bars={bars} />
}
