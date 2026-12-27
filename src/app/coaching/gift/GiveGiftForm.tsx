'use client'

import { useState, useTransition } from 'react'
import { giveCoachingGift, type GiveResult } from '@/actions/coaching-gift'
import { elementCssVars, altitudeCssVars } from '@/lib/ui/card-tokens'
import { formatCents, NOTE_MAX } from '@/lib/coaching/gift-card'

const field =
  'min-h-11 w-full rounded-xl border border-zinc-700 bg-[#111110] px-4 text-[#e8e6e0] placeholder:text-zinc-600 focus:border-purple-500 focus:outline-none'
const label = 'mb-2 block text-[11px] font-bold uppercase tracking-wide text-zinc-400'

export function GiveGiftForm({
  suggestedDollars,
  minDollars,
  tiers,
}: {
  suggestedDollars: number
  minDollars: number
  tiers: number[]
}) {
  const [amount, setAmount] = useState(String(suggestedDollars))
  const [toName, setToName] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<GiveResult | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, startTransition] = useTransition()

  if (result?.ok) {
    const link =
      typeof window !== 'undefined'
        ? `${window.location.origin}/coaching/gift/open?code=${encodeURIComponent(result.code)}`
        : `/coaching/gift/open?code=${result.code}`
    return (
      <section className="flex flex-col gap-5">
        <div
          className="cultivation-card cultivation-card-enter space-y-3 p-6 text-center"
          style={{ ...elementCssVars('earth'), ...altitudeCssVars('satisfied') }}
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300">Gift made</p>
          <p className="text-2xl font-bold text-[#e8e6e0]">One session for {result.toName}</p>
          <p className="text-sm text-[#a09e98]">
            You gave {formatCents(result.amountCents)} in practice. No money moved.
          </p>
          <p className="font-bold tracking-widest text-[#e8e6e0]">{result.code}</p>
        </div>
        <p className="text-sm leading-relaxed text-[#a09e98]">
          Send this link to {result.toName}. When they open it, they see your note and claim the session.
        </p>
        <p className="break-all rounded-xl border border-zinc-700 bg-[#111110] p-3 text-sm text-[#e8e6e0]">{link}</p>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => setCopied(true))
          }}
          className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {copied ? 'Copied' : 'Copy the link'}
        </button>
        <button
          type="button"
          onClick={() => {
            setResult(null)
            setToName('')
            setNote('')
            setCopied(false)
          }}
          className="min-h-11 text-sm text-[#a09e98] underline-offset-2 hover:underline"
        >
          Give another session
        </button>
      </section>
    )
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (pending) return
        startTransition(async () => setResult(await giveCoachingGift({ amount, toName, note })))
      }}
    >
      <label className="block">
        <span className={label}>Who it is for</span>
        <input
          className={field}
          value={toName}
          onChange={(e) => setToName(e.target.value)}
          placeholder="Their name"
          autoComplete="off"
        />
      </label>

      <label className="block">
        <span className={label}>A note for them (optional)</span>
        <textarea
          className={`${field} min-h-24 py-3`}
          value={note}
          maxLength={NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why you thought of them"
        />
      </label>

      <label className="block">
        <span className={label}>Pay what feels right (dollars)</span>
        <input
          className={field}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
        />
        <span className="mt-2 block text-xs text-[#a09e98]">
          Sessions run {tiers.map((t) => `$${t}`).join(', ')}. The suggested gift is ${suggestedDollars}, and the
          smallest is ${minDollars}.
        </span>
      </label>

      {result && !result.ok && <p className="text-sm text-red-300">{result.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="flex min-h-11 w-full items-center justify-center rounded-xl bg-purple-600 px-4 font-bold text-white hover:bg-purple-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
      >
        {pending ? 'Making the gift…' : 'Give the session (practice, no charge)'}
      </button>
    </form>
  )
}
