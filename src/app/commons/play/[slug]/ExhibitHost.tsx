'use client'

/**
 * @ui-bible global-user-ui-bible-v0-1
 * @ui-bible ui-aesthetic-sheet003-material-b
 * Relays a live exhibit's save requests to /api/commons/saves (src/lib/commons/exhibit-bridge.ts). The iframe has no
 * allow-same-origin, so its messages arrive with origin "null": the check is that the sender is this iframe's window.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseExhibitRequest } from '@/lib/commons/exhibit-bridge'

/** An exhibit whose page ships with this repo; every other one is a live page. */
const PAGE: Record<string, string | undefined> = { 'character-creator-room-001': '/foundry/creator-room/index.html' }
type Held = { bars: unknown[]; items: unknown[]; vibeulons: number }
/** A guest's walk waits here, on the host page (the exhibit iframe has no storage of its own), until they sign in. */
const PENDING = 'bars-pending-walk'
/** A guest's character waits the same way, under its own key. */
const PENDING_CHARACTER = 'bars-pending-character'
const readPendingCharacter = (): Record<string, unknown> | null => { try { return JSON.parse(localStorage.getItem(PENDING_CHARACTER) ?? 'null') } catch { return null } }
const readPending = (): Record<string, unknown> | null => { try { return JSON.parse(localStorage.getItem(PENDING) ?? 'null') } catch { return null } }

export default function ExhibitHost({ slug, signedIn, query = '' }: { slug: string; signedIn: boolean; query?: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [held, setHeld] = useState<Held | null>(null)
  const [note, setNote] = useState('')
  const flushed = useRef<Promise<void>>(Promise.resolve())

  const refresh = useCallback(async () => {
    const r = await fetch('/api/commons/saves', { cache: 'no-store' }).catch(() => null)
    if (r?.ok) setHeld((await r.json()) as Held)
  }, [])

  useEffect(() => {
    // A guest who played first and has now signed in: save the waiting walk once, then clear it.
    flushed.current = (async () => {
      const pending = signedIn ? readPending() : null
      if (pending) {
        const r = await fetch('/api/commons/saves', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'walk', ...pending }), cache: 'no-store' }).catch(() => null)
        if (r?.ok) { try { localStorage.removeItem(PENDING) } catch {} setNote('Your walk from before you signed in is saved to your account.') }
      }
      const waiting = signedIn ? readPendingCharacter() : null
      if (waiting) {
        const r = await fetch('/api/commons/saves', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'character', recipe: waiting }), cache: 'no-store' }).catch(() => null)
        if (r?.ok) { try { localStorage.removeItem(PENDING_CHARACTER) } catch {} setNote('The character you made before you signed in is saved to your account.') }
      }
      if (signedIn) await refresh()
    })()
    const onMessage = async (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      const req = parseExhibitRequest(e.data)
      if (!req) return
      const reply = (payload: Record<string, unknown>) =>
        frame.current?.contentWindow?.postMessage({ channel: 'bars-host', v: 1, id: req.id, ...payload }, '*')
      if (!signedIn) {
        // Guest: keep the walk on this device and say so. Reading it back gives the exhibit its own walk.
        if (req.body?.do === 'walk') { try { localStorage.setItem(PENDING, JSON.stringify({ ...req.body, do: undefined })) } catch {} setNote('Saved on this device.'); return reply({ ok: true, result: { guest: true } }) }
        if (req.body?.do === 'character') { try { localStorage.setItem(PENDING_CHARACTER, JSON.stringify(req.body.recipe)) } catch { return reply({ ok: false, error: 'This device is out of room. Sign in to save your character.' }) } setNote('Your character is saved on this device.'); return reply({ ok: true, result: { guest: true } }) }
        return reply({ ok: true, result: { guest: true, walk: readPending(), character: readPendingCharacter() } })
      }
      await flushed.current
      try {
        const res = await fetch('/api/commons/saves', {
          method: req.method,
          headers: req.body ? { 'Content-Type': 'application/json' } : undefined,
          body: req.body ? JSON.stringify(req.body) : undefined,
          cache: 'no-store',
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) return reply({ ok: false, error: json.error ?? 'That save failed. Try again.' })
        if (json.inventory) setHeld(json.inventory as Held)
        else if (req.method === 'GET') setHeld(json as Held)
        if (json.minted) setNote(`Saved to your account. ${json.minted} vibeulons earned.`)
        else if (json.duplicate) setNote('Already saved to your account.')
        else if (req.method === 'POST') setNote('Saved to your account.')
        reply({ ok: true, result: json })
      } catch {
        reply({ ok: false, error: 'Your account is out of reach right now. Try again.' })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [refresh, signedIn])

  return (
    <main style={{ display: 'flex', flexDirection: 'column', height: '100dvh', background: '#0b1020' }}>
      <iframe
        ref={frame}
        title="Exhibit"
        src={`${PAGE[slug] ?? `/live/${slug}/index.html`}${query}`}
        sandbox="allow-scripts allow-popups allow-forms allow-top-navigation-by-user-activation"
        style={{ flex: 1, width: '100%', border: 0 }}
      />
      <p role="status" style={{ margin: 0, padding: '10px 14px', color: '#e8dcc0', font: '14px/1.4 system-ui, sans-serif', borderTop: '1px solid #8a7440' }}>
        {!signedIn ? 'Playing as a guest.' : held ? `${held.bars.length} proved · ${held.items.length} made · ${held.vibeulons} vibeulons` : 'Reading your account…'}
        {note ? ` — ${note}` : ''}
        {!signedIn ? <> <a href={`/login?returnTo=${encodeURIComponent(`/commons/play/${slug}`)}`} style={{ color: '#f5d690' }}>Sign in to keep it</a></> : null}
      </p>
    </main>
  )
}
