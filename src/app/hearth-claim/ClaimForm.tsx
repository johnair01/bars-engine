'use client'

import { useState } from 'react'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'

type Result = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; goal?: string } | { kind: 'none' } | { kind: 'error'; text: string }

export function ClaimForm({ initialCode, signedIn }: { initialCode: string; signedIn: boolean }) {
  const [code, setCode] = useState(initialCode)
  const [res, setRes] = useState<Result>({ kind: 'idle' })
  const valid = GUEST_ID_RE.test(code.trim().toLowerCase())
  const loginHref = '/login?returnTo=' + encodeURIComponent('/hearth-claim' + (valid ? '?code=' + code.trim().toLowerCase() : ''))

  async function claim() {
    setRes({ kind: 'busy' })
    try {
      const r = await fetch('/api/patreon-demo/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest: code.trim().toLowerCase() }) })
      const j = await r.json().catch(() => ({}))
      if (r.status === 401) return setRes({ kind: 'error', text: 'Sign in first, then claim.' })
      if (r.status === 404) return setRes({ kind: 'error', text: 'No save under that code. Check it and try again.' })
      if (r.status === 409) return setRes({ kind: 'error', text: 'That code was already claimed by another player.' })
      if (!r.ok) return setRes({ kind: 'error', text: j.error || 'Could not claim right now. Try again later.' })
      setRes(j.claimed ? { kind: 'done', goal: j.goal } : { kind: 'none' })
    } catch {
      setRes({ kind: 'error', text: 'Could not reach the server. Try again.' })
    }
  }

  return (
    <div className="mt-6">
      <label htmlFor="code" className="block text-sm text-zinc-400">Your return code</label>
      <input id="code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        className="mt-1 w-full rounded-lg bg-zinc-900 border border-zinc-700 px-3 py-3 text-lg tracking-wider" />
      {signedIn ? (
        <button type="button" onClick={claim} disabled={!valid || res.kind === 'busy'}
          className="mt-4 w-full min-h-[48px] rounded-lg bg-amber-500 text-black font-bold disabled:opacity-40">
          {res.kind === 'busy' ? 'Claiming…' : 'Claim my BAR'}
        </button>
      ) : (
        <a href={loginHref} className="mt-4 flex w-full min-h-[48px] items-center justify-center rounded-lg bg-amber-500 text-black font-bold">Sign in to claim</a>
      )}
      {res.kind === 'done' && <p role="status" className="mt-4 text-emerald-300">Claimed. Your recipe BAR now counts toward the Patreon goal you chose.</p>}
      {res.kind === 'none' && <p role="status" className="mt-4 text-zinc-300">That code has no recipe BAR yet. Write your plan down in the hall first.</p>}
      {res.kind === 'error' && <p role="alert" className="mt-4 text-red-300">{res.text}</p>}
    </div>
  )
}
