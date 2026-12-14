'use client'

import { useEffect, useRef, useState } from 'react'
import { invitationsFor } from '@/lib/live/handshake'
import type { SessionContext } from '@/lib/live/session-context'

type Msg = { ws: 1; id?: number; op: string; composition?: unknown; replaces?: string; sha?: string }
type Draft = { path: string; at: string; by: string | null }

const b64u = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Relays the workshop inside the sandboxed environment page to the server. The page gets answers, never a credential. */
export function WorldsmithHost({ env, draft }: { env: string; draft: string | null }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [session, setSession] = useState<SessionContext | null>(null)
  const api = `/api/worldsmith/${env}`
  const sessionRef = useRef<Promise<SessionContext | null> | null>(null)

  /** The session context for this environment, asked of the server once per page and shared by the invitations and the relay. */
  const loadSession = (fresh = false) => {
    if (!sessionRef.current || fresh) {
      sessionRef.current = fetch(`/api/worldsmith/session?env=${encodeURIComponent(env)}`, { cache: 'no-store' })
        .then(x => x.json()).then(j => (j?.ok ? (j as SessionContext) : null)).catch(() => null)
        .then(c => { setSession(c); return c })
    }
    return sessionRef.current
  }
  useEffect(() => { loadSession(true) }, [env]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true
    ;(async () => {
      let hash = ''
      if (draft) {
        const r = await fetch(`${api}?draft=${encodeURIComponent(draft)}`).then(x => x.json()).catch(() => null)
        if (r?.ok) hash = '#c=' + b64u(JSON.stringify(r.composition))
      }
      if (live) setSrc(`/live/${env}/index.html?workshop=1&t=${Date.now()}${hash}`)
    })()
    return () => { live = false }
  }, [api, env, draft])

  useEffect(() => {
    async function onMessage(ev: MessageEvent) {
      // Origin: same origin, or the opaque 'null' of a sandboxed frame. Source: must be this page's own frame window.
      if (ev.origin !== window.location.origin && ev.origin !== 'null') return
      const win = frame.current?.contentWindow, d = ev.data as Msg
      if (!win || ev.source !== win || !d || d.ws !== 1) return
      const reply = (o: Record<string, unknown>) => win.postMessage({ ws: 1, re: d.id, ...o }, '*')
      if (d.op === 'reload') { setSrc(`/live/${env}/index.html?workshop=1&t=${Date.now()}`); return }
      // Handshake: the page asks who is looking. Only the framed window of this page gets an answer, and the answer carries
      // render-safe identity and grants, never a credential. Origin and source are checked above (same origin, our frame).
      if (d.op === 'session') return reply({ ok: true, session: await loadSession(true) })
      if (d.op === 'hello' || d.op === 'history') {
        const s = await fetch(api, { cache: 'no-store' }).then(x => x.json()).catch(e => ({ ok: false, error: String(e) }))
        if (s.drafts) setDrafts(s.drafts)
        return reply({ ...s, session: await loadSession() })
      }
      if (d.op === 'draft' || d.op === 'publish' || d.op === 'rollback') {
        const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: d.op, composition: d.composition, replaces: d.replaces, sha: d.sha }) })
          .then(x => x.json()).catch(e => ({ ok: false, error: String(e) }))
        return reply(r)
      }
      reply({ ok: false, error: 'unknown op ' + d.op })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [api, env])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#1d2422' }}>
      {src && <iframe ref={frame} src={src} title={`Worldsmith workshop: ${env}`} style={{ border: 0, width: '100%', height: '100%' }} allow="fullscreen" />}
      <Invitations session={session} />
      {drafts.length > 0 && (
        <details style={{ position: 'fixed', left: 8, bottom: 150, background: 'rgba(24,30,28,.95)', color: '#f1ead8', border: '1px solid #b89a5a', borderRadius: 10, padding: '6px 10px', font: '12px Georgia, serif', maxWidth: 300 }}>
          <summary>Guest drafts ({drafts.length})</summary>
          {drafts.map(x => (
            <div key={x.path}><a style={{ color: '#ffd98a' }} href={`/worldsmith/${env}?draft=${encodeURIComponent(x.path)}`}>{x.by ?? x.path}</a> <small>{x.at}</small></div>
          ))}
          <small>Open one, look, then Publish to approve it.</small>
        </details>
      )}
    </div>
  )
}

/** Persistent Sign In and Create Character invitations, drawn by the wrapper so they work over any live page. */
function Invitations({ session }: { session: SessionContext | null }) {
  const list = invitationsFor(session)
  if (list.length === 0) return null
  return (
    <nav
      aria-label="Join this place"
      data-testid="live-invitations"
      style={{ position: 'fixed', bottom: 'max(12px, env(safe-area-inset-bottom))', right: 8, left: 8, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', pointerEvents: 'none', zIndex: 60 }}
    >
      {list.map(i => (
        <a
          key={i.kind}
          href={i.href}
          data-invitation={i.kind}
          style={{ pointerEvents: 'auto', minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '0 14px', borderRadius: 22, font: '14px Georgia, serif', textDecoration: 'none', background: i.kind === 'create-character' ? '#b89a5a' : 'rgba(24,30,28,.92)', color: i.kind === 'create-character' ? '#1d2422' : '#f1ead8', border: '1px solid #b89a5a' }}
        >
          {i.label}
        </a>
      ))}
    </nav>
  )
}
