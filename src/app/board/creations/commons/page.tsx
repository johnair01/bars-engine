import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { readCharacter } from '@/lib/commons/character-saves'
import { entryFor } from '@/app/commons/entry'
import CommonsAdventureHost from './CommonsAdventureHost'

export const dynamic = 'force-dynamic'

export default async function CommonsAdventurePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const player = await getCurrentPlayer()
  if (!player) return <main style={{ padding: 32, fontFamily: 'Georgia, serif' }}><h1>The Commons</h1><p>Sign in to keep your creation in personal inventory.</p><a href="/login">Sign in</a></main>
  const query = await searchParams
  const { playtest, workbench } = query
  // A player with no character makes one before the village (src/app/commons/entry.ts). Playtest and workbench stay open for the tools that use them.
  if (playtest !== '1' && workbench !== '1') {
    const go = entryFor({ signedIn: true, hasCharacter: !!(await readCharacter(db, player.id)), query, door: 'village' })
    if (go) redirect(go)
  }
  return <CommonsAdventureHost playtest={playtest === '1'} workbench={workbench === '1'} />
}
