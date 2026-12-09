'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { claimCoachingGift, type GiftView } from '@/actions/coaching-gift'
import { elementCssVars, altitudeCssVars } from '@/lib/ui/card-tokens'

type View = Extract<GiftView, { ok: true }>

export function OpenGift({ initial, signedIn, loginHref }: { initial: View; signedIn: boolean; loginHref: string }) {
  const [view, setView] = useState<View>(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { gift } = view
  const claimed = view.status === 'redeemed_by_you'

  return (
    <section className="flex flex-col gap-6">
      {view.source === 'practice' && (
        <p className="text-center text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300">Practice run</p>
      )}
      <div
        className={`cultivation-card space-y-4 p-6 text-center ${claimed ? 'cultivation-card-enter' : ''}`}
        style={{ ...elementCssVars('earth'), ...altitudeCssVars(claimed ? 'satisfied' : 'neutral') }}
      >
        <h1 className="text-2xl font-bold text-[#e8e6e0]">
          {gift.fromName || 'Someone'} gave {gift.toName || 'you'} a coaching session
        </h1>
        <p className="text-sm leading-relaxed text-[#a09e98]">
          The gift is one 90-minute session with Wendell on Zoom. You pick the time.
        </p>
        {gift.note && (
          <blockquote className="whitespace-pre-wrap rounded-xl border border-zinc-700 bg-[#111110] p-4 text-left text-[#e8e6e0]">
            {gift.note}
          </blockquote>
        )}
      </div>

      {view.giverIsYou && (
        <p className="text-center text-sm text-[#a09e98]">
          This is the gift you gave. This is what {gift.toName || 'they'} will see when they open your link.
        </p>
      )}

      {view.status === 'redeemed_by_other' && (
        <p className="text-center text-sm text-[#a09e98]">Someone has already opened this gift.</p>
      )}
      {view.status === 'void' && <p className="text-center text-sm text-[#a09e98]">This gift was cancelled.</p>}

      {view.status === 'unredeemed' && !view.giverIsYou && (
        signedIn ? (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const r = await claimCoachingGift(view.code)
                if (r.ok) {
                  setView(r)
                  setError(null)
                } else setError(r.error)
              })
            }
            className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
          >
            {pending ? 'Opening…' : 'Make this gift mine'}
          </button>
        ) : (
          <Link
            href={loginHref}
            className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500"
          >
            Sign in to claim your session
          </Link>
        )
      )}
      {error && <p className="text-center text-sm text-red-300">{error}</p>}

      {claimed &&
        (view.source === 'stripe' && view.bookingUrl ? (
          <a
            href={view.bookingUrl}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500"
          >
            Pick your time
          </a>
        ) : (
          <div className="space-y-2 rounded-xl border border-dashed border-zinc-600 p-4 text-center">
            <p className="font-bold text-[#e8e6e0]">The session is yours</p>
            <p className="text-sm text-[#a09e98]">
              In a paid gift, this is where you would pick your time on Wendell&apos;s calendar. This was a practice
              run, so no session was booked.
            </p>
          </div>
        ))}
    </section>
  )
}
