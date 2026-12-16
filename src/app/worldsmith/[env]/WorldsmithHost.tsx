'use client'

import { useEffect, useRef, useState } from 'react'

type Msg = { ws: 1; id?: number; op: string; composition?: unknown; replaces?: string; sha?: string }
type Draft = { path: string; at: string; by: string | null }

const b64u = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Relays the workshop inside the sandboxed environment page to the server. The page gets answers, never a credential. */
export function WorldsmithHost({ env, draft }: { env: string; draft: string | null }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [asset, show] = useState('')
  const [message, report] = useState('Checking revision…')
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('asset')
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) return
    const controller = new AbortController()
    let url = ''
    void (async () => {
      const r = await fetch('/api/player-drive/assets/' + id, { cache: 'no-store', signal: controller.signal })
      if (!r.ok) throw new Error()
      const blob = await r.blob()
      if (blob.type !== 'image/png') throw new Error()
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      show(url)
      report(Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join(''))
    })().catch(() => { if (!controller.signal.aborted) report('Private original unavailable or changed') })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [env])
  const api = `/api/worldsmith/${env}`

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
      const win = frame.current?.contentWindow, d = ev.data as Msg
      if (!win || ev.source !== win || !d || d.ws !== 1) return
      const reply = (o: Record<string, unknown>) => win.postMessage({ ws: 1, re: d.id, ...o }, '*')
      if (d.op === 'reload') { setSrc(`/live/${env}/index.html?workshop=1&t=${Date.now()}`); return }
      if (d.op === 'hello' || d.op === 'history') {
        const s = await fetch(api, { cache: 'no-store' }).then(x => x.json()).catch(e => ({ ok: false, error: String(e) }))
        if (s.drafts) setDrafts(s.drafts)
        return reply(s)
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
      {(asset || message.startsWith('Private')) && <details open style={{ position: 'absolute', top: 12, right: 12, background: '#18201f', color: '#fff4dc', padding: 12, width: 'min(44vw,260px)', overflowWrap: 'anywhere' }}>
        <summary>Private BAR</summary>
        {asset && <img alt="Your Drive original" src={asset} style={{ maxHeight: '42vh', maxWidth: '100%' }} />}
        <small>{message}</small>
        <a className="block underline" href="/player-drive">Back to Drive</a>
      </details>}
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
