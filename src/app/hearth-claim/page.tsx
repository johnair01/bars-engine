import type { Metadata } from 'next'
import { getCurrentPlayer } from '@/lib/auth'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { ClaimForm } from './ClaimForm'

/**
 * @route GET /hearth-claim
 * @page /hearth-claim
 * @entity CAMPAIGN
 * @description Where a First Hearth guest turns their recipe BAR into a real BAR. The live page links here with ?code=<return code>.
 *   A signed-in player taps Claim and POST /api/patreon-demo/claim makes one CustomBar for the Patreon goal the guest chose, so the goal bars count it.
 *   A visitor who is not signed in is sent to /login and returns here with the code kept.
 * @permissions public page; the claim itself needs a signed-in player
 * @searchParams code:string (optional) - the 12-character return code
 * @agentDiscoverable false
 */
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Claim your recipe BAR', robots: { index: false } }

export default async function HearthClaimPage({ searchParams }: { searchParams?: Promise<{ code?: string }> }) {
  const sp = (await searchParams) ?? {}
  const code = typeof sp.code === 'string' && GUEST_ID_RE.test(sp.code) ? sp.code : ''
  const player = await getCurrentPlayer()
  return (
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-6 py-12">
      <div className="max-w-md w-full">
        <h1 className="text-2xl font-bold">Claim your recipe BAR</h1>
        <p className="text-zinc-300 mt-4 leading-relaxed">
          The hall you raised and wrote down is a BAR. Claim it with your return code and it counts toward the Patreon goal you chose.
        </p>
        <ClaimForm initialCode={code} signedIn={!!player} />
      </div>
    </main>
  )
}
