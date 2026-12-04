'use client'

/**
 * The Elder's panel over the WorkAdventure map (FR-002, FR-008, FR-015, FR-016,
 * FR-017, FR-018, FR-019). Opened by the map script with `?waToken=<jwt>` when
 * the player is signed in. The offer card is a Calrunian card (translation grammar: a sign and five moves,
 * no book in the player's view), "Teach me" and "Not today"; after Accept a
 * "Write what changed" box waits, here and at the Elder (FR-016, both places).
 * A guest's note is held in this browser through sign-in and saved on return
 * (FR-017); skip is always available (FR-018); the character prompt is one top
 * line, panel only (FR-019, `ebq-character-prompt-1` B). The panel closes back
 * to the map with no navigation away (FR-002).
 */
import Link from 'next/link'
import { useCallback, useEffect, useRef, useState } from 'react'

type Offer = {
  questId: string
  title: string
  sectLines: string[]
  writtenAheadLine: string
  card: {
    sign: string
    moves: { wakeUp: string[]; openUp: string[]; cleanUp: string[]; growUp: string[]; showUp: string[] }
    return: string[]
    keep: { barTitle: string; achievement: string; line: string }
  }
  placeholderLines: boolean
}
type State = {
  elder: string
  offer: Offer | null
  accepted: boolean
  noted: boolean
  characterIncomplete: boolean
  authenticated: boolean
}

const HOLD_KEY = 'ebq_pending_note'
const HOLD_REQUEST_KEY = 'ebq_pending_note_request'
const ELDER = 'elder-shaman'

/** The panel's own claim list: what this player keeps from the Elder (FR-016, both places). */
const HOLD_ACCEPT_KEY = 'ebq_accepted_guest'

export default function ElderQuestPanel() {
  const [state, setState] = useState<State | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const tokenRef = useRef<string>('')
  const noteRequest = useRef<{ text: string; id: string } | null>(null)

  const headers = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' }
    if (tokenRef.current) h['x-wa-token'] = tokenRef.current
    return h
  }, [])

  const saveNote = useCallback(async (text: string): Promise<'saved' | 'sign-in' | 'failed'> => {
    if (noteRequest.current?.text !== text) {
      let pending: { text: string; id: string } | null = null
      try { pending = JSON.parse(sessionStorage.getItem(HOLD_REQUEST_KEY) ?? 'null') } catch { /* start a new request */ }
      noteRequest.current = pending?.text === text && typeof pending.id === 'string' ? pending : { text, id: crypto.randomUUID() }
    }
    try { sessionStorage.setItem(HOLD_REQUEST_KEY, JSON.stringify(noteRequest.current)) } catch { /* retry stays stable while this panel is open */ }
    let r: Response
    try {
      r = await fetch('/api/wa/elder-quest/note', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ elder: ELDER, text, requestId: noteRequest.current.id }),
      })
    } catch { setSaveError('The note did not land. Try again.'); return 'failed' }
    if (r.status === 401) return 'sign-in'
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setSaveError(String(j.error ?? 'The note did not land. Try again.')); return 'failed' }
    setSaved(true)
    try { localStorage.removeItem(HOLD_KEY); sessionStorage.removeItem(HOLD_REQUEST_KEY) } catch { /* private mode: nothing held */ }
    return 'saved'
  }, [headers])

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    tokenRef.current = sp.get('waToken') ?? ''
    const guestAccepted = (() => { try { return localStorage.getItem(HOLD_ACCEPT_KEY) === '1' } catch { return false } })()
    ;(async () => {
      const r = await fetch(`/api/wa/elder-quest?elder=${ELDER}`, { headers: headers() })
      if (!r.ok) { setLoadError(true); return }
      const j = (await r.json()) as State
      setState(j)
      setAccepted(j.accepted || guestAccepted)
      setSaved(j.noted)
      if (j.offer) {
        // A note held through sign-in (FR-017) saves the moment the player is back.
        const held = (() => { try { return localStorage.getItem(HOLD_KEY) } catch { return null } })()
        if (held && j.authenticated) {
          setNote(held)
          void saveNote(held).then((result) => { if (result === 'saved') setNote('') })
        }
      }
    })()
  }, [headers, saveNote])

  const accept = async () => {
    setAccepted(true)
    // Tell the map frame the accept happened, so its quest mark drops at once (the frames are different origins,
    // so it cannot read this browser's storage).
    try { window.parent?.postMessage({ source: 'ebq-panel', type: 'accepted' }, '*') } catch { /* no parent frame */ }
    if (!state?.authenticated) {
      try { localStorage.setItem(HOLD_ACCEPT_KEY, '1') } catch { /* private mode */ }
      return
    }
    await fetch('/api/wa/elder-quest/accept', { method: 'POST', headers: headers(), body: JSON.stringify({ elder: ELDER }) })
  }

  const submitNote = async () => {
    const text = note.trim()
    if (!text) { setSaveError('Write what changed first.'); return }
    setSaving(true); setSaveError(null)
    const landed = await saveNote(text)
    if (landed === 'sign-in') {
      // A guest: hold the note in this browser and go to sign-in; it saves on return (FR-017).
      try { localStorage.setItem(HOLD_KEY, text) } catch { /* private mode: say so */ }
      const back = window.location.pathname + window.location.search
      window.location.href = `/login?returnTo=${encodeURIComponent(back)}`
      return
    }
    setSaving(false)
  }

  const close = () => {
    // Back to the map with no navigation away (FR-002). The co-website frame's
    // own close control works too; this is the in-panel way.
    // The same-origin 3D village wrapper may host this panel too.
    if (window.parent !== window) window.parent.postMessage({ source: 'ebq-panel', type: 'close' }, window.location.origin)
    try { (window as unknown as { WA?: { nav?: { closeCoWebSite?: () => void } } }).WA?.nav?.closeCoWebSite?.() } catch { /* no WA here */ }
    try { window.close() } catch { /* a tab a script did not open */ }
  }

  if (loadError) return <main style={page}><p style={muted}>The court is quiet right now. Walk back in a moment.</p></main>
  if (!state) return <main style={page}><p style={muted}>The Gate Court opens…</p></main>

  const offer = state.offer
  return (
    <main style={page}>
      {state.authenticated && state.characterIncomplete && (
        <p style={prompt}>
          Your character is half-written. <Link href="/character/create" style={link}>Finish it when you like</Link> — nothing here waits on it.
        </p>
      )}
      {!offer && <p style={body}>The Elder has no practice to offer today. Walk on; nothing is lost.</p>}
      {offer && (
        <section style={card}>
          <h1 style={title}>{offer.card.sign}</h1>
          <ul style={lines}>
            {[...offer.card.moves.wakeUp, ...offer.card.moves.openUp].map((l, i) => <li key={i} style={line}>{l}</li>)}
          </ul>
          {accepted && (
            <ul style={lines}>
              {[...offer.card.moves.cleanUp, ...offer.card.moves.growUp, ...offer.card.moves.showUp].map((l, i) => <li key={i} style={line}>{l}</li>)}
            </ul>
          )}
          {!accepted && (
            <div style={moves}>
              <button style={primary} onClick={accept}>Teach me</button>
              <button style={ghost} onClick={close}>Not today</button>
            </div>
          )}
          {accepted && !saved && (
            <div style={noteBox}>
              <label htmlFor="ebq-note" style={label}>{offer.card.return[0]}</label>
              <textarea
                id="ebq-note"
                style={textarea}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={4}
                placeholder="A few minutes in your own steps — what changed?"
              />
              {saveError && <p style={error}>{saveError}</p>}
              <div style={moves}>
                <button style={primary} onClick={submitNote} disabled={saving}>{saving ? 'Keeping…' : 'Keep it'}</button>
                <button style={ghost} onClick={close}>Skip</button>
              </div>
              {!state.authenticated && <p style={muted}>Keeping it asks you to sign in; the note stays here until you are back.</p>}
            </div>
          )}
          {saved && (
            <p style={muted}>{offer.card.keep.achievement}. {offer.card.keep.line}</p>
          )}
          {accepted && !saved && <p style={muted}>The Elder keeps the box open; the quest list holds it too.</p>}
        </section>
      )}
      <button style={closeBtn} onClick={close}>Back to the map</button>
    </main>
  )
}

/* The panel's look: cream on the sect's ink, the game's card proportions. */
const page: React.CSSProperties = { minHeight: '100vh', background: '#141b1b', color: '#f3ead7', padding: 24, fontFamily: 'system-ui, sans-serif' }
const card: React.CSSProperties = { background: '#faf3e3', color: '#141b1b', borderRadius: 12, padding: 20, maxWidth: 480, margin: '0 auto' }
const title: React.CSSProperties = { fontSize: 20, margin: '0 0 8px' }
const lines: React.CSSProperties = { listStyle: 'none', padding: 0, margin: '0 0 16px' }
const line: React.CSSProperties = { fontSize: 15, lineHeight: 1.5, margin: '4px 0' }
const moves: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }
const primary: React.CSSProperties = { background: '#141b1b', color: '#faf3e3', border: 0, borderRadius: 8, padding: '10px 16px', fontSize: 14, cursor: 'pointer' }
const ghost: React.CSSProperties = { background: 'transparent', color: '#141b1b', border: '1px solid #141b1b55', borderRadius: 8, padding: '10px 16px', fontSize: 14, cursor: 'pointer' }
const noteBox: React.CSSProperties = { marginTop: 12 }
const label: React.CSSProperties = { fontSize: 14, fontWeight: 600 }
const textarea: React.CSSProperties = { width: '100%', boxSizing: 'border-box', marginTop: 6, padding: 10, borderRadius: 8, border: '1px solid #141b1b33', background: '#fffdf6', fontSize: 14, fontFamily: 'inherit' }
const error: React.CSSProperties = { color: '#8a2b1d', fontSize: 13 }
const muted: React.CSSProperties = { color: '#c9bfa8', fontSize: 13, marginTop: 8 }
const body: React.CSSProperties = { color: '#f3ead7', maxWidth: 480, margin: '0 auto' }
const prompt: React.CSSProperties = { background: '#2a3a34', color: '#f3ead7', borderRadius: 8, padding: '10px 14px', maxWidth: 480, margin: '0 auto 16px', fontSize: 14 }
const link: React.CSSProperties = { color: '#ffbe46' }
const closeBtn: React.CSSProperties = { display: 'block', margin: '20px auto 0', background: 'transparent', color: '#c9bfa8', border: '1px solid #c9bfa855', borderRadius: 8, padding: '8px 16px', fontSize: 13, cursor: 'pointer' }
