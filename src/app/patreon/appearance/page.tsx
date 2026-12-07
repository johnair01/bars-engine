import Link from 'next/link'
import { AppearanceEditor } from '@/app/character/appearance/AppearanceEditor'

export default function PatreonAppearancePage() {
  return <main className="mx-auto max-w-xl space-y-5 p-6">
    <Link className="underline" href="/patreon">Patreon village</Link>
    <h1 className="text-2xl font-semibold">Patreon character appearance</h1>
    <AppearanceEditor guest />
  </main>
}
