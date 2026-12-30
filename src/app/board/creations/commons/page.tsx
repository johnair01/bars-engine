import { getCurrentPlayer } from '@/lib/auth'
import CommonsAdventureHost from './CommonsAdventureHost'

export const dynamic = 'force-dynamic'

export default async function CommonsAdventurePage({
  searchParams,
}: {
  searchParams: Promise<{ playtest?: string | string[]; workbench?: string | string[] }>
}) {
  const player = await getCurrentPlayer()
  if (!player) return <main style={{ padding: 32, fontFamily: 'Georgia, serif' }}><h1>The Commons</h1><p>Sign in to keep your creation in personal inventory.</p><a href="/login">Sign in</a></main>
  const { playtest, workbench } = await searchParams
  return <CommonsAdventureHost playtest={playtest === '1'} workbench={workbench === '1'} />
}
