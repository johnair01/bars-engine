import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentPlayer } from '@/lib/auth'
import { councilManagerRole, listCouncilAccess } from '@/lib/council/access'
import { publicOrigin } from '@/lib/mcp-oauth'
import { CouncilAccessManager } from '@/components/council/CouncilAccessManager'

export const dynamic = 'force-dynamic'

/** Owner/steward page for granting and revoking Council Board invites. */
export default async function CouncilAccessPage() {
  const player = await getCurrentPlayer()
  if (!player) redirect('/login?returnTo=/board/council/access')
  const role = await councilManagerRole(player.id)
  if (!role) {
    return (
      <main className="min-h-screen bg-black text-white p-6 flex items-center justify-center">
        <div className="max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 space-y-4">
          <h1 className="text-xl font-bold">Council access is managed by the owner and stewards</h1>
          <p className="text-sm text-zinc-400">Signed in as {player.name}. Ask the owner or a steward if you need access changed.</p>
          <Link href="/connect/council" className="text-sm text-purple-300">Back to Council access</Link>
        </div>
      </main>
    )
  }
  const overview = await listCouncilAccess()
  return (
    <main className="min-h-screen bg-black text-white p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">Council Board access</h1>
          <p className="text-sm text-zinc-400">
            Signed in as {player.name} ({role}). Invited members get the read-only Council MCP path.
          </p>
          <Link href="/connect/council" className="text-sm text-purple-300">Open the invite landing page</Link>
        </div>
        <CouncilAccessManager initial={overview} actorRole={role} origin={publicOrigin()} />
      </div>
    </main>
  )
}
