import type { Metadata } from 'next'
import Link from 'next/link'
import { getCurrentPlayer } from '@/lib/auth'
import { GIFT_SUGGESTED_CENTS, GIFT_MIN_CENTS, SESSION_TIERS_CENTS } from '@/lib/coaching/gift-card'
import { GiveGiftForm } from './GiveGiftForm'

export const metadata: Metadata = {
  title: 'Give a coaching session — Mastering Allyship',
  description: 'Give someone one 90-minute coaching session with Wendell. You pay what feels right.',
  robots: { index: false },
}

/**
 * @page /coaching/gift
 * @entity CAMPAIGN
 * @description The in-game coaching gift card: a player pays what feels right and gives one
 *   90-minute session to someone else, who opens it at /coaching/gift/open. Wendell, 2026-12-08:
 *   Stripe inside the game, Gumroad outside it. Runs as practice (no money moves) until a Stripe
 *   checkout is wired; kept off menus until he has played it.
 * @permissions authenticated
 * @relationships /coaching/gift/open, /redeem, src/lib/coaching/gift-card.ts, src/actions/coaching-gift.ts
 * @dimensions WHO:player, WHAT:offer, WHERE:coaching, ENERGY:show_up
 * @example /coaching/gift
 * @agentDiscoverable false
 */
export default async function CoachingGiftPage() {
  const player = await getCurrentPlayer()

  return (
    <main className="min-h-screen bg-[#0a0908] px-4 py-12">
      <div className="mx-auto flex max-w-md flex-col gap-8">
        <header className="space-y-3 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300">Practice run</p>
          <h1 className="text-3xl font-bold text-[#e8e6e0]">Give someone a coaching session</h1>
          <p className="text-sm leading-relaxed text-[#a09e98]">
            You can give someone one 90-minute coaching session with Wendell. You pay what feels right, and they
            get the same session every client gets, whatever you paid.
          </p>
          <p className="text-sm leading-relaxed text-[#a09e98]">
            This is a practice run. No money moves, and the gift you make opens a practice booking step, not a real
            session.
          </p>
        </header>

        {player ? (
          <GiveGiftForm
            suggestedDollars={GIFT_SUGGESTED_CENTS / 100}
            minDollars={GIFT_MIN_CENTS / 100}
            tiers={SESSION_TIERS_CENTS.map((c) => c / 100)}
          />
        ) : (
          <div className="space-y-3 text-center">
            <p className="text-sm text-[#a09e98]">Sign in to give a session.</p>
            <Link
              href={`/login?callbackUrl=${encodeURIComponent('/coaching/gift')}`}
              className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500"
            >
              Sign in
            </Link>
          </div>
        )}
      </div>
    </main>
  )
}
