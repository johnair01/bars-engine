'use client'

import { useCallback, useEffect, useState } from 'react'

type MoveKey = 'wakeUp' | 'openUp' | 'cleanUp' | 'growUp' | 'showUp'
const MOVE_LABEL: Record<MoveKey, string> = { wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up' }

type State = {
  offer: { sign: string; moves: Record<MoveKey, string[]>; returnLines: string[]; keep: { barTitle: string; achievement: string; line: string } } | null
  accepted: boolean
  noteBarId: string | null
  achievement?: string | null
  signedIn: boolean
  finishCharacter: boolean
}

const DRAFT_KEY = (elder: string) => `elder-note-draft:${elder}`

function readDraft(elder: string) {
  try {
    return window.localStorage.getItem(DRAFT_KEY(elder)) ?? ''
  } catch {
    return ''
  }
}
function writeDraft(elder: string, text: string) {
  try {
    if (text) window.localStorage.setItem(DRAFT_KEY(elder), text)
    else window.localStorage.removeItem(DRAFT_KEY(elder))
  } catch {
    /* the note still works without storage */
  }
}

export default function ElderQuestPanel({ elder, from }: { elder: string; from: 'elder' | 'quests' }) {
  const [state, setState] = useState<State | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    const r = await fetch(`/api/wa/elder-quest?elder=${elder}`, { cache: 'no-store' })
    if (r.ok) setState(await r.json())
  }, [elder])

  useEffect(() => {
    let live = true
    fetch(`/api/wa/elder-quest?elder=${elder}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!live) return
        if (s) setState(s)
        setNote(readDraft(elder))
      })
    return () => {
      live = false
    }
  }, [elder])

  const close = () => {
    // The map listens for this and closes the panel; outside a frame there is nothing to close.
    window.parent?.postMessage({ type: 'elder-quest:close' }, '*')
  }

  const accept = async () => {
    setBusy(true)
    const r = await fetch('/api/wa/elder-quest/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ elder }),
    })
    setBusy(false)
    if (r.status === 401) {
      // A guest may accept and walk on; the offer stays open and nothing is asked of them (FR-014).
      close()
      return
    }
    await load()
  }

  const save = async () => {
    writeDraft(elder, note)
    if (!state?.signedIn) {
      window.location.href = `/login?returnTo=${encodeURIComponent(`/wa/elder-quest?from=${from}`)}`
      return
    }
    setBusy(true)
    const r = await fetch('/api/wa/elder-quest/note', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ elder, text: note }),
    })
    setBusy(false)
    if (r.ok) {
      writeDraft(elder, '')
      setSaved(true)
      await load()
    } else {
      setNotice('That did not save. Your words are still here.')
    }
  }

  if (!state) return <main className="eq"><style>{css}</style><p className="eq-muted">One moment.</p></main>
  if (!state.offer) {
    return (
      <main className="eq"><style>{css}</style>
        <p className="eq-muted">The Elder has no practice to hand over today.</p>
        <button className="eq-ghost" onClick={close}>Walk on</button>
      </main>
    )
  }

  const { offer } = state
  const kept = saved || !!state.noteBarId
  return (
    <main className="eq">
      <style>{css}</style>
      <p className="eq-kicker">{from === 'quests' ? 'Your quests' : 'Gate Court'}</p>
      <h1 className="eq-title">{offer.sign}</h1>

      {!state.accepted && (
        <>
          <Moves offer={offer} keys={['wakeUp', 'openUp']} />
          <div className="eq-actions">
            <button className="eq-primary" onClick={accept} disabled={busy}>Teach me</button>
            <button className="eq-ghost" onClick={close}>Not today</button>
          </div>
        </>
      )}

      {state.accepted && !kept && (
        <>
          <Moves offer={offer} keys={['cleanUp', 'growUp', 'showUp']} />
          <ul className="eq-lines eq-return">{offer.returnLines.map((l) => <li key={l}>{l}</li>)}</ul>
          <label className="eq-label" htmlFor="eq-note">Write what changed</label>
          <textarea
            id="eq-note"
            className="eq-note"
            rows={5}
            value={note}
            onChange={(e) => { setNote(e.target.value); writeDraft(elder, e.target.value) }}
          />
          {notice && <p className="eq-muted" role="status">{notice}</p>}
          <div className="eq-actions">
            <button className="eq-primary" onClick={save} disabled={busy || !note.trim()}>
              {state.signedIn ? 'Keep it' : 'Sign in to keep it'}
            </button>
            <button className="eq-ghost" onClick={close}>Skip</button>
          </div>
        </>
      )}

      {kept && (
        <>
          <div className="eq-seal" role="status">
            <span className="eq-seal-mark" aria-hidden="true">★</span>
            <p className="eq-seal-name">{offer.keep.achievement}</p>
            <p className="eq-kept">{offer.keep.line}</p>
            <p className="eq-seal-bar">Kept as a BAR: {offer.keep.barTitle}</p>
          </div>
          <div className="eq-actions"><button className="eq-ghost" onClick={close}>Walk on</button></div>
        </>
      )}

      {state.finishCharacter && (
        <p className="eq-finish">
          Your character is half-written. <a href="/character-creator">Finish it when you like.</a>
        </p>
      )}
    </main>
  )
}

function Moves({ offer, keys }: { offer: NonNullable<State['offer']>; keys: MoveKey[] }) {
  return (
    <div className="eq-moves">
      {keys.map((k) => (
        <section key={k} className={`eq-move eq-move-${k}`}>
          <h2 className="eq-move-tag">{MOVE_LABEL[k]}</h2>
          <ul className="eq-lines">{offer.moves[k].map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      ))}
    </div>
  )
}

const css = `
.eq{min-height:100vh;box-sizing:border-box;padding:24px 16px 32px;background:#0a0908;color:#efe6d2;font-family:ui-rounded,Nunito,system-ui,sans-serif;max-width:520px;margin:0 auto}
.eq-kicker{margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#d4a017}
.eq-title{margin:0 0 16px;font-size:26px;line-height:1.2;color:#f6efdc}
.eq-lines{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:8px;font-size:17px;line-height:1.4}
.eq-actions{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.eq-primary,.eq-ghost{min-height:48px;border-radius:10px;font-size:16px;font-family:inherit;cursor:pointer}
.eq-primary{background:#d4a017;color:#0a0908;border:0;font-weight:700}
.eq-ghost{background:transparent;color:#efe6d2;border:1px solid #6b5a3a}
.eq-primary:disabled{opacity:.5;cursor:default}
.eq-label{display:block;margin:4px 0 6px;font-size:15px;color:#d4a017}
.eq-note{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #6b5a3a;background:#15110d;color:#f6efdc;font:inherit;font-size:16px;line-height:1.45}
.eq-moves{display:grid;gap:14px;margin:0 0 16px}
.eq-move{margin:0;padding:12px 14px;border-radius:10px;background:#15110d;border:1px solid #2a2218}
.eq-move-showUp{background:#1d160d;border-color:#6b5a3a}
.eq-move-tag{margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:#d4a017}
.eq-move .eq-lines{margin:0;font-size:16px}
.eq-return{color:#e2d8c2}
.eq-act{margin:0 0 16px;padding:12px 14px;border-radius:10px;background:#1d160d;border:1px solid #6b5a3a;font-size:17px;line-height:1.4;color:#f6efdc}
.eq-act-tag{display:block;margin-bottom:4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#d4a017}
.eq-seal{margin:8px 0 12px;padding:20px 16px;border-radius:14px;text-align:center;background:radial-gradient(circle at 50% 0%,#3a2a0c,#15110d 70%);border:1px solid #d4a017}
.eq-seal-mark{display:block;font-size:34px;line-height:1;color:#d4a017}
.eq-seal-name{margin:8px 0 4px;font-size:26px;font-weight:700;color:#f6efdc}
.eq-seal-bar{margin:12px 0 0;font-size:14px;color:#bfb39a}
.eq-kept{margin:0;font-size:18px;color:#f6efdc}
.eq-muted{color:#bfb39a}
.eq-finish{margin-top:24px;padding-top:12px;border-top:1px solid #2a2218;font-size:14px;color:#bfb39a}
.eq-finish a{color:#d4a017}
`
