'use client'

/**
 * CultivationOraclePanel — optional tending of THIS BAR (Garden or Hand/Vault), on the BAR's own page.
 * Rolls one oracle face, offers an invitation, and appends the player's own reflection or lets them decline.
 * Never changes the seed, never mints, never moves the BAR. Server actions: src/actions/bar-cultivation-oracle.ts.
 */

import { useEffect, useState, useTransition } from 'react'
import {
  addCultivationReflection, declineCultivationInvitation, getCultivationOracle, rollCultivationFace, type OracleView,
} from '@/actions/bar-cultivation-oracle'
import { SATISFIED_NAME } from '@/lib/bar-cultivation-oracle/terms'
import type { ElementKey } from '@/lib/quest-grammar/elements'

export function CultivationOraclePanel({ barId }: { barId: string }) {
  const [v, setV] = useState<OracleView | null>(null)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    getCultivationOracle(barId).then((r) => ('error' in r ? setMsg(r.error) : setV(r.view)))
  }, [barId])

  function run(fn: () => ReturnType<typeof rollCultivationFace>, after?: () => void) {
    setMsg(null)
    start(async () => {
      const r = await fn()
      if ('error' in r) return setMsg(r.error)
      setV(r.view)
      after?.()
    })
  }

  if (!v) return msg ? <p className="text-xs text-zinc-500">{msg}</p> : null
  const open = v.pending
  const applied = v.entries.filter((e) => e.status === 'applied')

  return (
    <section data-testid="cultivation-oracle" className="rounded-2xl border border-zinc-800 bg-zinc-950/40 p-4">
      <h2 className="text-sm font-bold text-zinc-200">Tend this BAR</h2>
      <p className="mt-1 text-xs text-zinc-500">
        Optional. Roll an invitation, answer in your own words or decline. Your BAR stays the same one; your words are added beneath it.
      </p>
      {!v.seedIntact && <p className="mt-2 text-xs text-amber-400">This BAR&rsquo;s text changed since you began tending. Your original words below were not touched by the oracle.</p>}

      {v.entries.length > 0 && (
        <ol className="mt-3 space-y-2" aria-label="Tending so far">
          {v.entries.map((e) => (
            <li key={e.rollId} className="rounded-xl border border-zinc-800 p-3 text-sm text-zinc-300">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500">{e.loopMove}{e.status === 'declined' ? ' · declined' : ''}</span>
              {e.reflection && <p className="mt-1 whitespace-pre-wrap">{e.reflection}</p>}
            </li>
          ))}
        </ol>
      )}

      {open ? (
        <div className="mt-3 rounded-xl border border-amber-700/40 p-3">
          <p className="text-[10px] uppercase tracking-widest text-amber-500">
            {open.face.loopMove} · {open.face.grammar.map((g) => SATISFIED_NAME[g as ElementKey]).join(' → ')}
          </p>
          <p className="mt-1 text-sm font-bold text-zinc-100">{open.face.title}</p>
          <p className="mt-1 text-sm text-zinc-300">{open.face.invocation}</p>
          <label htmlFor="oracle-answer" className="mt-3 block text-xs text-zinc-400">{open.question}</label>
          <textarea
            id="oracle-answer"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={2000}
            className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-sm text-white"
          />
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={pending || !text.trim()} onClick={() => run(() => addCultivationReflection(barId, open.rollId, text), () => setText(''))}
              className="min-h-11 flex-1 rounded-xl bg-amber-600 px-4 font-bold text-zinc-950 disabled:opacity-50">Add to BAR</button>
            <button type="button" disabled={pending} onClick={() => run(() => declineCultivationInvitation(barId, open.rollId), () => setText(''))}
              className="min-h-11 flex-1 rounded-xl border border-zinc-700 px-4 text-zinc-300 disabled:opacity-50">Decline invitation</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={pending} onClick={() => run(() => rollCultivationFace(barId))}
          className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl bg-amber-600 px-5 font-bold text-zinc-950 disabled:opacity-50">
          Roll a cultivation move
        </button>
      )}

      {applied.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-zinc-400">Cultivated view</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-zinc-900 p-3 text-xs text-zinc-300">{v.cultivated}</pre>
        </details>
      )}
      {msg && <p role="alert" className="mt-2 text-xs text-red-400">{msg}</p>}
    </section>
  )
}
