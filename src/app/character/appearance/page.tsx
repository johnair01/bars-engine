import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentPlayer } from '@/lib/auth'
import { characterBodies, createAppearance, parseAppearance } from '@/lib/character-appearance'
import { AppearanceEditor } from './AppearanceEditor'

export default async function CharacterAppearancePage() {
  const player = await getCurrentPlayer()
  if (!player) redirect('/login')
  const initial = parseAppearance(player.appearance3d) ?? createAppearance(characterBodies[0], player.name)
  return <main className="mx-auto max-w-xl space-y-5 p-6">
    <Link className="underline" href="/character/create">Character editor</Link>
    <h1 className="text-2xl font-semibold">3D appearance</h1>
    <AppearanceEditor initial={initial} />
  </main>
}
