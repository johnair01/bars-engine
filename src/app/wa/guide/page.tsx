'use client'

/**
 * The village guide panel over the WorkAdventure dojo map (look pg-guide-look-1, answer A). The map script opens it
 * with ?guide=yun|garden|board and ?waToken=<jwt>. One panel, three guides: Yun captures a stuck sentence as a real BAR
 * and names its move, the garden keeper plants and tends BARs toward the Patreon campaign, and the board guide gives
 * a quest whose BAR lands in the hand. Every line here is an agent draft, not Wendell's words.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { GuideState } from '@/lib/wa/guide'
import { PATREON_GOALS } from '@/lib/patreon-goals/tally'
import { LOOP_CAST, isLoopStop, type LoopStop } from '@/lib/wa/loop-cast'

// Every speaker comes from the sect's NPC list (loop-cast.ts), and every one of them lets the player make a BAR and
// grow the BARs they hold (Wendell, 2026-12-11). The speaker's own part comes first; the other two follow below it.
type Guide = LoopStop
type Part = 'make' | 'grow' | 'quest'
const ORDER: Record<Guide, Part[]> = {
  yun: ['make', 'grow', 'quest'],
  elder: ['make', 'grow', 'quest'],
  garden: ['grow', 'make', 'quest'],
  board: ['quest', 'make', 'grow'],
}
const PART_TITLE: Record<Part, string> = { make: 'Make a BAR', grow: 'Grow your BARs', quest: 'Turn a BAR into a quest' }

/** Cut at a word boundary with an ellipsis, never mid-word. */
function clip(t: string, n: number): string {
  if (t.length <= n) return t
  const cut = t.slice(0, n)
  const at = cut.lastIndexOf(' ')
  return (at > n / 2 ? cut.slice(0, at) : cut).trimEnd() + '…'
}

export default function GuidePanel() {
  const [guide, setGuide] = useState<Guide>('yun')
  const [state, setState] = useState<GuideState | null>(null)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState<string | null>(null)
  const token = useRef('')

  const call = useCallback(async (init?: { action: string; text?: string; barId?: string; goal?: string }) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token.current) headers['x-wa-token'] = token.current
    const r = await fetch('/api/wa/guide', init ? { method: 'POST', headers, body: JSON.stringify(init) } : { headers })
    const j = await r.json().catch(() => ({}))
    if (r.status === 401) setMsg('Sign in to keep your BARs. A guest can look around.')
    else if (!r.ok && j.error) setMsg(String(j.error))
    else if (init) setMsg('')
    if (j.state) setState(j.state)
    else if (!init && r.ok) setState(j)
    return j
  }, [])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    token.current = q.get('waToken') ?? ''
    const g = q.get('guide')
    if (isLoopStop(g)) setGuide(g)
    void call()
  }, [call])

  const act = async (init: { action: string; text?: string; barId?: string; goal?: string }) => {
    setBusy(true)
    const j = await call(init)
    if (j.ok && init.action === 'capture') { setText(''); setMsg('Captured. Take it to the garden to plant it.') }
    if (j.ok && init.action === 'quest') setMsg('Quest: ' + j.quest + ' The quest BAR is in your hand.')
    if (j.ok && init.action === 'plant') { setChoosing(null); setMsg('Planted for ' + (PATREON_GOALS.find((g) => g.key === j.goal)?.title ?? 'the campaign') + '.') }
    if (j.ok && init.action === 'tend') setMsg(j.stage >= 3 ? 'It bloomed. The Patreon campaign grew.' : 'Tended. The campaign grew.')
    // Tell the map frame what happened, so the first-hour path moves on without a reload.
    if (j.ok) { try { window.parent?.postMessage({ source: 'wa-guide', type: init.action }, '*') } catch { /* no parent frame */ } }
    setBusy(false)
  }

  const hand = state?.bars.filter((b) => b.place === 'hand') ?? []
  const plots = state?.bars.filter((b) => b.place === 'plot') ?? []
  const bloomed = state?.bars.filter((b) => b.place === 'bloomed') ?? []
  const btn = 'rounded-md bg-amber-500 px-4 py-3 font-bold text-stone-900 disabled:opacity-40'

  return (
    <main className="min-h-screen bg-stone-950 p-4 text-stone-100" style={{ fontFamily: 'Georgia, serif' }}>
      <h1 className="text-lg font-bold text-amber-400">{LOOP_CAST[guide].called === LOOP_CAST[guide].name ? LOOP_CAST[guide].name : `${LOOP_CAST[guide].name}, ${LOOP_CAST[guide].called}`}</h1>
      <p className="mb-3 text-sm text-stone-400">{LOOP_CAST[guide].name} {LOOP_CAST[guide].role}.</p>
      {state && (
        <p className="mb-3 text-sm text-stone-300">
          Patreon campaign, part of Help Wendell Get His Life Together: {state.campaign.total} of {state.campaign.goal} growth
          from everyone, {state.campaign.mine} from you.
        </p>
      )}
      {msg && <p className="mb-3 rounded border border-amber-500 p-2 text-sm">{msg}</p>}

      {ORDER[guide].map((part, i) => (
        <div key={part} className={i ? 'mt-6 border-t border-stone-700 pt-4' : ''}>
          {i > 0 && <h2 className="mb-2 font-bold text-amber-300">{PART_TITLE[part]}</h2>}
          {part === 'make' && (
        <section>
          <p className="mb-2">Every walker arrives carrying something stuck. Say it in one line. That is your BAR.</p>
          <input value={text} maxLength={280} onChange={(e) => setText(e.target.value)} placeholder="Something I keep putting off…"
            className="mb-2 w-full rounded border border-violet-400 bg-stone-900 p-3" />
          <button className={btn} disabled={busy || !text.trim()} onClick={() => act({ action: 'capture', text })}>Capture it</button>
          {hand.map((b) => <p key={b.id} className="mt-3 text-sm">“{b.text}” reads as <b>{b.moveLabel}</b>.</p>)}
        </section>
      )}

      {part === 'grow' && (
        <section>
          <p className="mb-2">Plots free: {state?.plotsFree ?? 0}. Each tending grows the campaign, once a day per BAR.</p>
          {state && (
            <p className="mb-2 text-sm text-stone-300">{state.campaign.goals.map((g) => `${g.title} ${g.planted}`).join(' · ')}</p>
          )}
          {hand.map((b) => (
            <div key={b.id} className="mb-2">
              {choosing === b.id ? (
                <div>
                  <p className="mb-2">Which Patreon goal does this serve?</p>
                  <blockquote className="mb-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-stone-500 pl-3 text-sm text-stone-300">{b.text}</blockquote>
                  {PATREON_GOALS.map((g) => (
                    <button key={g.key} className={btn + ' mb-2 mr-2'} disabled={busy} onClick={() => act({ action: 'plant', barId: b.id, goal: g.key })}>{g.title}</button>
                  ))}
                  <button className={btn + ' mb-2'} onClick={() => setChoosing(null)}>Back</button>
                </div>
              ) : (
                <button className={btn} disabled={busy || !state?.plotsFree} onClick={() => setChoosing(b.id)}>Plant “{clip(b.text, 28)}”</button>
              )}
            </div>
          ))}
          {plots.map((b) => (
            <div key={b.id} className="mb-2"><button className={btn} disabled={busy || !b.canTend} onClick={() => act({ action: 'tend', barId: b.id })}>
              Tend “{clip(b.text, 22)}” ({b.stage}/3){b.canTend ? '' : ' · tended today'}</button></div>
          ))}
          {!hand.length && !plots.length && <p className="text-sm text-stone-400">Nothing to plant yet. Make a BAR first.</p>}
          {bloomed.length > 0 && <p className="mt-3 text-sm">Bloomed: {bloomed.length}.</p>}
          {state?.chapter1Url && (
            <p className="mt-4"><a className={btn + ' inline-block'} href={state.chapter1Url} target="_blank" rel="noreferrer">Open the Chapter 1 demo</a></p>
          )}
        </section>
      )}

      {part === 'quest' && (
        <section>
          <p className="mb-2">{guide === 'board' ? 'I give' : 'Gavarend Gaelith gives'} one quest a day against a BAR you already hold.</p>
          {state?.questToday && <p className="text-sm text-stone-400">You took today’s quest already.</p>}
          {hand.filter((b) => b.kind === 'stuck').map((b) => (
            <div key={b.id} className="mb-2"><button className={btn} disabled={busy || !!state?.questToday} onClick={() => act({ action: 'quest', barId: b.id })}>Quest for “{clip(b.text, 28)}”</button></div>
          ))}
          {!hand.length && <p className="text-sm text-stone-400">No BAR in hand yet. Make one above or below.</p>}
        </section>
      )}
        </div>
      ))}
      <p className="mt-6 text-xs italic text-stone-500">Draft lines, written by an agent, not Wendell’s words.</p>
    </main>
  )
}
