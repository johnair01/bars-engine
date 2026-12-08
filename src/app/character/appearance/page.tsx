import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentPlayer } from '@/lib/auth'
import { characterBodies, createAppearance, parseAppearance } from '@/lib/character-appearance'
import { AppearanceEditor } from './AppearanceEditor'

export default async function CharacterAppearancePage({
  searchParams,
}: {
  searchParams: Promise<{ courtyard?: string }>
}) {
  const player = await getCurrentPlayer()
  if (!player) redirect('/login?returnTo=/character/appearance')
  const { courtyard } = await searchParams
  const initial = parseAppearance(player.appearance3d) ?? createAppearance(characterBodies[0], player.name)
  return <main className="mx-auto max-w-xl space-y-5 p-6">
    <Link className="underline" href="/character/create">Character editor</Link>
    <h1 className="text-2xl font-semibold">3D appearance</h1>
    <AppearanceEditor initial={initial} />
    <form action="/character/appearance/courtyard" method="get">
      <button className="rounded border border-zinc-500 px-3 py-2" type="submit">
        Enter courtyard with saved appearance
      </button>
    </form>
    {courtyard === 'save-first' && <p role="status">Save your appearance before entering the courtyard.</p>}
  </main>
}
