'use client'

/** The work tickets' list, drawn under /board/work: one block per open ticket with its lane, state and brief, and the
 *  steer the page may take. A steer goes to POST /api/work/:id/steer, which allows the board owner's sign-in; a hold and
 *  an unhold go to the same door (a held ticket goes back to ready with unhold, which the move route lets only a lane's
 *  token or the council sign). Every answer is the store's, so the list is re-read after each move rather than patched. */
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

export type Ticket = {
  id: string
  title: string
  lane: string
  lanes: string[]
  state: string
  claimedBy: string | null
  attempts: number
  result: string | null
  createdAt: string
  brief: string
  hold: string
}

const LANES = ['claude', 'freebuff', 'deepai'] as const
const field = 'rounded border border-current/30 bg-transparent px-2 py-1 text-sm'

export function WorkTickets({ tickets }: { tickets: Ticket[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [note, setNote] = useState<string>('')
  const [token, setToken] = useState<string>('')
  const [error, setError] = useState<string>('')

  async function act(id: string, url: string, body: Record<string, unknown>, byToken: boolean) {
    setError('')
    setNote('')
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (byToken) {
      if (!token.trim()) {
        setError('That move needs the council token, which a session sends. Steer instead, or paste it below.')
        return
      }
      headers.Authorization = `Bearer ${token.trim()}`
    }
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
    const answer = await response.json().catch(() => ({}))
    if (!response.ok) {
      setError(answer.error ?? `That move failed (${response.status}).`)
      return
    }
    setNote(`${id} is ${answer.ticket?.state ?? 'moved'}.`)
    start(() => router.refresh())
  }

  if (!tickets.length) {
    return <p className="text-sm text-zinc-400">The lanes hold no open ticket; every ticket is done or the store is empty.</p>
  }

  return (
    <div className="space-y-4">
      <label className="block text-sm">
        Council token, only for the moves the sign-in cannot sign (claim, done, close, unhold)
        <input value={token} onChange={(event) => setToken(event.target.value)} type="password"
          autoComplete="off" className={`${field} mt-1 w-full`} placeholder="COUNCIL_MENU_TOKEN" />
      </label>
      {note && <p className="text-sm text-emerald-400">{note}</p>}
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
      {tickets.map((t) => (
        <section key={t.id} className="space-y-2 rounded border border-current/30 p-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-xs uppercase tracking-wide text-zinc-500">{t.lane}</span>
            <span className="text-xs text-zinc-400">{t.state}</span>
            {t.claimedBy && <span className="text-xs text-zinc-500">claimed by {t.claimedBy}</span>}
            {t.attempts > 0 && <span className="text-xs text-zinc-500">{t.attempts} attempt(s)</span>}
            <span className="text-xs text-zinc-600">{t.id}</span>
          </div>
          <h2 className="text-lg font-medium">{t.title}</h2>
          {t.brief && (
            <details>
              <summary className="cursor-pointer text-sm text-zinc-400">The brief</summary>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-300">{t.brief}</p>
            </details>
          )}
          {t.hold && <p className="text-sm text-amber-400">Held: {t.hold}</p>}
          {t.result && <p className="break-words text-sm text-zinc-400">Result: {t.result}</p>}
          {t.state !== 'held' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-zinc-400">Steer to</span>
              {LANES.map((lane) => (
                <button key={lane} type="button" disabled={pending} className="rounded bg-violet-700 px-3 py-1 text-sm text-white disabled:opacity-50"
                  onClick={() => act(t.id, `/api/work/${t.id}/steer`, { lane }, false)}>
                  {lane}
                </button>
              ))}
              <button type="button" disabled={pending} className="rounded border border-current/30 px-3 py-1 text-sm disabled:opacity-50"
                onClick={() => act(t.id, `/api/work/${t.id}/steer`, { lane: 'hold' }, false)}>
                Hold
              </button>
            </div>
          )}
          {t.state === 'held' && (
            <button type="button" disabled={pending} className="rounded border border-current/30 px-3 py-1 text-sm disabled:opacity-50"
              onClick={() => act(t.id, `/api/work/${t.id}/unhold`, {}, true)}>
              Unhold (back to ready)
            </button>
          )}
        </section>
      ))}
    </div>
  )
}
