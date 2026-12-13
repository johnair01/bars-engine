import type { Metadata } from 'next'
import Link from 'next/link'
import { openCoachingGift } from '@/actions/coaching-gift'
import { getCurrentPlayer } from '@/lib/auth'
import { OpenGift } from './OpenGift'

export const metadata: Metadata = {
  title: 'A coaching session for you — Mastering Allyship',
  robots: { index: false },
}

type Props = { searchParams: Promise<{ code?: string }> }

/**
 * @page /coaching/gift/open
 * @entity CAMPAIGN
 * @description Where the person given a coaching session opens it: the giver's note, then a claim
 *   that makes the gift theirs (the same redemption code /redeem uses). A practice gift ends at a
 *   practice booking step; a paid one opens the private booking link.
 * @permissions public (claiming needs sign-in)
 * @relationships /coaching/gift, src/actions/coaching-gift.ts
 * @dimensions WHO:player, WHAT:offer, WHERE:coaching, ENERGY:show_up
 * @example /coaching/gift/open?code=MAL-XXXX-XXXX
 * @agentDiscoverable false
 */
export default async function OpenGiftPage({ searchParams }: Props) {
  const { code = '' } = await searchParams
  const player = await getCurrentPlayer()
  const view = code ? await openCoachingGift(code) : null
  const loginHref = `/login?callbackUrl=${encodeURIComponent(`/coaching/gift/open?code=${code}`)}`

  return (
    <main className="min-h-screen bg-[#0a0908] px-4 py-12">
      <div className="mx-auto flex max-w-md flex-col gap-8">
        {!view || !view.ok ? (
          <div className="space-y-3 text-center">
            <h1 className="text-2xl font-bold text-[#e8e6e0]">We could not find that gift</h1>
            <p className="text-sm text-[#a09e98]">
              {view && !view.ok ? view.error : 'This link is missing its gift code.'} Check the link you were sent.
            </p>
          </div>
        ) : (
          <OpenGift initial={view} signedIn={!!player} loginHref={loginHref} />
        )}
        <footer className="text-center text-sm">
          <Link href="/coaching" className="text-purple-400 underline-offset-2 hover:underline">
            About coaching with Wendell
          </Link>
        </footer>
      </div>
    </main>
  )
}
